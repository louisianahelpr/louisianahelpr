import type { User as SupaUser } from "@supabase/supabase-js";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeature } from "@/hooks/useFeature";
import type { OrderManagerShare } from "@/lib/declutter/managerMode";
import type { CartLine } from "@/lib/declutter/api";
import type { FeeOwed } from "@/components/money/payoutProblems";
import { useProfileEarnings } from "@/hooks/useProfileTabData";
import { useFirstPayoutFeeDollars, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { comingToYou, moneyStack } from "@/components/profile/earningsTab/earningsTabHelpers";
import { usePosterSpendData } from "@/components/profile/earningsTab/usePosterSpendData";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { heldForYou, heldRows, spentRows } from "@/lib/posterSpend";
import { loadModule, untilReload } from "@/lib/loadModule";

export interface HomeMoney {
  /**
   * Approved Helpr take-home not sent yet (comingToYou: the soonest wallet date still AHEAD, whether a
   * row is past its date, whether they arrive on several days), and whether the member has a payout
   * account to receive it; null = no tile.
   */
  coming: {
    cents: number; at: string | null; overdue: boolean; severalDates: boolean; hasPayoutAccount: boolean;
    /**
     * DEC-293 (You › Money: withSalesComing; Home: fetchSalesToSend): the Declutter sale money still to send, counted in `cents`;
     * `afterHandoverCents` is the part from paid sales not handed over yet. `count` is the number of sales (one per
     * payout row or order), `titles` their item titles (Q4-31 review: the caption counts sales, not items).
     */
    sales?: { cents: number; count: number; titles: string[]; afterHandoverCents?: number };
  } | null;
  /**
   * What the member's card paid for hired jobs that wait on THEIR confirm; null = no tile. It is the
   * poster's OWN payment held for the Helpr, never money held for the poster (owner, 2026-10-21), so with
   * one such job the tile names it and who it is paid to ("First L.", null until the name is read).
   */
  held: { cents: number; jobs: number; only: { title: string; helper: string | null } | null } | null;
  /**
   * F266a: the Helpr's take-home still held for them: on jobs waiting for the poster's approval, and on jobs held in
   * a dispute (earningsTabHelpers.moneyStack). Absent while loading, on a failed read and when both are $0. Only
   * You > Money shows it.
   */
  stack?: { waitingCents: number; disputeCents: number } | null;
  /** Q2706 (B98): a tile's read has not answered yet (layout only: Home holds the strip's last height meanwhile). */
  pending?: boolean;
  /** One of the reads failed: You > Money draws no "$0.00" tile on a guess. */
  failed?: boolean;
}

/**
 * HOME'S MONEY STRIP (spec v2 §5.3, boards 7 and 11), from the SAME reads and
 * the SAME rules as the Money tab, never a second copy:
 *  - Coming to you = earningsTabHelpers.comingToYou over useProfileEarnings
 *    (the Money tab's own read and cache key), with the viewer's fee fallback
 *    and one-time setup fee exactly as EarningsTab passes them.
 *  - Held = posterSpend.heldForYou over spentRows() of
 *    usePosterSpendData (the Spent half's own read and key): the card charge
 *    less refunds and gift-card cover.
 * A tile is null (hidden) while its read is loading, when it failed (a failed
 * read is not $0) and at $0 (spec §5.3: "Hide either number when it is $0").
 */
/**
 * FTU-0082: Home's Declutter sale payouts still to send (the rows You › Money › Declutter sales lists as "Not sent
 * yet"), read lazily so Home's first paint does not carry the Declutter payout modules. Its key sits under
 * salePayoutsKey (["declutter", "sale-payouts", uid]), so whatever refreshes the sale payouts refreshes this too.
 *
 * DEC-293 review: and the paid sales not handed over yet (no payout row until the handover), at what the handover will
 * pay: the same salesBeforeHandoverNet You › Money's tile adds (withSalesComing over useSalesBeforeHandover), from the
 * same reads, so Home and Money show one figure. As on Money, a failed cart read adds no pre-handover money (Money's
 * hook returns null without the cart) and a failed share or fee-debt read counts as none (Money's `data ?? []`).
 *
 * Q4-31 review (FTU-0082): the cart is the one Home already holds under ["declutter","my-cart"] (my_badge_reads seeds
 * it; useHomeSummary reads it), passed in, never a second declutter_my_cart call. The manager shares and fee debts only
 * matter for a paid sale not handed over yet, so a member with no paid seller line in the cart skips both reads.
 */
/** The cart holds a paid sale of the member's own (the only lines a pre-handover payout or a share can come from). */
function hasPaidSale(cart: readonly Pick<CartLine, "my_side" | "status">[] | null | undefined): boolean {
  return !!cart?.some((l) => l.my_side === "seller" && l.status === "paid");
}
// Each read is made on the loaded module, outside Vite's import().then wrapper (dynamicImportThenDoesNoWork).
const managerModeApi = () => loadModule(() => import("@/lib/declutter/managerMode"));
const myReadsApi = () => loadModule(() => import("@/lib/declutter/myReads"));
type HomeSales = { cents: number; count: number; titles: string[]; afterHandoverCents?: number };
async function fetchSalesToSend(uid: string, managerOn: boolean, cart: CartLine[] | null): Promise<HomeSales> {
  const [{ fetchMySalePayouts }, { saleStillToSend }, { salesBeforeHandoverNet }, { fetchFeesOwed }] = await Promise.all([
    import("@/lib/declutter/salePayouts"),
    import("@/lib/declutter/payoutWords"),
    import("@/components/profile/earningsTab/salesComing"),
    import("@/components/money/payoutProblems"),
  ]);
  const sellerPaid = hasPaidSale(cart);
  const shareRead: Promise<OrderManagerShare[]> = managerOn && sellerPaid ? managerModeApi().then((m) => (m ? m.fetchOrderManagerShares() : untilReload())) : Promise.resolve([]);
  const [all, shares, owed] = await Promise.all([
    fetchMySalePayouts(uid),
    shareRead.catch((): OrderManagerShare[] => []),
    sellerPaid ? fetchFeesOwed(uid).catch((): FeeOwed[] => []) : Promise.resolve([] as FeeOwed[]),
  ]);
  const rows = all.filter(saleStillToSend);
  const before = cart ? salesBeforeHandoverNet(cart, all, shares, owed) : null;
  const laterCents = before && before.cents > 0 ? before.cents : 0;
  return {
    cents: rows.reduce((n, r) => n + r.amount_cents, 0) + laterCents,
    count: rows.length + (before && laterCents > 0 ? before.count : 0),
    titles: [...rows.flatMap((r) => r.items ?? []), ...(before && laterCents > 0 ? before.titles : [])],
    ...(laterCents > 0 ? { afterHandoverCents: laterCents } : {}),
  };
}

export function useHomeMoney(user: SupaUser | null, opts: { withSales?: boolean } = {}): HomeMoney {
  const uid = user?.id;
  const { profile } = useCurrentUser();
  const earnings = useProfileEarnings(uid, !!uid);
  // FTU-0082: Home only (You › Money adds its own sales count with withSalesComing, from the same rules).
  const managerOn = useFeature("declutter_manager");
  const declutterOn = useFeature("declutter");
  const salesOn = !!uid && !!opts.withSales && declutterOn;
  // Q4-31 review: only WATCHES the cart key (enabled: false); my_badge_reads seeds it and useHomeSummary fetches it
  // itself when the badge read is on its old call, so Home never sends a second declutter_my_cart call for this.
  const cartQ = useQuery({
    queryKey: ["declutter", "my-cart"],
    queryFn: () => myReadsApi().then((m) => (m ? m.fetchMyCart() : untilReload())),
    enabled: false,
  });
  const cartKnown = cartQ.data !== undefined || cartQ.isError;
  const salesQ = useQuery({
    queryKey: ["declutter", "sale-payouts", uid ?? "", "home-to-send", managerOn],
    queryFn: () => fetchSalesToSend(uid!, managerOn, cartQ.isError ? null : cartQ.data ?? null),
    enabled: salesOn && cartKnown,
    staleTime: 60_000,
  });
  const firstPayoutFee = useFirstPayoutFeeDollars();
  const feeKnown = useFirstPayoutFeeKnown();
  const spend = usePosterSpendData(uid);

  let coming: HomeMoney["coming"] = null;
  let stack: HomeMoney["stack"] = null;
  if (profile && feeKnown && earnings.data && !earnings.isError) {
    const pct = tierFeePercent(profile.subscription_tier ?? "free", profile.subscription_expires_at ?? null);
    const c = comingToYou(earnings.data.jobs, pct, firstPayoutFee);
    const st = moneyStack(earnings.data.jobs, pct);
    if (st.waitingCents > 0 || st.disputeCents > 0) stack = st;
    // No payout account: the cron leaves the money payout_pending and asks for one (process-scheduled-payouts).
    if (c.cents > 0) coming = { ...c, hasPayoutAccount: !!profile.stripe_account_id };
  }
  // FTU-0082: a Declutter seller's unsent sale payouts join Coming to you and so Home's payout ask, under the same
  // account rule as the job pay above (the payout run waits for an account). A failed read adds nothing.
  const sales = salesQ.data;
  if (salesOn && profile && sales && sales.cents > 0 && !salesQ.isError) {
    const tile = { cents: sales.cents, count: sales.count, titles: sales.titles, ...(sales.afterHandoverCents ? { afterHandoverCents: sales.afterHandoverCents } : {}) };
    coming = coming
      ? { ...coming, cents: coming.cents + sales.cents, sales: tile }
      : { cents: sales.cents, at: null, overdue: false, severalDates: false, hasPayoutAccount: !!profile?.stripe_account_id, sales: tile };
  }

  let held: HomeMoney["held"] = null;
  let onlyJob: { title: string | null; helper_id?: string | null } | null = null;
  if (spend.data && !spend.isError) {
    const rows = spentRows(spend.data.jobs, spend.data.refunds, spend.data.gifts, spend.data.tips, spend.data.blockFees);
    const h = heldForYou(rows);
    const list = heldRows(rows);
    onlyJob = list.length === 1 ? list[0].job : null;
    if (h.cents > 0) held = { ...h, only: null };
  }
  const helperId = onlyJob?.helper_id ?? null;
  const helperName = useQuery({
    queryKey: ["home-money", "held-helper", helperId],
    enabled: !!helperId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.rpc("get_safe_profiles", { user_ids: [helperId!] })) as { user_id: string; full_name: string | null }[] | null;
      const r = rows?.find((p) => p.user_id === helperId);
      return r?.full_name ? formatName(r.full_name) : null;
    },
  });
  if (held && onlyJob?.title) held = { ...held, only: { title: onlyJob.title, helper: helperName.data ?? null } };
  // Home waits on pending (Q2705/Q2706). The sales read holds it only for a member whose cart shows a paid sale of
  // their own (Q4-31 review: never for someone who has not sold; their tile can grow when the read lands).
  const salesHold = salesOn && hasPaidSale(cartQ.data) && salesQ.data === undefined && !salesQ.isError;
  const pending = !!uid && ((spend.data === undefined && !spend.isError) || (earnings.data === undefined && !earnings.isError) || salesHold);
  // A failed read is never shown as $0.00 (You > Money's empty tile only stands for reads that answered).
  const failed = !!uid && (spend.isError || earnings.isError);
  return { coming, held, ...(stack ? { stack } : {}), pending, failed };
}
