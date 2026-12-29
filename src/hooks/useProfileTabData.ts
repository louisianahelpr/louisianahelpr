/**
 * Per-tab data fetching for the Profile page, migrated from a stack of
 * manual `useState` + loading/loaded flags to React Query.
 *
 * Each tab's data is its own `enabled`-gated query keyed under
 * `["profile", userId, <section>]`, so:
 *  - switching away from a tab and back hits the cache instead of refetching,
 *  - React Query dedupes duplicate in-flight requests, and
 *  - the now-dead `loading`/`loaded` flag pairs disappear.
 *
 * Every queryFn pipes Supabase results through `unwrap()` so a failed fetch
 * surfaces as the query's error state (driving the existing inline
 * <ProfileSectionError /> banners) rather than silently blanking a section.
 */
import { fetchCrewJobIds } from "@/lib/crewJobs";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { formatName } from "@/lib/utils";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { PAID_OR_NO_CHECKOUT } from "@/lib/neverPaidStatuses";
import {
  buildHelperBadgeStats,
  helperSideFromRatings,
  helperSideReviews,
  type HelperBadgeStats,
  type HelperSideReviews,
} from "@/lib/helperBadgeStats";
import { JOB_READABLE_COLUMNS, readableJobRows, type ReadableJobRow } from "@/lib/jobColumns";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import type { EarnedTip } from "@/components/profile/earningsTab/types";
import { reviewText, withReviewTags } from "@/lib/reviewTags";

// The row as a signed-in client can read it: jobs.offered_to_helper_id is not
// selectable (20260915045110), so these reads name their columns.
type Job = ReadableJobRow;

export type ProfileReview = {
  /** The review's id: Report and Reply on You > Reviews about you (JOB-375). */
  id: string;
  /** This member's public reply to it, if any (respond_to_review). */
  responseText: string | null;
  rating: number;
  feedback: string | null;
  created_at: string;
  reviewerName: string;
  jobTitle: string;
  /** Board 179: which side of the job this member was on; null when the job could not be read. */
  side: "helpr" | "poster" | null;
};

export type ProfileViolation = {
  id: string;
  violation_type: string;
  description: string | null;
  action_taken: string;
  created_at: string | null;
  job_id: string | null;
};

export type ProfileStats = {
  completedCount: number;
  postedCount: number;
  avgRating: number | null;
  reviewCount: number;
  /** Inputs for the verification-ladder badge: jobs worked and reviews
   *  received AS A HELPR — the same builder the public profile uses, so the
   *  two surfaces agree (VN-14). `avgRating` / `reviewCount` above stay the
   *  headline rating shown beside the name. */
  helperBadgeStats: HelperBadgeStats;
};

const profileKey = (userId: string, section: string) =>
  ["profile", userId, section] as const;

/**
 * Helper stats (completed jobs, posted jobs, average rating, review count).
 * Only while a tab that shows them is open (`enabled`): the landing and Reviews. Every other tab opened from a link
 * sent these four reads for a landing nobody was looking at (loading-states-refresh 52422297028: 62 opened tabs).
 */
export function useProfileStats(userId: string | undefined, enabled: boolean) {
  return useQuery<ProfileStats>({
    queryKey: profileKey(userId ?? "", "stats"),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const id = userId!;
      const [helperJobsRes, reviewsRes, postedRes, publicStatsRes] = await Promise.all([
        // Test data never counts in any total, your own included (owner rule, b62).
        supabase.from("jobs").select("id", { count: "exact", head: true }).eq("helper_id", id).eq("status", "completed").eq("is_seed", false),
        supabase.from("reviews").select("rating, job_id").eq("reviewee_id", id).lte("feedback_visible_at", new Date().toISOString()),
        supabase.from("jobs").select("id", { count: "exact", head: true }).eq("customer_id", id).eq("is_seed", false),
        // Same aggregate the public profile reads, so the owner's ladder badge
        // is computed from the numbers visitors are shown (VN-14). The owner's
        // own row passes its gate even while pending.
        supabase.rpc("get_public_profile_stats", { p_user_ids: [id] }),
      ]);
      // Two of these are HEAD counts (no body, so no code): only unwrap()
      // carries their HTTP status to the retry policy (Q1182).
      unwrap(helperJobsRes);
      const ratings = unwrap(reviewsRes) ?? [];
      unwrap(postedRes);

      // Badge inputs are secondary: a failed aggregate must not blank the
      // landing, so it falls back to an exact own-row split instead.
      if (publicStatsRes.error && !isMissingRpcNamed(publicStatsRes.error, "get_public_profile_stats")) {
        report(publicStatsRes.error, {
          severity: "warning",
          tags: { area: "profile.helper_badge_stats" },
        });
      }
      const publicRow = publicStatsRes.error
        ? null
        : (publicStatsRes.data ?? []).find((r) => r?.user_id === id) ?? null;
      let helperReviews: HelperSideReviews;
      if (publicRow) {
        helperReviews = helperSideReviews(publicRow);
      } else {
        // Fallback: reviews on jobs this account WORKED. The owner is a party
        // to every one of their own jobs, so RLS lets this read all of them.
        const reviewedJobIds = [...new Set(ratings.map((r) => r.job_id))];
        const workedRes = reviewedJobIds.length
          ? await supabase.from("jobs").select("id").eq("helper_id", id).in("id", reviewedJobIds)
          : { data: [] as { id: string }[], error: null };
        if (workedRes.error) {
          report(workedRes.error, {
            severity: "warning",
            tags: { area: "profile.helper_badge_stats_fallback" },
          });
        }
        const workedIds = new Set((workedRes.data ?? []).map((j) => j.id));
        helperReviews = helperSideFromRatings(
          ratings.filter((r) => workedIds.has(r.job_id)).map((r) => r.rating),
        );
      }
      const completedCount = helperJobsRes.count || 0;
      return {
        completedCount,
        postedCount: postedRes.count || 0,
        // Q321: the owner's own count is the one visitors see (published, past
        // the blind period, job not cancelled). `ratings` is only the fallback
        // for when the aggregate is unavailable; it lacks the cancelled-job rule.
        avgRating: publicRow
          ? (publicRow.review_count ?? 0) > 0 ? Number(publicRow.avg_rating) : null
          : ratings.length > 0 ? ratings.reduce((s, r) => s + r.rating, 0) / ratings.length : null,
        reviewCount: publicRow ? publicRow.review_count ?? 0 : ratings.length,
        helperBadgeStats: buildHelperBadgeStats(
          publicRow?.completed_jobs_as_helper ?? completedCount,
          helperReviews,
        ),
      };
    },
  });
}

/** How many review ids one get_public_profile_reviews page asks for. */
const REVIEW_ID_PAGE = 500;

/**
 * The ids of the reviews about `userId` that get_public_profile_reviews shows (published, past the blind period, job
 * not cancelled, never between one person's own accounts), every page of them. Throws on a failed read.
 */
export async function publicReviewIds(userId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let offset = 0; ; offset += REVIEW_ID_PAGE) {
    const page = unwrap(
      await supabase.rpc("get_public_profile_reviews", { p_user_id: userId, p_limit: REVIEW_ID_PAGE, p_offset: offset }),
    ) ?? [];
    for (const r of page) ids.add(r.id);
    const total = Number(page[0]?.total_count ?? 0);
    if (page.length < REVIEW_ID_PAGE || offset + page.length >= total) return ids;
  }
}

/**
 * Full reviews list (with reviewer names + job titles resolved). Enabled on
 * the reviews tab only — the landing's hero preview was removed.
 */
export function useProfileReviews(userId: string | undefined, enabled: boolean) {
  return useQuery<ProfileReview[]>({
    queryKey: profileKey(userId ?? "", "reviews"),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const id = userId!;
      const visibleBy = new Date().toISOString();
      const [rowsRes, shownIds] = await Promise.all([
        withReviewTags(
          () =>
            supabase
              .from("reviews")
              .select("id, rating, feedback, tags, created_at, reviewer_id, job_id, response_text, jobs!inner(status)")
              .eq("reviewee_id", id)
              .lte("feedback_visible_at", visibleBy)
              .neq("jobs.status", "cancelled")
              .order("created_at", { ascending: false }),
          () =>
            supabase
              .from("reviews")
              .select("id, rating, feedback, created_at, reviewer_id, job_id, response_text, jobs!inner(status)")
              .eq("reviewee_id", id)
              .lte("feedback_visible_at", visibleBy)
              .neq("jobs.status", "cancelled")
              .order("created_at", { ascending: false }),
        ),
        publicReviewIds(id),
      ]);
      // Owner 11-05 (L4, Q2759): a review between two accounts of one person (the same phone) shows nowhere, your own
      // Profile tab included. Only the server can tell (profile_review_same_person is service_role only), so this list
      // keeps exactly the reviews get_public_profile_reviews shows for you. No fallback: a failed read is the tab's error.
      const data = (unwrap(rowsRes) ?? []).filter((r) => shownIds.has(r.id));
      if (data.length === 0) return [];
      // `reviewer_id` is nullable — an account deletion anonymises the review
      // rather than removing it, so the rating survives its author. Null is
      // dropped here rather than tolerated downstream: `get_safe_profiles`
      // takes a uuid[], and a null inside it is a malformed argument, not a
      // no-match. The review still renders; its author falls back to "User"
      // via `nameMap.get(...) || "User"` below.
      const reviewerIds = [
        ...new Set(data.map((r) => r.reviewer_id).filter((id): id is string => !!id)),
      ];
      const jobIds = [...new Set(data.map((r) => r.job_id))];
      const [profilesRes, jobsRes] = await Promise.all([
        supabase.rpc("get_safe_profiles", { user_ids: reviewerIds }),
        supabase.from("jobs").select("id, title, customer_id").in("id", jobIds),
      ]);
      // Enrichment only — a failure here degrades names to "User" / titles to
      // "Job" rather than blanking the reviews, so it deliberately does NOT
      // throw. It must still be OBSERVABLE though: dropping `.error` on the
      // floor is how "every reviewer is called User" becomes a bug nobody can
      // explain. (CLAUDE.md: never drop the Supabase error.)
      if (profilesRes.error) {
        report(profilesRes.error, { tags: { source: "useProfileReviews.reviewerNames" } });
      }
      if (jobsRes.error) {
        report(jobsRes.error, { tags: { source: "useProfileReviews.jobTitles" } });
      }
      const nameMap = new Map(profilesRes.data?.map((p) => [p.user_id, formatName(p.full_name)]) || []);
      const jobMap = new Map(jobsRes.data?.map((j) => [j.id, j.title]) || []);
      // Board 179: the member posted the job (customer_id) or worked it. A job whose poster
      // deleted their account has customer_id null, and then this member was the Helpr.
      const sideMap = new Map(jobsRes.data?.map((j) => [j.id, j.customer_id === id ? "poster" as const : "helpr" as const]) || []);
      return data.map((r) => ({
        id: r.id,
        responseText: r.response_text ?? null,
        rating: r.rating,
        feedback: reviewText(r.feedback, r.tags),
        created_at: r.created_at,
        // "a neighbor", not "User": every other consumer surface for this exact
        // state says "a neighbor" (PublicReviewWall, useActivityData,
        // DashboardGuest). "User" read like an unfilled placeholder rather than
        // a person who left, and it disagreed with the review panel about the
        // same review. A NULL reviewer_id is a deleted author: FORMER_MEMBER_LABEL
        // (Q369); admin screens say ADMIN_DELETED_ACCOUNT_LABEL.
        reviewerName: r.reviewer_id ? nameMap.get(r.reviewer_id) || "a neighbor" : FORMER_MEMBER_LABEL,
        jobTitle: jobMap.get(r.job_id) || "a job",
        side: sideMap.get(r.job_id) ?? null,
      }));
    },
  });
}

/** Earnings tab — helper's non-cancelled jobs + tips on completed jobs. */
export function useProfileEarnings(userId: string | undefined, enabled: boolean) {
  return useQuery<{ jobs: Job[]; tips: EarnedTip[] }>({
    queryKey: profileKey(userId ?? "", "earnings"),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const id = userId!;
      // GROUP JOBS: only ONE roster member is ever written to `jobs.helper_id`,
      // but `release-payout` transfers to EVERY member of `group_job_helpers`
      // (it reads the roster separately and fans out `budget / N` each). So a
      // `helper_id`-only query drops a completed group job from the earnings of
      // every member except the lead — money that was genuinely paid, missing
      // from the tab that exists to account for it.
      //
      // PostgREST cannot express `helper_id = me OR id IN (subquery)` in one
      // request. The roster is read BESIDE the member's own jobs, never before
      // them: read first, it made every Money visit wait for two round trips in
      // a row, and on a slow phone the page stood on its skeleton past 15 s
      // (e2e-journeys 51782713182). Only a member with a crew job their own
      // read did not return pays for a second one.
      // NO `is_seed` FILTER HERE, AND THE OMISSION IS DELIBERATE — READ THIS
      // BEFORE ADDING ONE BACK.
      //
      // It was added on 2026-09-04 for ME-042: seed fixtures written straight
      // into SQL with `payment_status='released'` and no `payout_transfers`
      // row made "total earned" ($349.60) disagree with the payout ledger
      // ($248.40). It was removed on 2026-09-06 because it filtered on the
      // wrong axis and broke a real screen. External QA ran a full job loop,
      // the poster approved and released, and the helper's Money tab (then "Earnings & Payouts")
      // read "$0.00 · total earned · 0 jobs" and "No earnings yet" — while My
      // Jobs → Done showed the same job at $105 with its proof photos.
      // Reproduced against prod: helper 437de07d (profile `is_seed=false`, a
      // real account, Stripe connected) had exactly one non-cancelled job,
      // 8133a907 "QA main loop mow and edge", `is_seed=true`. This one clause
      // was the whole reason every figure on that screen was zero.
      //
      // `is_seed` marks a FIXTURE ROW. It does not mark money that did not
      // move, which is what ME-042 was actually about, and it is not consulted
      // by My Jobs, by `useProfileStats`, or by the Work Record — so putting
      // it here is what made two screens disagree about one job. The honest
      // axis is `payment_status`, and it now lives in `isEarnedJob`
      // (earningsTabHelpers.ts): a completed job counts as earned only when
      // its money is `payout_pending` or `released`, so a refunded or
      // charged-back job stops counting as income too — which the old
      // `status === "completed"` test got wrong for every account, fixture or
      // not. Admin aggregates keep excluding `is_seed` unconditionally
      // (see src/config/showSeedJobs.ts); a platform-wide money figure and one
      // person's own ledger are not the same instrument.
      // helper_fee_flat_cents (roadmap F3, review N3): without the stamp a flat
      // job's take-home is priced on the viewer's tier, or at 5% with no 70c
      // once a crew job settles (more than the transfer). JOB_READABLE_COLUMNS
      // carries it (Q1839).
      const jobsQuery = () => supabase.from("jobs").select(JOB_READABLE_COLUMNS).neq("status", "cancelled");
      const [rosterIds, jobsRes, tipsRes] = await Promise.all([
        fetchCrewJobIds(id),
        jobsQuery().eq("helper_id", id).order("created_at", { ascending: false }),
        // Only PAID tips count toward displayed earnings. Unfiltered, a
        // `pending` row — written by create-payment before the tipper even
        // reaches Stripe, and left behind for good if they abandon checkout —
        // inflated the helper's earnings by money that never arrived.
        supabase.from("tips").select("id, amount, job_id, created_at, tipper_id").eq("helper_id", id).eq("payment_status", "paid"),
      ]);
      // Cast, not `.overrideTypes()`: see the note in src/lib/jobColumns.ts.
      const own = readableJobRows<Job>(unwrap(jobsRes));
      const crewIds = rosterIds.filter((jobId) => !own.some((j) => j.id === jobId));
      const crew = crewIds.length ? readableJobRows<Job>(unwrap(await jobsQuery().in("id", crewIds))) : [];
      // Newest first, as one read would have answered.
      const jobs = crew.length ? [...own, ...crew].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)) : own;
      const allTips = unwrap(tipsRes) ?? [];
      const completedJobIds = new Set(jobs.filter((j) => j.status === "completed").map((j) => j.id));
      return { jobs, tips: allTips.filter((t) => completedJobIds.has(t.job_id)) };
    },
  });
}

/** FTU-0652: the Schedule tab's job states. "completed" keeps past work days on the calendar (Upcoming leaves it out). */
export const SCHEDULE_POSTED_STATUSES: Database["public"]["Enums"]["job_status"][] = ["open", "accepted", "in_progress", "completed"];
export const SCHEDULE_ASSIGNED_STATUSES: Database["public"]["Enums"]["job_status"][] = ["accepted", "in_progress", "completed"];

/** Schedule tab — posted + assigned jobs (upcoming, plus finished ones for past days). */
export function useProfileSchedule(userId: string | undefined, enabled: boolean) {
  return useQuery<{ posted: Job[]; assigned: Job[] }>({
    queryKey: profileKey(userId ?? "", "schedule"),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const id = userId!;
      // JOB-242: an offer the Helpr has not accepted yet (helper_confirmed_at null) is not booked work, and a crew
      // seat lives in group_job_helpers (a crew job has no lead, Q407), so the crew Helpr's work days read it there.
      // FTU-0652: finished jobs too, so a past day you worked shows that job instead of "Nothing scheduled".
      const [posted, assigned, seats] = await Promise.all([
        supabase.from("jobs").select(JOB_READABLE_COLUMNS).eq("customer_id", id).in("status", SCHEDULE_POSTED_STATUSES).or(PAID_OR_NO_CHECKOUT).order("date_needed"), // JOBS-05: a post never paid for is no Helpr's job, so it is not on the calendar
        supabase.from("jobs").select(JOB_READABLE_COLUMNS).eq("helper_id", id).in("status", SCHEDULE_ASSIGNED_STATUSES).not("helper_confirmed_at", "is", null).order("date_needed"),
        supabase.from("group_job_helpers").select("job_id").eq("helper_id", id).eq("status", "accepted").is("helper_completed_at", null),
      ]);
      const solo = readableJobRows<Job>(unwrap(assigned));
      const seatJobIds = [...new Set((unwrap(seats) ?? []).map((r) => r.job_id))].filter((jid) => !solo.some((j) => j.id === jid));
      const crew = seatJobIds.length
        ? readableJobRows<Job>(unwrap(
            await supabase.from("jobs").select(JOB_READABLE_COLUMNS).in("id", seatJobIds).in("status", ["open", "accepted", "in_progress"]).order("date_needed"),
          ))
        : [];
      const all = [...solo, ...crew].sort((a, b) => String(a.date_needed ?? "").localeCompare(String(b.date_needed ?? "")));
      return { posted: readableJobRows<Job>(unwrap(posted)), assigned: all };
    },
  });
}

/** Landing inline job lists — opened from the posted/completed tabs. */
/** Warnings tab — the user's violation history. */
export function useProfileViolations(userId: string | undefined, enabled: boolean) {
  return useQuery<ProfileViolation[]>({
    queryKey: profileKey(userId ?? "", "violations"),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const id = userId!;
      const data = unwrap(
        await supabase.from("user_violations").select("*").eq("user_id", id).order("created_at", { ascending: false }),
      );
      return data ?? [];
    },
  });
}
