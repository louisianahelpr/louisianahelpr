import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { queryKeys } from "@/lib/queryKeys";
import { fetchOtherEarnings, type OtherEarning } from "@/lib/otherEarnings";
import type { PayoutLedgerRow, StripePayoutData } from "./types";
import { functionInvokeError, unwrap } from "@/lib/supabaseResult";
import { earnedSalePayoutsKey, fetchMyEarnedSalePayouts, type SalePayout } from "@/lib/declutter/salePayouts";
import { readSettled, useOpenProblemOrders, useSalesBeforeHandover, useSalesBeforeHandoverSettled } from "./useSalesBeforeHandover";

/**
 * One warning per read and failure (B77, 2026-11-01): ProfileTabPanels starts these reads before the tab's chunk
 * (prefetchEarningsReads), and when that read fails the hook mounting a moment later reads again and fails the same
 * way, so the same warning went to the error log twice. The same message for the same read within the reads' own
 * freshness window (60 s) is the same failure; a different message, or a later one, is reported.
 */
const REPORT_WINDOW_MS = 60_000;
const lastReported = new Map<string, { message: string; at: number }>();
export function reportPayoutReadOnce(err: unknown, source: string, now = Date.now()): void {
  const message = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err);
  const last = lastReported.get(source);
  if (last && last.message === message && now - last.at < REPORT_WINDOW_MS) return;
  lastReported.set(source, { message, at: now });
  report(err, { severity: "warning", tags: { source } });
}

const FALLBACK_STRIPE: StripePayoutData = {
  connected: false, payouts_enabled: false, available: [], pending: [], payouts: [],
};

/** The stripe-payouts read (wallet balance and payouts). React Query caches it so re-opening the tab is instant. */
function stripePayoutsQuery(helperId: string) {
  return {
    // User-scoped: the persisted IDB cache (24h) would otherwise rehydrate
    // the prior helper's Stripe balance + payout history on a shared device.
    queryKey: queryKeys.stripePayouts.byUser(helperId),
    queryFn: async () => {
      // A failure THROWS instead of resolving to {connected:false} — the
      // fallback made a stripe-payouts outage render as "you haven't
      // connected Stripe" to a fully connected helper. The error surfaces
      // as `stripeError` for EarningsTab to render an inline retry.
      try {
        const { data, error } = await supabase.functions.invoke<StripePayoutData>("stripe-payouts", { body: {} });
        if (error) throw await functionInvokeError(error);
        return data ?? FALLBACK_STRIPE;
      } catch (err) {
        reportPayoutReadOnce(err, "EarningsTab.fetchPayouts");
        throw err;
      }
    },
    enabled: !!helperId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  };
}

// payout_transfers ledger — the authoritative record of every
// stripe.transfers.create() call to this helper. RLS already restricts
// SELECT to `auth.uid() = helper_id` so no extra filter needed here.
function payoutLedgerQuery(helperId: string) {
  return {
    queryKey: queryKeys.payoutTransfers.byHelper(helperId),
    queryFn: async () => {
      if (!helperId) return [];
      const result = await supabase.from("payout_transfers")
        .select("id, job_id, amount_cents, platform_fee_cents, status, created_at, paid_at, failed_at, failure_reason, stripe_transfer_id, metadata, jobs(title)")
        .eq("helper_id", helperId)
        .order("created_at", { ascending: false })
        .limit(50);
      // Throw (unwrap), don't collapse to [] — an empty ledger and a failed
      // fetch are different facts, and the tab shows a retry for the latter.
      if (result.error) reportPayoutReadOnce(result.error, "EarningsTab.fetchLedger");
      return (unwrap(result) ?? []) as PayoutLedgerRow[];
    },
    enabled: !!helperId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  };
}

/**
 * Starts Money's two payout reads before EarningsTab's chunk has loaded
 * (ProfileTabPanels, on the earnings tab): they used to start only once that
 * chunk had downloaded and run. Same keys and functions as the hook, so the
 * hook finds them in flight or fresh (staleTime) and does not read twice.
 */
export function prefetchEarningsReads(qc: QueryClient, helperId: string): void {
  if (!helperId) return;
  void qc.prefetchQuery(stripePayoutsQuery(helperId));
  void qc.prefetchQuery(payoutLedgerQuery(helperId));
}

export function useEarningsData(helperId: string) {
  const qc = useQueryClient();

  const { data: stripeData, isLoading: stripeLoading, isFetching, isError: stripeError, refetch } = useQuery<StripePayoutData>(stripePayoutsQuery(helperId));

  const { data: payoutLedger = [], isError: ledgerError, isPending: ledgerPending } = useQuery<PayoutLedgerRow[]>(payoutLedgerQuery(helperId));

  // A3-56: the member's Declutter sale payouts, which Earned counts beside the job payouts.
  // DEC-279: with a manager's paid shares of the sales they managed (declutter_manager_payouts).
  const sales = useQuery<SalePayout[]>({ queryKey: earnedSalePayoutsKey(helperId), queryFn: () => fetchMyEarnedSalePayouts(helperId), enabled: !!helperId, staleTime: 60_000 });
  // DEC-293: and the paid sales not handed over yet (no payout row until the handover), for Money's top tile.
  const salesBeforeHandover = useSalesBeforeHandover(helperId, sales.data);
  // Q3-24 review (FTU-1345): both sales reads have answered, so "no sales" is a fact and not a read still in flight;
  // `salesKnown`: both succeeded. EarningsTab holds its arrival gates on salesSettled.
  // W-MONEY3: which sales a problem holds. A failed read shows as the sales read's own failure, with its retry.
  const problems = useOpenProblemOrders(!!helperId);
  const beforeHandover = useSalesBeforeHandoverSettled(helperId);
  const salesSettled = !helperId || (readSettled(sales) && readSettled(problems) && beforeHandover.settled);
  const salesKnown = sales.data !== undefined && beforeHandover.answered;

  // JOB-336: cancellation fees, crew block fees and delivery pay, which Earned left out. An app ahead of the database
  // reads none (null); a failed read is reported and adds nothing, and the rest of the figure still shows.
  const other = useQuery<OtherEarning[]>({
    queryKey: queryKeys.otherEarnings.byHelper(helperId),
    queryFn: async () => {
      try {
        return (await fetchOtherEarnings(helperId, "2020-01-01", "2099-12-31")) ?? [];
      } catch (err) {
        reportPayoutReadOnce(err, "EarningsTab.fetchOtherEarnings");
        throw err;
      }
    },
    enabled: !!helperId,
    staleTime: 60_000,
  });

  const refreshing = isFetching && !stripeLoading;
  const handleRefresh = () => {
    // Prefix invalidate — matches any user-scoped stripe-payouts key the
    // current session may have cached. The transfers ledger rides along so
    // a Retry after a failed load refetches both surfaces.
    qc.invalidateQueries({ queryKey: queryKeys.stripePayouts.all });
    qc.invalidateQueries({ queryKey: queryKeys.payoutTransfers.byHelper(helperId) });
    qc.invalidateQueries({ queryKey: queryKeys.otherEarnings.byHelper(helperId) });
    refetch();
  };

  // A disabled query (no helperId) is pending forever in React Query v5; only
  // a ledger that will actually load holds the page's arrival gate.
  return {
    stripeData, stripeLoading, stripeError, ledgerError, ledgerPending: !!helperId && ledgerPending, payoutLedger, refreshing, handleRefresh,
    salePayouts: sales.data, salesError: sales.isError || problems.isError, refetchSales: () => { void sales.refetch(); void problems.refetch(); }, openProblemOrders: problems.data,
    salesBeforeHandover, salesSettled, salesKnown, otherEarnings: other.data,
  };
}
