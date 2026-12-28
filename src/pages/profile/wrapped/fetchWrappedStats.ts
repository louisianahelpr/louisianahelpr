/** The year in review's read (moved out of HelprWrapped.tsx, 2026-12-28, the component size ratchet). */
import { serviceDate } from "../homeHistoryDates";
import { jobIsUnfundedDraft } from "@/components/job-card/activityFilters";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { unwrap } from "@/lib/supabaseResult";
import { publicReviewIds } from "@/hooks/useProfileTabData";
import { wrappedSeasonLabel } from "@/lib/format";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { earnedDollarsWithLedger, isEarnedJob } from "@/components/profile/earningsTab/earningsTabHelpers";
import { jobLocalMidnightMs } from "../../../../supabase/functions/_shared/cancellationFee";
import { posterKeptPaidDollars, type PosterChargedJob } from "@/lib/posterJobCost";
import { refundedCentsByJob } from "@/lib/posterSpend";
import { fetchCrewJobIds } from "@/lib/crewJobs";
import { readJobsAheadOfDb } from "@/lib/jobColumns";

/** The years a member can open, newest first: from the year they joined to this one (PRO-02). */
export function reviewYears(joinedAt: string | null | undefined, now: Date = new Date()): number[] {
  const thisYear = now.getFullYear();
  const joined = new Date(joinedAt ?? "").getFullYear();
  const first = Math.min(Number.isNaN(joined) ? wrappedSeasonLabel(now).year : joined, thisYear);
  return Array.from({ length: thisYear - first + 1 }, (_, i) => thisYear - i);
}

// NO HOURS TILE. The "earned" card used to carry a "~26 hrs" sublabel computed
// as `totalEarned / 15` — an undisclosed $15/hr assumption rendered in the same
// grid, at the same weight, as the figures that are actually measured. Nothing
// in this app records hours: not the job row, not the tracker, not the payout.
// So the number was a guess wearing a measurement's clothes, on the ONE screen
// built to be screenshotted and posted publicly, where a caption cannot travel
// with it. Disclosing the rate in the sublabel was the alternative and it is
// not enough — "~26 hrs (at $15/hr)" still leaves "26 hrs" as the thing a
// reader repeats. It is gone rather than annotated.

interface WrappedStats {
  jobsPosted: number;
  totalSpent: number;
  jobsCompleted: number;
  totalEarned: number;
  uniquePeople: number;
  topCategory: string | null;
  avgRating: number | null;
  reviewsGiven: number;
  reviewsReceived: number;
  /** True when at least one (but not every) stat query failed, so the
   *  numbers below are an undercount rather than the whole year. */
  incomplete: boolean;
}

/** One posted job as Wrapped reads it: the activity fields plus every column the poster's charge is built from. */
interface WrappedPostedJob extends PosterChargedJob {
  id: string;
  stripe_payment_intent_id: string | null;
  category: string | null;
  helper_id: string | null;
  status: string;
  payment_status: string | null;
  created_at: string;
  poster_completed_at: string | null;
  helper_completed_at: string | null;
}

export async function fetchWrappedStats(userId: string, YEAR: number, firstPayoutFee = 0): Promise<WrappedStats> {
  // The year window is the PLATFORM's year, not UTC's. `${YEAR}-01-01T00:00Z`
  // is 6pm on Dec 31 of the previous year in Louisiana, so the UTC bounds
  // silently pulled in the last six hours of last year and dropped the last
  // six hours of this one — including New Year's Eve, which is exactly when a
  // "year in review" gets opened. `jobLocalMidnightMs` resolves a YYYY-MM-DD
  // at midnight America/Chicago, the same primitive the job-date comparisons
  // use, so Wrapped and the rest of the app agree on which day a job was.
  const yearStart = new Date(jobLocalMidnightMs(`${YEAR}-01-01`)).toISOString();
  const yearEnd = new Date(jobLocalMidnightMs(`${YEAR + 1}-01-01`) - 1).toISOString();

  // F093 (owner UI audit 2026-11-09): Wrapped said "1 review received" while Reviews and Work record said "No
  // reviews yet". Measured on prod: the one review (12bef9e6) was left between two accounts of one person, which
  // get_public_profile_reviews / get_public_profile_stats hide everywhere (Q2759) and this direct read did not.
  // Received reviews now keep exactly the ids that RPC shows, the same rule the Reviews tab applies.
  const shownIdsPromise = publicReviewIds(userId).then(
    (ids) => ({ ids, error: null as unknown }),
    (error: unknown) => ({ ids: new Set<string>(), error }),
  );
  // FTU-0647: finished work belongs to the year it was DONE (serviceDate, the date Home history files it under), so a
  // job posted in December and finished in January is this year's. Both job reads take any row posted or finished in
  // the window; the exact day is decided below.
  const touchedThisYear = ["created_at", "poster_completed_at", "helper_completed_at"]
    .map((col) => `and(${col}.gte.${yearStart},${col}.lte.${yearEnd})`)
    .join(",");
  const inYear = (iso: string | null | undefined) => {
    const ms = Date.parse(iso ?? "");
    return ms >= Date.parse(yearStart) && ms <= Date.parse(yearEnd);
  };

  const workedQuery = () =>
    supabase
      .from("jobs")
      .select("id, budget, category, customer_id, helper_fee_percent, helper_fee_flat_cents, platform_fee_amount, urgent_fee, helpers_needed, is_group_job, payment_status, status, created_at, poster_completed_at, helper_completed_at")
      .eq("status", "completed")
      .or(touchedThisYear);
  const [postedRes, completedRes, reviewsGivenRes, reviewsReceivedRaw, profileRes, crewIdsRes, refundsRes] = await Promise.all([
    // `status` is selected so the MONEY figure below can be scoped to jobs
    // that actually happened. The row count stays every posted job.
    // FTU-0645: the charge columns too, so "paid for help" is what the card was
    // charged (posterPaidDollars), the same figure Home history shows per job.
    // onboarding_fee_amount is ahead of the db on some deploys, hence readJobsAheadOfDb.
    readJobsAheadOfDb(
      "id, budget, category, helper_id, status, payment_status, stripe_payment_intent_id, customer_fee_amount, urgent_fee, sales_tax_amount, onboarding_fee_amount, created_at, poster_completed_at, helper_completed_at",
      (columns) =>
        supabase
          .from("jobs")
          .select(columns)
          .eq("customer_id", userId)
          .or(touchedThisYear),
    ),
    workedQuery().eq("helper_id", userId),
    supabase
      .from("reviews")
      .select("id, rating")
      .eq("reviewer_id", userId)
      .gte("created_at", yearStart)
      .lte("created_at", yearEnd),
    // Reviews RECEIVED must obey the two filters `src/lib/reviewStats.ts`
    // names as the single source of truth: past the anti-retaliation reveal
    // (`feedback_visible_at`), and not attached to a cancelled job. Without
    // them this screen counted reviews the recipient is not yet allowed to
    // see. Measured on the seeded helper 2026-08-31: /profile showed
    // "5.0 · 1 review" while /wrapped showed "2 REVIEWS RECEIVED", because
    // review c3ee22a8 is embargoed until 2026-09-14 — and `bestRating` below
    // surfaced its score too. Wrapped is the app's most screenshotted screen,
    // so it was the one place the embargo leaked.
    supabase
      .from("reviews")
      .select("id, rating, jobs!inner(status)")
      .eq("reviewee_id", userId)
      .eq("status", "published")
      .lte("feedback_visible_at", new Date().toISOString())
      .neq("jobs.status", "cancelled")
      .gte("created_at", yearStart)
      .lte("created_at", yearEnd),
    supabase
      .from("profiles")
      .select("subscription_tier, subscription_expires_at")
      .eq("user_id", userId)
      .maybeSingle(),
    // PRO-04: the crews this member was on. A failed read is reported and says some of the year didn't load.
    fetchCrewJobIds(userId).then((ids) => ({ ids, error: null as unknown }), (error: unknown) => ({ ids: [] as string[], error })),
    // PRO-06: what came back to the card, so "paid for help" is what the Receipts page says.
    supabase.from("payment_refunds").select("job_id, amount_cents, stripe_payment_intent_id").eq("customer_id", userId),
  ]);
  const ownIds = new Set((completedRes.data ?? []).map((j) => j.id));
  const crewIds = crewIdsRes.ids.filter((id) => !ownIds.has(id));
  const crewRes = crewIds.length > 0 ? await workedQuery().in("id", crewIds) : { data: [], error: null };

  const shown = await shownIdsPromise;
  // A failed id read counts as a failed received-reviews read (never the unfiltered rows: that was the leak).
  // The response is spread, so its status rides along with the error (queryReadsThrowThroughUnwrap: never a bare
  // { data, error } that drops it).
  const reviewsReceivedRes = shown.error
    ? { ...reviewsReceivedRaw, data: null, error: shown.error as NonNullable<typeof reviewsReceivedRaw.error> }
    : { ...reviewsReceivedRaw, data: (reviewsReceivedRaw.data ?? []).filter((r) => shown.ids.has(r.id)) };

  for (const [label, res] of [
    ["posted", postedRes],
    ["completed", completedRes],
    ["reviews_given", reviewsGivenRes],
    ["reviews_received", reviewsReceivedRes],
    ["profile", profileRes],
    ["crew_roster", crewIdsRes],
    ["crew_jobs", crewRes],
    ["refunds", refundsRes],
  ] as const) {
    if (res.error) {
      report(res.error, {
        severity: "warning",
        tags: { area: `helpr_wrapped.${label}` },
        context: { user_id: userId },
      });
    }
  }

  // The four stat queries above are the page's whole substance — `profile`
  // only supplies a fee-percent fallback. If EVERY one of them failed this
  // isn't a quiet year, it's an outage: throw so React Query flags isError
  // and the page can offer a retry instead of telling someone with a full
  // year of history "No activity yet". If only some failed, hand back an
  // `incomplete` flag so the render side can say the numbers are partial
  // rather than presenting an undercount as the truth.
  const coreErrors = [
    postedRes.error,
    completedRes.error,
    reviewsGivenRes.error,
    reviewsReceivedRes.error,
  ].filter((e): e is NonNullable<typeof e> => !!e);

  if (coreErrors.length === 4) unwrap(postedRes); // all four failed: unwrap keeps the PostgREST code + HTTP status the retry policy reads (Q1182)

  // The SAME rows the Posted list counts (truth rule, audit 2026-10-21: a
  // poster saw "416 jobs posted" here while their Posted tab held a fraction
  // of that). A never-paid job is a draft, not a posted job: it leaves the
  // Posted list, its tab counts and Next up through `jobIsUnfundedDraft`, so
  // it leaves this year too.
  const postedRows = ((postedRes.data ?? []) as unknown as WrappedPostedJob[]).filter((j) => !jobIsUnfundedDraft(j));
  // Posted this year (an activity count) and finished this year (money and people) are two different sets (FTU-0647).
  const posted = postedRows.filter((j) => inYear(j.created_at));
  const finished = postedRows.filter((j) => j.status === "completed" && inYear(serviceDate(j)));
  const completed = [...(completedRes.data ?? []), ...(crewRes.data ?? [])].filter((j) => inYear(serviceDate(j)));
  const refunded = refundedCentsByJob(finished, refundsRes.data ?? []);
  const reviewsGiven = reviewsGivenRes.data ?? [];
  const reviewsReceived = reviewsReceivedRes.data ?? [];

  // Total spent — COMPLETED posted jobs only. This renders as "paid for
  // help", which is a claim about money that moved, so it cannot be
  // summed over `open`, `cancelled`, `disputed` and `pending_approval` jobs
  // the way it used to be: a poster who listed four $200 jobs and cancelled
  // all four was told they had invested $800 in their neighbours. Every other
  // money aggregate in the app scopes the same way (AdminExport, Admin
  // analytics, money-reconciliation all `.eq("status","completed")`).
  // `jobsPosted` below intentionally still counts every posted job — that one
  // is an activity count, not a money claim.
  const totalSpent = finished
    .reduce((acc, j) => acc + posterKeptPaidDollars(j, refunded.get(j.id)), 0); // a refunded job, or part, was not paid for
  // Total earned = take-home as on /work-record and Earnings: a job already paid out counts its transfer
  // (payout_transfers; Q1273: the one that bore the setup fee reads it lower), the rest resolve per job in
  // helperEarnings.ts (stamped fee, frozen %, tier rate; net urgent bonus; a group job's 1/N, hence helpers_needed).
  const feeFallbackPct = tierFeePercent(
    profileRes.data?.subscription_tier ?? null,
    profileRes.data?.subscription_expires_at ?? null,
  );
  // FTU-0646: a failed ledger read no longer blanks the page. It is reported, the earnings are worked out per job
  // without it, and the card says some of the year didn't load.
  const ledgerRes = await supabase.from("payout_transfers").select("job_id, amount_cents, status, metadata").eq("helper_id", userId);
  if (ledgerRes.error) report(ledgerRes.error, { severity: "warning", tags: { area: "helpr_wrapped.ledger" }, context: { user_id: userId } });
  const ledger = (ledgerRes.error ? [] : ledgerRes.data ?? []) as Array<{ job_id: string; amount_cents: number; status: "pending" | "paid" | "failed" | "reversed"; metadata: unknown }>;
  const totalEarned = earnedDollarsWithLedger(completed.filter(isEarnedJob), feeFallbackPct, firstPayoutFee, ledger);

  // Unique people worked with — union of helper_ids from posted jobs (who accepted)
  // and customer_ids from completed helper jobs. FTU-0647: finished posted jobs only (a cancelled one kept its helper_id).
  const peopleWorkedWith = new Set<string>([
    ...finished.map((j) => j.helper_id).filter(Boolean) as string[],
    ...completed.map((j) => j.customer_id).filter(Boolean) as string[],
  ]);

  // Top category by count across both sides
  const categoryCount: Record<string, number> = {};
  for (const j of [...new Set([...posted, ...finished]), ...completed]) {
    if (j.category) categoryCount[j.category] = (categoryCount[j.category] ?? 0) + 1;
  }
  const topCategory =
    Object.keys(categoryCount).sort((a, b) => (categoryCount[b] ?? 0) - (categoryCount[a] ?? 0))[0] ?? null;

  // AVERAGE rating received, the figure every other rating surface shows (reviewStats.ts), never the best single one:
  // a max is about the kindest reviewer, and on a shared card a stranger reads it as the person's standing.
  const receivedRatings = reviewsReceived.map((r) => r.rating).filter((r): r is number => typeof r === "number");
  const avgRating =
    receivedRatings.length > 0
      ? receivedRatings.reduce((acc, r) => acc + r, 0) / receivedRatings.length
      : null;

  return {
    jobsPosted: posted.length,
    totalSpent,
    jobsCompleted: completed.length,
    totalEarned,
    uniquePeople: peopleWorkedWith.size,
    topCategory,
    avgRating,
    reviewsGiven: reviewsGiven.length,
    reviewsReceived: reviewsReceived.length,
    incomplete: coreErrors.length > 0 || !!ledgerRes.error || !!crewIdsRes.error || !!crewRes.error || !!refundsRes.error,
  };
}
