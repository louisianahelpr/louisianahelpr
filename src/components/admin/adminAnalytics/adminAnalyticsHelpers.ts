import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { TIER_COLORS } from "../adminAnalyticsConstants";
import { HELPER_FEE_LEGACY_FALLBACK_PERCENT, helperFeePercentOrLegacy } from "@/lib/legacyFeeFallback";
import { helperTakeHomeDollars } from "@/lib/helperEarnings";
import { SUB_PRICE, type Job, type Profile, type Tip } from "./types";
import { TIER_ORDER, normalizeTier, type TierId } from "@/lib/subscriptionTiers";
import { formatCategory } from "@/lib/format";
import { isCapturedPayment } from "@/lib/capturedPayment";

// Pure metric computation for the admin analytics dashboard. Extracted VERBATIM
// from AdminAnalytics.tsx — no hooks, no state, no side effects. Given the raw
// profiles / jobs / tips, returns every derived value the dashboard renders.
/** user_id → that user's most-privileged role (admin > helper > customer). */
export function mostPrivilegedRoleByUser(rows: readonly { user_id: string; role: string }[]): Map<string, string> {
  const roleMap = new Map<string, string>();
  const priority = (r: string) => r === "admin" ? 1 : r === "helper" ? 2 : 3;
  for (const r of rows) {
    const existing = roleMap.get(r.user_id);
    if (!existing || priority(r.role) < priority(existing)) {
      roleMap.set(r.user_id, r.role);
    }
  }
  return roleMap;
}

export const computeMetrics = (
  profiles: Profile[],
  allJobs: Job[],
  tips: Tip[],
  /** Rows from `payout_transfers` — the authoritative ledger of money that
   *  actually moved. Optional so existing callers keep working; when absent the
   *  derived estimate is used and flagged via `helperPayoutsFromLedger`.
   *  Pass `null` when the query FAILED — that is not the same fact as "the
   *  ledger is empty", and the tiles render differently for each. */
  payoutTransfers?: { amount_cents: number | string; status: string; job_id?: string | null }[] | null,
) => {
  // ─── Computed metrics ───
  // Unified user model: there's no helper-vs-customer distinction at the
  // user level. Define cohorts by behavior instead — anyone who's applied
  // to a job is treated as supply-side; anyone who's posted as demand-side.
  // Same user can be both.
  const helperUserIds = new Set<string>();
  for (const j of allJobs) {
    if (j.helper_id) helperUserIds.add(j.helper_id);
  }
  // also count anyone who's applied (even if never selected)
  // (allApps state isn't fetched here today — fall back to helper_id from
  //  jobs, which captures actual workers; tracking applicants would need
  //  a separate query if we want full supply-side funnel.)
  const customerUserIds = new Set<string>();
  for (const j of allJobs) {
    if (j.customer_id) customerUserIds.add(j.customer_id);
  }
  const helpers = profiles.filter(p => helperUserIds.has(p.user_id));
  const customers = profiles.filter(p => customerUserIds.has(p.user_id));

  // ─── Activation funnels ───
  // Two SaaS-standard funnels: customer-side (revenue funnel) and
  // helper-side (supply funnel). Conversion % is computed against the
  // PRIOR stage so each row reads as "of the people who hit the prior
  // milestone, what % advanced?"
  const customerJobsByUser = new Map<string, number>();
  for (const j of allJobs) {
    if (j.customer_id) {
      customerJobsByUser.set(j.customer_id, (customerJobsByUser.get(j.customer_id) ?? 0) + 1);
    }
  }
  const customersWithFirstPost = new Set(allJobs.map(j => j.customer_id).filter((x): x is string => !!x));
  const customersWithFirstAccepted = new Set(
    allJobs
      .filter(j => ["accepted", "in_progress", "completed", "revision_requested", "disputed"].includes(j.status))
      .map(j => j.customer_id)
      .filter((x): x is string => !!x),
  );
  const customersWithRepeat = new Set(
    [...customerJobsByUser.entries()].filter(([, count]) => count >= 2).map(([uid]) => uid),
  );
  // Denominator = the correct SEMANTIC prior for each row (not literally the
  // row above). A repeat poster is a subset of "Posted first job", NOT of
  // "Got first accept" — the previous denominator was firstAccepted (4)
  // while repeat-poster count is 9, rendering as 225%. Chrome-drove
  // /admin?view=analytics 2026-07-08 with 9 repeats and 4 accepts.
  const customerFunnel = [
    { label: "Signed up", count: customers.length, of: customers.length },
    { label: "Posted first job", count: customersWithFirstPost.size, of: customers.length },
    { label: "Got first accept", count: customersWithFirstAccepted.size, of: customersWithFirstPost.size || 1 },
    { label: "Repeat poster (2+)", count: customersWithRepeat.size, of: customersWithFirstPost.size || 1 },
  ];

  const helperJobsByUser = new Map<string, number>();
  for (const j of allJobs) {
    if (j.helper_id && j.status === "completed") {
      helperJobsByUser.set(j.helper_id, (helperJobsByUser.get(j.helper_id) ?? 0) + 1);
    }
  }
  // The can-work milestone is a confirmed email: the only entry gate
  // (Q205b; this was approval_status === "approved").
  const helpersVerified = helpers.filter(p => p.email_verified);
  const helpersConnectOnboarded = helpersVerified.filter(p => !!(p as { stripe_account_id?: string }).stripe_account_id);
  const helpersWithFirstJob = new Set(
    allJobs.filter(j => j.helper_id && j.status === "completed").map(j => j.helper_id).filter((x): x is string => !!x),
  );
  // Same fix as customerFunnel — a helper can complete a job without ever
  // having a stripe_account_id (legacy data, admin-elevated test accounts).
  // Denominate "Completed first job" against Email verified (the actual
  // can-work milestone), not Connect onboarded. Was rendering 4/0 → 400%.
  const helperFunnel = [
    { label: "Signed up", count: helpers.length, of: helpers.length },
    { label: "Email verified", count: helpersVerified.length, of: helpers.length },
    { label: "Connect onboarded", count: helpersConnectOnboarded.length, of: helpersVerified.length || 1 },
    { label: "Completed first job", count: helpersWithFirstJob.size, of: helpersVerified.length || 1 },
  ];

  // ─── Monthly signup cohorts × current activity ───
  // For each of the last 6 months of signups, what % had any job activity
  // in the last 30 days? Answers "are users from cohort X still around?"
  // — a directional retention signal that doesn't require a multi-column
  // retention matrix (which would need much larger data volumes to be
  // meaningful given current scale).
  const now = new Date();
  const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const monthLabel = (d: Date) => chartMonthLabel(d, "UTC");
  const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

  // Active = appeared as customer_id or helper_id on any job updated in the last 30 days.
  const activeUserIds = new Set<string>();
  for (const j of allJobs) {
    const updatedAt = (j.updated_at ?? j.created_at) as string | null;
    if (!updatedAt) continue;
    if (new Date(updatedAt).getTime() < thirtyDaysAgoMs) continue;
    if (j.customer_id) activeUserIds.add(j.customer_id);
    if (j.helper_id) activeUserIds.add(j.helper_id);
  }

  const cohortMap = new Map<string, { date: Date; total: number; active: number }>();
  // Pre-seed the last 6 months so empty cohorts still appear (otherwise
  // a quiet month visually disappears, masking the dip).
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(sixMonthsAgo.getUTCFullYear(), sixMonthsAgo.getUTCMonth() + i, 1));
    cohortMap.set(monthKey(d), { date: d, total: 0, active: 0 });
  }
  for (const p of profiles) {
    if (!p.created_at) continue;
    const created = new Date(p.created_at);
    if (created < sixMonthsAgo) continue;
    const key = monthKey(created);
    const bucket = cohortMap.get(key);
    if (!bucket) continue; // older than 6 months
    bucket.total += 1;
    if (activeUserIds.has(p.user_id)) bucket.active += 1;
  }
  const cohortRetention = [...cohortMap.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
  const completedJobs = allJobs.filter(j => j.status === "completed");
  // Jobs where money is actually held or paid out (NOT refunded/cancelled),
  // AND a Stripe PaymentIntent proves it was charged (Q233: see capturedPayment.ts).
  const capturedJobs = allJobs.filter(isCapturedPayment);
  // Refunded jobs — money was returned, platform does NOT keep fees
  const refundedJobs = allJobs.filter(j => ["refunded"].includes(j.payment_status || ""));
  const openJobs = allJobs.filter(j => j.status === "open");
  const activeJobs = allJobs.filter(j => ["accepted", "in_progress"].includes(j.status));
  const cancelledJobs = allJobs.filter(j => j.status === "cancelled");
  const disputedJobs = allJobs.filter(j => j.status === "disputed");
  // Late cancellations where payment is still captured (not refunded)
  const lateCancelledPaidJobs = allJobs.filter(j => j.status === "cancelled" && j.late_cancellation && isCapturedPayment(j));

  // Gross Revenue = total amount collected via Stripe (budget + customer fee) for jobs with captured payments
  const totalRevenue = capturedJobs.reduce((s, j) => s + Number(j.budget || 0) + Number(j.customer_fee_amount || 0), 0);
  // Platform Profit = only fees from jobs where payment is still held (escrow/payout_pending/released)
  // Does NOT include refunded or cancelled-payment jobs since those fees were returned
  const totalFees = capturedJobs.reduce((s, j) => s + Number(j.customer_fee_amount || 0) + Number(j.platform_fee_amount || 0), 0);
  //
  // …but a SUM OF NULLS IS NOT ZERO PROFIT. `jobs.platform_fee_amount` is
  // nullable and is only written by the payment path; on a row it never wrote
  // (seeded data, a job captured before the column existed, a capture that
  // half-failed) it stays NULL and `Number(null || 0)` quietly folds it into
  // the total as 0. That is how this tile came to read
  //   "Platform Profit $0.00 — 0.0% of collected revenue"
  // directly beside "Payments Collected $3295.00 · 23 captured payments":
  // verified 2026-08-24 against prod, where all 23 captured jobs carry
  // platform_fee_amount = NULL and customer_fee_amount = 0. The platform did
  // not earn zero — nothing was ever recorded. A screen that cannot tell those
  // two apart is worse than a blank one, so count the gap and let the caller
  // render an em-dash instead of a number nobody should reconcile against.
  const capturedJobsMissingFee = capturedJobs.filter((j) => j.platform_fee_amount == null).length;
  /** False when NO captured job carries a recorded fee — the figure is unknown,
   *  not zero. True (with `capturedJobsMissingFee` > 0) means partial data, so
   *  the total is a floor. */
  const totalFeesKnown = capturedJobs.length === 0 || capturedJobsMissingFee < capturedJobs.length;
  // Late cancellation revenue the platform retains (cancellation fee commission)
  const lateCancelRevenue = lateCancelledPaidJobs.reduce((s, j) => {
    const cancFee = Number(j.cancellation_fee || 0);
    const commissionPercent = Number(j.helper_fee_percent ?? HELPER_FEE_LEGACY_FALLBACK_PERCENT);
    return s + (cancFee * commissionPercent / 100) + Number(j.customer_fee_amount || 0);
  }, 0);
  // HELPER PAYOUTS — read from the ledger, not recomputed from budgets.
  //
  // This used to derive it as `budget − budget × (helper_fee_percent ?? 10%)`
  // across completed jobs. Two things went wrong on live data: both completed
  // jobs carry `helper_fee_percent = NULL`, so it fell back to the legacy 10%
  // while release-payout had resolved the helper's live tier at 12%; and one of
  // those jobs has no transfer row at all yet was still counted as paid. The
  // screen reported $391.50 against $228.80 of money that actually moved — a
  // $162.70 overstatement, and a different number from Payout Batches, which
  // reads this same ledger and calls it "authoritative" in its own subtitle.
  //
  // Only SETTLED rows count; a pending or failed transfer is not money the
  // helper has.
  // `amount_cents`, not `amount` — the column is integer cents. Verified
  // against the live table before trusting it; summing a column that does not
  // exist would have silently produced 0 and looked like "no payouts yet".
  // Status is `paid` on prod today; the other two are accepted defensively.
  //
  // `null` means the READ FAILED and `undefined` means the caller never asked;
  // only an actual array is evidence about money. Distinguishing them is the
  // whole point — an RLS denial and an empty ledger both used to reduce to
  // `$0.00`, so a broken query was indistinguishable from a quiet platform.
  const settledTransfers = payoutTransfers
    ? payoutTransfers.filter((t) => t.status === "paid" || t.status === "completed" || t.status === "succeeded")
    : payoutTransfers; // preserves null / undefined
  const ledgerPayouts = settledTransfers
    ? settledTransfers.reduce((s, t) => s + Number(t.amount_cents || 0) / 100, 0)
    : undefined;

  // Kept for callers that do not pass the ledger — visible next to the reason
  // it is wrong, rather than deleted.
  // ONE take-home formula (helperEarnings.ts, Q765): roster split, the stamped
  // fee on a released row, the whole urgent bonus (Q362) split like the
  // budget (#114). Fallback percent = the row's own stamped rate.
  const derivedHelperPayouts = completedJobs.reduce(
    (s, j) => s + helperTakeHomeDollars(j, helperFeePercentOrLegacy(j.helper_fee_percent)),
    0,
  );
  const totalHelperPayouts = ledgerPayouts ?? derivedHelperPayouts;
  /** True when the figure above came from the ledger rather than an estimate. */
  const helperPayoutsFromLedger = ledgerPayouts !== undefined;
  /** The ledger read failed — the figure above is an ESTIMATE, say so. */
  const payoutLedgerUnavailable = payoutTransfers === null;
  /** How many settled rows the total is built from. Zero settled rows against a
   *  non-empty released bucket is a reconciliation gap, not a quiet month. */
  const settledTransferCount = settledTransfers ? settledTransfers.length : 0;
  const totalTips = tips.filter(t => t.payment_status === "paid" || t.payment_status === "completed").reduce((s, t) => s + Number(t.amount), 0);
  const avgJobValue = capturedJobs.length > 0 ? totalRevenue / capturedJobs.length : 0;
  const completionRate = allJobs.length > 0 ? (completedJobs.length / allJobs.length) * 100 : 0;
  const cancellationRate = allJobs.length > 0 ? (cancelledJobs.length / allJobs.length) * 100 : 0;
  const totalRefunded = refundedJobs.reduce((s, j) => s + Number(j.budget || 0) + Number(j.customer_fee_amount || 0), 0);

  // Subscription breakdown — one count PER TIER ON THE LADDER, not three
  // named constants. `subBasic/subPro/subElite` and a three-term revenue sum
  // meant every Plus subscriber counted as $0 of MRR and appeared in no chip
  // (CC-019): the admin dashboard under-reported revenue by exactly the tier
  // the owner had just launched, and would do it again for the next one.
  // `normalizeTier` also folds a legacy/miscased value into free rather than
  // dropping it from every bucket, so the counts always sum to helpers.length.
  const subCount = Object.fromEntries(
    TIER_ORDER.map(t => [t, helpers.filter(h => normalizeTier(h.subscription_tier) === t).length]),
  ) as Record<TierId, number>;
  const subFree = subCount.free;
  // Monthly subscription revenue estimate (matches live Stripe pricing — see
  // SubscriptionTab tier list, the single source of truth for these numbers).
  const totalSubRevenue = TIER_ORDER.reduce(
    (sum, t) => sum + subCount[t] * (t === "free" ? 0 : SUB_PRICE[t]),
    0,
  );

  // Category breakdown
  const categoryMap: Record<string, number> = {};
  const categoryRevenueMap: Record<string, number> = {};
  allJobs.forEach(j => {
    const cat = j.category ? formatCategory(j.category) : "other";
    categoryMap[cat] = (categoryMap[cat] || 0) + 1;
    // A finished job that was refunded brought in nothing.
    if (j.status === "completed" && j.payment_status !== "refunded") {
      categoryRevenueMap[cat] = (categoryRevenueMap[cat] || 0) + (j.budget || 0);
    }
  });
  const categoryData = Object.entries(categoryMap)
    .map(([name, count]) => ({ name, count, revenue: categoryRevenueMap[name] || 0 }))
    .sort((a, b) => b.count - a.count);

  // Monthly trends (last 6 months)
  const monthlyData: { month: string; revenue: number; fees: number; jobs: number; signups: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    const year = d.getFullYear();
    const month = d.getMonth();
    const label = chartMonthLabel(d);

    const monthCaptured = capturedJobs.filter(j => {
      const jd = new Date(j.created_at);
      return jd.getFullYear() === year && jd.getMonth() === month;
    });
    const monthCompleted = completedJobs.filter(j => {
      const jd = new Date(j.created_at);
      return jd.getFullYear() === year && jd.getMonth() === month;
    });
    const monthSignups = profiles.filter(p => {
      const pd = new Date(p.created_at);
      return pd.getFullYear() === year && pd.getMonth() === month;
    });

    monthlyData.push({
      month: label,
      revenue: monthCaptured.reduce((s, j) => s + (j.budget || 0) + (j.customer_fee_amount || 0), 0),
      fees: monthCaptured.reduce((s, j) => s + (j.customer_fee_amount || 0) + (j.platform_fee_amount || 0), 0),
      jobs: monthCompleted.length,
      signups: monthSignups.length,
    });
  }

  // Payout status
  const escrowJobs = allJobs.filter(j => j.payment_status === "escrow");
  const pendingPayouts = allJobs.filter(j => j.payment_status === "payout_pending");
  const releasedPayouts = allJobs.filter(j => j.payment_status === "released");
  const escrowTotal = escrowJobs.reduce((s, j) => s + (j.budget || 0), 0);
  // payout_pending is not yet released, so helperTakeHomeDollars applies the
  // row's stamped percent to the per-helper share (Q765), as before.
  const pendingPayoutTotal = pendingPayouts.reduce(
    (s, j) => s + helperTakeHomeDollars(j, helperFeePercentOrLegacy(j.helper_fee_percent)),
    0,
  );
  // The Released rung of the pipeline. Its two siblings (In Escrow, Payout
  // Pending) quote money the platform is still holding, so a job budget is the
  // right basis for them. Released money has LEFT — the only honest basis is
  // the transfer ledger, keyed by job. When the ledger holds nothing for these
  // jobs this is `null`, and the row renders an em-dash rather than a budget
  // figure dressed up as a settlement (it used to render no amount at all,
  // which is how the row ended up shaped differently from its siblings).
  const releasedJobIds = new Set(releasedPayouts.map((j) => j.id));
  const releasedLedgerRows = settledTransfers
    ? settledTransfers.filter((t) => t.job_id && releasedJobIds.has(t.job_id))
    : [];
  const releasedPayoutTotal = releasedLedgerRows.length > 0
    ? releasedLedgerRows.reduce((s, t) => s + Number(t.amount_cents || 0) / 100, 0)
    : null;

  // Subscription pie data
  // Highest tier first, derived from TIER_ORDER so a new rung appears in the
  // pie the day it exists rather than silently vanishing.
  const subPieData = [...TIER_ORDER]
    .reverse()
    .map(t => ({ name: TIER_PERKS[t].name, value: subCount[t], color: TIER_COLORS[t] }))
    .filter(d => d.value > 0);

  // Top helpers (by completed jobs)
  const helperJobCount: Record<string, number> = {};
  completedJobs.forEach(j => {
    if (j.helper_id) helperJobCount[j.helper_id] = (helperJobCount[j.helper_id] || 0) + 1;
  });

  // Accounts past the entry gate. There is no approval review (Q193) and
  // approval_status is retired (Q205b): email verification is the gate.
  const verifiedUsers = profiles.filter(p => p.email_verified).length;

  return {
    helperPayoutsFromLedger,
    payoutLedgerUnavailable,
    settledTransferCount,
    capturedJobsMissingFee,
    totalFeesKnown,
    releasedPayoutTotal,
    helpers,
    customers,
    customerFunnel,
    helperFunnel,
    monthLabel,
    cohortRetention,
    completedJobs,
    capturedJobs,
    refundedJobs,
    openJobs,
    activeJobs,
    cancelledJobs,
    disputedJobs,
    lateCancelledPaidJobs,
    totalRevenue,
    totalFees,
    lateCancelRevenue,
    totalHelperPayouts,
    totalTips,
    avgJobValue,
    completionRate,
    cancellationRate,
    totalRefunded,
    subCount,
    subFree,
    totalSubRevenue,
    categoryData,
    monthlyData,
    escrowJobs,
    pendingPayouts,
    releasedPayouts,
    escrowTotal,
    pendingPayoutTotal,
    subPieData,
    helperJobCount,
    verifiedUsers,
  };
};

/**
 * Design audit area 10 #27 (11-18): a chart month reads "Jun '26", never "Jun 26" (which reads as the 26th of June).
 */
export function chartMonthLabel(d: Date, timeZone?: string): string {
  const month = d.toLocaleString("en-US", { month: "short", ...(timeZone ? { timeZone } : {}) });
  const year = d.toLocaleString("en-US", { year: "2-digit", ...(timeZone ? { timeZone } : {}) });
  return `${month} '${year}`;
}
