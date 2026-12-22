import { payoutNeedsAdmin, refundNeedsAdmin } from "@/components/admin/shopsQueueNeeds";
import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { loadModule, untilReload } from "@/lib/loadModule";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { fetchSeedUserIds } from "@/components/admin/seedRows";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { reportsQueueKey, supportQueueKey } from "@/components/admin/adminQueueKeys";
import { withoutTestPeople } from "@/components/admin/seedRows";
import { useFeature } from "@/hooks/useFeature";
import { DOUBT_CHECK_KINDS } from "@/components/admin/banEvasionKinds";

/**
 * The admin rows that are queues of work waiting on a person (adminNavGroups'
 * Queues and Trust & Safety). Each one's number is a count of what its screen
 * lists as waiting, never an "unseen since" number, so a visit does not clear
 * it: the owner never noticed 1 open report and 6 support tickets (2026-10-27,
 * "there needs to be a better way to see these tickets and open reports").
 */
export const ADMIN_QUEUE_IDS = [
  "idvreview", "credentials", "exceptions", "stalled",
  "fraud", "banreview", "disputes", "reports", "support", "declutter", "shops", "payouts",
] as const;

/** Every queue's open count (useAdminPendingCounts). Absent = not loaded / unreadable. */
export type PendingCounts = { stalled?: number; disputes?: number; reports?: number; support?: number; declutter?: number; shops?: number; jobs?: number; payouts?: number } & QueueCounts;

/**
 * The number on each admin rail row (mobile AdminSidebar, and the desktop left
 * nav DesktopSidebarNav). Guard: src/test/adminQueueRowsHaveBadges.test.ts and
 * src/test/adminNavPendingBadges.test.ts.
 *
 * A queue row shows its open count; any other row shows Admin.tsx's "new since
 * you last looked" number (Referrals, Subscriptions), except Jobs (JOB-582).
 */
export function adminBadgeFor(
  id: string,
  unreadCounts: Record<string, number>,
  openQueues: PendingCounts,
): number | undefined {
  // Q1071: the open Stuck Jobs (escalated, unresolved), like disputes: a count
  // of held escrow waiting on a person.
  if (id === "stalled" && (openQueues.stalled ?? 0) > 0) return openQueues.stalled;
  // Q1691: the five queues that had no number, each a count of what its screen
  // lists as waiting (useOpenQueueCounts below).
  if (id === "banreview" && (openQueues.banreview ?? 0) > 0) return openQueues.banreview;
  if (id === "credentials" && (openQueues.credentials ?? 0) > 0) return openQueues.credentials;
  if (id === "exceptions" && (openQueues.exceptions ?? 0) > 0) return openQueues.exceptions;
  if (id === "fraud" && (openQueues.fraud ?? 0) > 0) return openQueues.fraud;
  if (id === "idvreview" && (openQueues.idvreview ?? 0) > 0) return openQueues.idvreview;
  // Owner 2026-10-27: the same three numbers as the Dashboard's Priority Alerts
  // (Admin.tsx feeds those from this same hook), and the same lists as each
  // screen's Open / New / Pending tab.
  if (id === "disputes" && (openQueues.disputes ?? 0) > 0) return openQueues.disputes;
  if (id === "reports" && (openQueues.reports ?? 0) > 0) return openQueues.reports;
  if (id === "support" && (openQueues.support ?? 0) > 0) return openQueues.support;
  // Design audit area 10 #2: the Declutter view's waiting work, open problems plus shipping claims due.
  if (id === "declutter" && (openQueues.declutter ?? 0) > 0) return openQueues.declutter;
  // SHO-459: the Shops view's waiting work: open problems, held items and paperwork to check (useShopsQueueCount).
  if (id === "shops" && (openQueues.shops ?? 0) > 0) return openQueues.shops;
  // JOB-583: money held for a person to look at. It never pays itself.
  if (id === "payouts" && (openQueues.payouts ?? 0) > 0) return openQueues.payouts;
  if ((ADMIN_QUEUE_IDS as readonly string[]).includes(id)) return undefined;
  // JOB-582: live jobs with an unreviewed moderation flag, never "new since you looked". Jobs is a list, not a queue
  // row, so it is not in ADMIN_QUEUE_IDS, but its number behaves like one: a visit does not clear it.
  if (id === "jobs") return (openQueues.jobs ?? 0) > 0 ? openQueues.jobs : undefined;
  const uc = unreadCounts[id];
  if (uc && uc > 0) return uc;
  return undefined;
}

/** The number on the collapsed "Admin" row: everything waiting, across every queue. */
export function adminPendingTotal(openQueues: PendingCounts): number {
  return ADMIN_QUEUE_IDS.reduce((sum, id) => sum + (openQueues[id] ?? 0), 0) + (openQueues.jobs ?? 0);
}

/**
 * Q1071: the Stuck Jobs rail count. Its key sits under the screen's own
 * ["admin-stalled-job-queue"] prefix, so the screen's resolve invalidation
 * refreshes the badge too. A failed read throws (unwrap) and shows as the
 * page's data error, never as a confident "nothing stuck" (and the RPC is on
 * prod, so a missing one is a failure too, Q2086). Test jobs (either party a
 * seed account, the screen's own Test tag rule) are left out, like every
 * other rail and dashboard count.
 */
function useStalledQueueCount(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-stalled-job-queue", "rail-count"],
    queryFn: async () => {
      const res = await supabase.rpc("admin_stalled_job_queue", { p_include_resolved: false });
      const stalledRows = unwrap(res) ?? [];
      // Owner 2026-10-23: the same screen lists jobs waiting on the poster's approval
      // (AdminApprovalEscalations), so the rail counts both. Until 20261023143240 reaches the database the
      // second RPC is missing (PGRST202, no hint): counted as none, never as a failure of the first.
      const appr = await supabase.rpc("admin_approval_escalation_queue", { p_include_resolved: false });
      // Only the ones still waiting on a person (the poster may have approved since; lh-money-escrow review #5).
      const approvalRows = (appr.error && isMissingRpcNamed(appr.error, "admin_approval_escalation_queue") ? [] : (unwrap(appr) ?? [])).filter((r) => r.still_waiting === true);
      const rows: Array<{ customer_id: string | null; helper_id: string | null }> = [...stalledRows, ...approvalRows];
      const seed = await fetchSeedUserIds(rows.flatMap((r) => [r.customer_id, r.helper_id]));
      return rows.filter((r) => !seed.has(r.customer_id ?? "") && !seed.has(r.helper_id ?? "")).length;
    },
    enabled,
    staleTime: 60_000,
  });
}

async function realUsers(userIds: (string | null | undefined)[]): Promise<string[]> {
  const seed = await fetchSeedUserIds(userIds);
  return userIds.filter((id): id is string => !!id && !seed.has(id));
}

type QueueCounts = {
  banreview?: number;
  credentials?: number;
  exceptions?: number;
  fraud?: number;
  idvreview?: number;
};

/**
 * Q1691: the five admin queues that had no rail count (Ban Review, License &
 * Insurance, Exception Queue, Fraud, Identity Review). Each counts what its
 * screen lists as waiting, from the same read the screen makes, test accounts
 * left out like every other rail count. Each key sits under its screen's own
 * query-key prefix, so the screen's invalidation after a decision refreshes
 * the number too. A failed read throws (unwrap) and shows as the page's data
 * error, never as a confident zero (Q2086: no "not
 * deployed yet" branch either; every table and RPC read here is on prod, so a
 * missing one, or a dropped column, is a real failure).
 */
function useOpenQueueCounts(enabled: boolean): { data: QueueCounts; isError: boolean } {
  const opts = { enabled, staleTime: 60_000 } as const;
  // AdminBanReview: one open case per person (pending_ban_review rows collapsed by user).
  const banreview = useQuery({
    ...opts,
    queryKey: ["admin-ban-review", "rail-count"],
    queryFn: async () => {
      const res = await supabase.from("user_violations").select("user_id").eq("action_taken", "pending_ban_review");
      return new Set(await realUsers((unwrap(res) ?? []).map((r) => r.user_id))).size;
    },
  });
  // AdminCredentialQueue: the rows get_pending_credentials returns.
  const credentials = useQuery({
    ...opts,
    queryKey: ["admin-credential-queue", "rail-count"],
    queryFn: async () => {
      const rows = (unwrap(await supabase.rpc("get_pending_credentials")) ?? []) as { user_id: string }[];
      return (await realUsers(rows.map((r) => r.user_id))).length;
    },
  });
  // AdminExceptionQueue: open verification_exceptions.
  const exceptions = useQuery({
    ...opts,
    queryKey: ["admin-exception-queue", "rail-count"],
    queryFn: async () => {
      const res = await supabase.from("verification_exceptions").select("user_id").eq("status", "open");
      return (await realUsers((unwrap(res) ?? []).map((r) => r.user_id))).length;
    },
  });
  // AdminFraudDashboard: unresolved fraud_flags (its default view).
  const fraud = useQuery({
    ...opts,
    queryKey: ["admin-fraud-flags", "rail-count"],
    queryFn: async () => {
      const rows = unwrap(await supabase.from("fraud_flags").select("user_id").eq("resolved", false)) ?? [];
      return (await realUsers(rows.map((r) => r.user_id))).length;
    },
  });
  // FTU-1646: the Fraud screen also lists auto-ban settlement reviews and possible-match doubt checks
  // (AdminBanEvasionReview), whose jobs and payouts wait on a decision. Same reads, test people left out, under the
  // screen's own query keys so a decision there refreshes the number.
  const banSettlements = useQuery({
    ...opts,
    queryKey: ["admin-ban-settlement-reviews", "rail-count"],
    queryFn: async () => {
      const res = await supabase.rpc("admin_ban_settlement_reviews");
      let rows: { user_id: string }[];
      try {
        rows = (unwrap(res) ?? []) as unknown as { user_id: string }[];
      } catch (thrown) {
        // The screen's words ride only on a failure (this hook is in every desktop rail's bundle), as the card reads them.
        const copy = await loadModule(() => import("@/components/admin/adminRpcErrorCopy"));
        const words = copy?.rpcErrorMessage("admin_ban_settlement_reviews", thrown);
        if (words && thrown instanceof Error && Object.isExtensible(thrown)) Object.assign(thrown, { userMessage: words });
        throw thrown;
      }
      return (await realUsers(rows.map((r) => r.user_id))).length;
    },
  });
  const doubtMatches = useQuery({
    ...opts,
    queryKey: ["admin-ban-evasion-name-matches", "rail-count"],
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from("ban_evasion_matches")
          .select("user_id")
          .in("matched_on", [...DOUBT_CHECK_KINDS])
          .eq("auto_banned", false)
          .eq("resolved", false),
      ) ?? [];
      return (await realUsers(rows.map((r) => r.user_id))).length;
    },
  });
  // AdminIDVReview: the people in manual_review (the screen's "waiting"; `failed` is its rescue list).
  const idvreview = useQuery({
    ...opts,
    queryKey: ["admin-idv-review", "rail-count"],
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from("profiles").select("user_id, is_seed").eq("idv_status", "manual_review"),
      ) ?? [];
      return rows.filter((r) => r.is_seed !== true).length;
    },
  });
  // The Fraud row counts everything its screen lists as waiting: open flags, settlement reviews and doubt checks.
  const fraudTotal = fraud.data === undefined && banSettlements.data === undefined && doubtMatches.data === undefined
    ? undefined
    : (fraud.data ?? 0) + (banSettlements.data ?? 0) + (doubtMatches.data ?? 0);
  // Memoized on the five numbers so the rail's publish effect runs only when one moves.
  const data = useMemo<QueueCounts>(
    () => ({
      banreview: banreview.data,
      credentials: credentials.data,
      exceptions: exceptions.data,
      fraud: fraudTotal,
      idvreview: idvreview.data,
    }),
    [banreview.data, credentials.data, exceptions.data, fraudTotal, idvreview.data],
  );
  return {
    data,
    isError: banreview.isError || credentials.isError || exceptions.isError || fraud.isError || idvreview.isError
      || banSettlements.isError || doubtMatches.isError,
  };
}

/**
 * Open disputes, as AdminDisputes' Open tab lists them: jobs in `disputed`,
 * plus decided disputes whose settlement has not executed (stranded money the
 * screen pulls back into Open), test jobs left out. A failed read throws.
 */
async function fetchOpenDisputeCount(): Promise<number> {
  const [open, unsettled] = await Promise.all([
    supabase.from("jobs").select("id, is_seed").eq("status", "disputed"),
    supabase.from("disputes").select("job_id").eq("status", "decided").or("execution_status.is.null,execution_status.neq.executed"),
  ]);
  const openRows = unwrap(open) ?? [];
  const ids = new Set(openRows.filter((j) => j.is_seed !== true).map((j) => j.id));
  const seen = new Set(openRows.map((j) => j.id));
  const stranded = [...new Set((unwrap(unsettled) ?? []).map((r) => r.job_id))].filter((id) => !seen.has(id));
  if (stranded.length > 0) {
    const rows = unwrap(await supabase.from("jobs").select("id, is_seed").in("id", stranded)) ?? [];
    for (const j of rows) if (j.is_seed !== true) ids.add(j.id);
  }
  return ids.size;
}

/**
 * Design audit area 10 #2 (11-18): the Declutter row's number. Open problems (the same RPC the Declutter problems
 * card reads, test accounts left out), listings held for a look (DEC-568), sales waiting on a check (FTUD-60), plus shipping claims due to a seller (the claims card's RPC, test sellers left
 * out). The claims RPC is behind declutter_shipping; with that switch off its card is hidden and it counts as none.
 * Each key sits under its card's own prefix, so a decision there refreshes the badge. A failed read throws.
 */
function useDeclutterQueueCount(enabled: boolean) {
  const shippingOn = useFeature("declutter_shipping");
  const declutterOn = useFeature("declutter");
  // DEC-568 (deep audit 12-03): listings held for a look count too, the same read as the "listings to review" card
  // (test accounts left out), under its ["declutter", "admin-pending"] prefix so a decision there refreshes the badge.
  const held = useQuery({
    queryKey: ["declutter", "admin-pending", "rail-count"],
    queryFn: async () => {
      const m = await loadModule(() => import("@/lib/declutter/api"));
      if (!m) return untilReload();
      return (await m.fetchPendingForAdmin(false)).length;
    },
    enabled: enabled && declutterOn,
    staleTime: 60_000,
  });
  const problems = useQuery({
    queryKey: ["declutter", "admin-problems", "rail-count"],
    queryFn: async () => {
      const m = await loadModule(() => import("@/lib/declutter/handover"));
      if (!m) return untilReload();
      // DEC-604 review: a count only, so neither per-problem read runs on the server.
      return (await m.fetchOpenProblemsWithDetail(false, { withCase: false })).length;
    },
    enabled,
    staleTime: 60_000,
  });
  const claims = useQuery({
    queryKey: ["admin", "declutter-ship-claims-due", "rail-count"],
    queryFn: async () => {
      const res = await supabase.rpc("declutter_admin_ship_claims_due");
      let rows: { seller_id: string }[];
      try {
        rows = (unwrap(res) ?? []) as { seller_id: string }[];
      } catch (thrown) {
        // The admin words ride only on a failure (this hook is in every desktop rail's bundle), as the card reads them.
        const copy = await loadModule(() => import("@/components/admin/adminRpcErrorCopy"));
        const words = copy?.rpcErrorMessage("declutter_admin_ship_claims_due", thrown);
        if (words && thrown instanceof Error && Object.isExtensible(thrown)) Object.assign(thrown, { userMessage: words });
        throw thrown;
      }
      return (await withoutTestPeople(rows, (r) => [r.seller_id])).length;
    },
    enabled: enabled && shippingOn,
    staleTime: 60_000,
  });
  // FTUD-60 (first-time-user Declutter audit 12-11): "Sales waiting on a check" count too, since each one freezes the
  // seller's pay. The card's own read (real accounts only), under its ["declutter", "admin-flagged-sales"] prefix so a
  // decision there refreshes the badge. A sale already sent to Problems is counted there, not twice. Null (the read not
  // on the server yet) counts as none.
  const flagged = useQuery({
    queryKey: ["declutter", "admin-flagged-sales", "rail-count"],
    queryFn: async () => {
      const m = await loadModule(() => import("@/lib/declutter/adminFlaggedSales"));
      if (!m) return untilReload();
      return ((await m.fetchFlaggedSales(false)) ?? []).filter((s) => !s.problem_open).length;
    },
    enabled,
    staleTime: 60_000,
  });
  const data = problems.data === undefined ? undefined
    : problems.data + (shippingOn ? (claims.data ?? 0) : 0) + (declutterOn ? (held.data ?? 0) : 0) + (flagged.data ?? 0);
  return { data, isError: problems.isError || (shippingOn && claims.isError) || (declutterOn && held.isError) || flagged.isError };
}

/**
 * SHO-459 (fix queue 12-03): the Shops row's number. Open problems plus (SHO-515) refunds and
 * payouts a person has to decide (shops_admin_queue, the read under the Problems, Refunds and Payouts cards),
 * items waiting for a check (shops_admin_pending_items, the review card's read) and permits plus Secretary of State
 * numbers waiting (shops_admin_paperwork, the paperwork card's read), test rows left out as each card leaves them out.
 * Each key sits under its card's own prefix, so a decision there refreshes the badge. Every read is behind the
 * 'shops' switch, so with it off for this admin nothing is read and it counts as none. A failed read throws.
 */
export function useShopsQueueCount(enabled: boolean) {
  const on = useFeature("shops") && enabled;
  const opts = { enabled: on, staleTime: 60_000 } as const;
  const notSeed = (r: { is_seed?: boolean | null }) => r.is_seed !== true;
  const problems = useQuery({
    ...opts,
    queryKey: ["admin-shops-queue", "rail-count"],
    queryFn: async () => {
      const res = await supabase.rpc("shops_admin_queue");
      type Seed = { is_seed?: boolean | null };
      let data: {
        problems?: Seed[];
        refunds?: (Seed & { status: string; attempts: number })[];
        payouts?: (Seed & { status: string; attempts: number; on_hold: boolean })[];
      } | null;
      try {
        data = unwrap(res) as unknown as typeof data;
      } catch (thrown) {
        // The admin words ride only on a failure (this hook is in every desktop rail's bundle), as the Shops screen reads them.
        const copy = await loadModule(() => import("@/components/admin/adminRpcErrorCopy"));
        const words = copy?.rpcErrorMessage("shops_admin_queue", thrown);
        if (words && thrown instanceof Error && Object.isExtensible(thrown)) Object.assign(thrown, { userMessage: words });
        throw thrown;
      }
      return (data?.problems ?? []).filter(notSeed).length
        + (data?.refunds ?? []).filter((r) => notSeed(r) && refundNeedsAdmin(r)).length
        + (data?.payouts ?? []).filter((p) => notSeed(p) && payoutNeedsAdmin(p)).length;
    },
  });
  const items = useQuery({
    ...opts,
    queryKey: ["shops", "admin-pending-items", "rail-count"],
    queryFn: async () => {
      const m = await loadModule(() => import("@/lib/shops/items"));
      if (!m) return untilReload();
      return (await m.fetchPendingShopItems()).filter(notSeed).length;
    },
  });
  const paperwork = useQuery({
    ...opts,
    queryKey: ["admin-shops-paperwork", "rail-count"],
    queryFn: async () => {
      const m = await loadModule(() => import("@/lib/shops/permits"));
      if (!m) return untilReload();
      const p = await m.fetchPaperwork();
      return p.permits.filter(notSeed).length + p.registrations.filter(notSeed).length;
    },
  });
  const data = !on ? 0
    : problems.data === undefined || items.data === undefined || paperwork.data === undefined ? undefined
    : problems.data + items.data + paperwork.data;
  return { data, isError: on && (problems.isError || items.isError || paperwork.isError) };
}

/** JOB-583: what admin_queue_counts() answers. null = that one count could not be read (never 0). */
type ServerCounts = Partial<Record<
  | "stalled" | "banreview" | "credentials" | "exceptions" | "fraud" | "idvreview" | "disputes" | "support" | "reports"
  | "payouts" | "jobs" | "declutter_problems" | "declutter_flagged" | "declutter_held" | "declutter_ship_claims" | "shops",
  number | null
>>;

const ADMIN_QUEUE_COUNTS_KEY = ["admin-queue-counts"] as const;

/**
 * JOB-583: every queue's count from ONE read (was 20+ on every page). null while the server does not have the function
 * yet, and then each queue's own read below answers instead.
 *
 * Every screen refreshes the nav by invalidating its own queue's prefix. Those prefixes still hold the per-queue
 * queries below (idle when the one read works), so an invalidation reaching any of them re-reads the counts.
 */
function useServerCounts(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    return qc.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "invalidate") return;
      const key = event.query.queryKey;
      const railOnly = key[key.length - 1] === "rail-count" || key[key.length - 1] === "open-count" || key[key.length - 1] === "flagged-count";
      const watched = railOnly || key[0] === "admin-support" || key[0] === "admin-reports"
        || (key[0] === "admin" && (key[1] === "payouts-held-for-review" || key[1] === "job-payout-holds"));
      if (!watched) return;
      // An idle query stays "invalidated" and would never announce the next decision.
      if (event.query.isDisabled()) event.query.setState({ ...event.query.state, isInvalidated: false });
      void qc.invalidateQueries({ queryKey: ADMIN_QUEUE_COUNTS_KEY }, { cancelRefetch: false });
    });
  }, [qc, enabled]);
  return useQuery({
    queryKey: ADMIN_QUEUE_COUNTS_KEY,
    queryFn: async (): Promise<ServerCounts | null> => {
      const res = await supabase.rpc("admin_queue_counts");
      if (isMissingRpcNamed(res.error, "admin_queue_counts")) return null;
      return (unwrap(res) ?? null) as ServerCounts | null;
    },
    enabled,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });
}

/** The nav's numbers from the one read. A part that is switched off is not asked for, so it is not "unknown" either. */
export function countsFromServer(c: ServerCounts, on: { declutter: boolean; shipping: boolean; shops: boolean }): { data: PendingCounts; isError: boolean } {
  const n = (v: number | null | undefined) => v ?? undefined;
  const declutterParts = [c.declutter_problems, c.declutter_flagged, ...(on.declutter ? [c.declutter_held] : []), ...(on.shipping ? [c.declutter_ship_claims] : [])];
  const single = [c.stalled, c.banreview, c.credentials, c.exceptions, c.fraud, c.idvreview, c.disputes, c.support, c.reports, c.payouts, c.jobs];
  return {
    data: {
      stalled: n(c.stalled), banreview: n(c.banreview), credentials: n(c.credentials), exceptions: n(c.exceptions), fraud: n(c.fraud),
      idvreview: n(c.idvreview), disputes: n(c.disputes), support: n(c.support), reports: n(c.reports), payouts: n(c.payouts), jobs: n(c.jobs),
      declutter: c.declutter_problems == null ? undefined : declutterParts.reduce<number>((sum, v) => sum + (v ?? 0), 0),
      shops: on.shops ? n(c.shops) : 0,
    },
    isError: [...single, ...declutterParts, ...(on.shops ? [c.shops] : [])].some((v) => v == null),
  };
}

/**
 * JOB-582: the Jobs row's number, counted on the server (admin_flagged_job_count) so no jobs are downloaded for it. A
 * job asking for payment off Helpr used to be flagged only in the browser, and only once Jobs was open. Marking a flag
 * reviewed refreshes it (useResolvedFlags). Until 20261221201001 reaches the database the function is missing: no number.
 */
export const flaggedJobCountKey = ["admin-jobs", "flagged-count"] as const;
function useFlaggedJobCount(enabled: boolean) {
  return useQuery({
    queryKey: flaggedJobCountKey,
    queryFn: async () => {
      const res = await supabase.rpc("admin_flagged_job_count");
      if (res.error && isMissingRpcNamed(res.error, "admin_flagged_job_count")) return null;
      return unwrap(res) ?? 0;
    },
    enabled,
    staleTime: 60_000,
  });
}

/**
 * EVERY admin queue's open count, for the left nav on every page (an admin
 * should see a waiting ticket from Home, not only inside /admin), the mobile
 * admin rail and the Dashboard's Priority Alerts. Owner 2026-10-27.
 *
 * Support and Reports read the SAME cache entry as their screen's Pending /
 * New tab (supportQueueKey / reportsQueueKey, and the screen's own fetcher),
 * so the badge, the Priority Alert and the pill are one number. The screens
 * load lazily, so their fetchers are imported on first use: nothing here puts
 * a screen into the nav's own bundle.
 */
export function useAdminPendingCounts(wanted: boolean): { data: PendingCounts; isError: boolean } {
  const server = useServerCounts(wanted);
  const on = { declutter: useFeature("declutter"), shipping: useFeature("declutter_shipping"), shops: useFeature("shops") };
  // The reads below run only against a server that does not have admin_queue_counts yet.
  const enabled = wanted && server.data === null;
  const opts = { enabled, staleTime: 60_000, gcTime: 5 * 60_000 } as const;
  const stalled = useStalledQueueCount(enabled);
  const queues = useOpenQueueCounts(enabled);
  const support = useQuery({
    ...opts,
    queryKey: supportQueueKey("pending"),
    // A prevented preload resolves the import undefined (loadModule.ts): wait for the reload, never read off it.
    queryFn: () => loadModule(() => import("@/components/admin/AdminSupport").then((m) => m?.fetchSupportTickets)).then((fetch) => (fetch ? fetch("pending") : untilReload())),
  });
  const reports = useQuery({
    ...opts,
    // JOB-574: every OPEN report (new + investigating), not only the New tab: an investigating report is still open.
    queryKey: reportsQueueKey("open"),
    queryFn: () => loadModule(() => import("@/components/admin/adminReports/fetchReports").then((m) => m?.fetchReports)).then((fetch) => (fetch ? fetch("open") : untilReload())),
  });
  const disputes = useQuery({ ...opts, queryKey: ["admin-disputes", "open-count"], queryFn: fetchOpenDisputeCount });
  const declutter = useDeclutterQueueCount(enabled);
  const shops = useShopsQueueCount(enabled);
  const jobs = useFlaggedJobCount(enabled);
  const supportN = support.data?.length;
  // Design audit area 10 #5: a test-marked report is never counted.
  const reportsN = reports.data ? reports.data.filter((r) => !r.test_marked).length : undefined;
  const ownReads = useMemo<PendingCounts>(
    () => ({ ...queues.data, stalled: stalled.data, disputes: disputes.data, reports: reportsN, support: supportN, declutter: declutter.data, shops: shops.data, jobs: jobs.data ?? undefined }),
    [queues.data, stalled.data, disputes.data, reportsN, supportN, declutter.data, shops.data, jobs.data],
  );
  const counts = server.data;
  const fromServer = useMemo(
    () => (counts ? countsFromServer(counts, { declutter: on.declutter, shipping: on.shipping, shops: on.shops }) : null),
    [counts, on.declutter, on.shipping, on.shops],
  );
  if (fromServer) return { data: fromServer.data, isError: fromServer.isError || server.isError };
  return {
    data: ownReads,
    isError: server.isError || queues.isError || stalled.isError || disputes.isError || reports.isError || support.isError || declutter.isError || shops.isError || jobs.isError,
  };
}
