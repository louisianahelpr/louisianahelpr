import type { CrewMemberStamps } from "@/lib/crewProgress";
import { useEffect, useCallback, useMemo } from "react";
import { guaranteeClaimMap, withGuaranteeClaim } from "@/lib/guarantee/cardClaim";
import { refundRequestMap, withRefundRequest } from "@/lib/refundRequests/cardRequest";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subscribeWithRecovery } from "@/lib/realtimeRecovery";
import { subscribeUserRealtime } from "@/lib/userRealtimeBus";
import { formatName } from "@/lib/utils";
import type { User as SupaUser } from "@supabase/supabase-js";
import type { Job, AppliedApp } from "@/components/job-card/activityConstants";
import { appliedCardMountsTracker, postedCardTrackerQueries } from "@/components/job-card/trackerMounts";
import type { TrackingData } from "@/components/JobTracking";
import { queryKeys } from "@/lib/queryKeys";
import { checkDrift } from "@/lib/checkDrift";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { crewTipsFor } from "@/lib/crewTips";
import { unwrap } from "@/lib/supabaseResult";
import { JOB_READABLE_COLUMNS, readJobsAheadOfDb, readableJobRows } from "@/lib/jobColumns";
import { readApplicationRows, readableApplicationRows } from "@/lib/applicationColumns";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import { fetchActivityCores, fetchLeanPostedCores, offerTargetMap } from "@/lib/activityCores";
import { fetchJobSeriesState } from "@/lib/jobSeriesState";
import { fetchClosedJobLabels } from "@/lib/closedJobLabels";
import { fetchMyOpenContinueDays, openContinueDaysFrom, type OpenContinueDay } from "@/lib/continueDayReads";
import { jobOnContinueDay } from "@/lib/continueDayWords";
import { activeContinueDayByJob, keepActiveContinueDays } from "@/lib/activityCoreContinueDays";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { backoutNoticeApplies, useBackoutNotices } from "@/lib/backoutNotices";
import { useConfirmDeadlines, waitsOnConfirm } from "@/hooks/useConfirmDeadlines";
import { loadModule, untilReload } from "@/lib/loadModule";
// Loaded with their reads, not with Home's first screen (AUD31-60, B61): scheduleChange pulls seriesDates and awardGate.
const scheduleChangeApi = () => loadModule(() => import("@/lib/scheduleChange"));
const scheduleClashesApi = () => loadModule(() => import("@/lib/scheduleClashes"));
import { closedApplicantsSummary } from "@/pages/posts/postedJobs/applicantBadge";

/* ============================================================================
   WHY THIS FILE IS FOUR QUERIES AND NOT ONE
   ----------------------------------------------------------------------------
   It used to be a single `useQuery` keyed on the USER — not on the tab — whose
   fetcher pulled everything both Activity tabs could possibly render, in nine
   dependent `await` points. Measured against a production build with the
   backend held at a fixed 200ms (Playwright + the happy-path fixtures, 375px),
   opening My Posts cost SEVEN dependent request waves and ~1.86s to the first
   card — and it paid for the My Jobs data on the way, and vice versa.

   The split:

     posted        what My Posts needs to paint a correct card   — ONE wave
     postedDetail  decoration that arrives after the list is up  — dependent
     applied       what My Jobs needs to paint a correct card    — TWO waves
     appliedDetail decoration that arrives after the list is up  — dependent

   The rule for which side of that line a field falls on is NOT "is it cheap" —
   it is "would the card render something WRONG without it". `applicantCounts`
   decides whether an open job sits in the "Needs you" bucket or "Waiting"
   (postedActivityBucket), and `helperReviewedJobIds`
   decides which primary button a card shows — so those stay in the core fetch
   even though each costs a query, and they were rewritten as embedded `!inner`
   filters on the user so they no longer have to WAIT for the job-id list
   first. Helper/poster names, tip+review badges, tracking rows and group-helper
   rosters only decorate a row that is already correct, and every consumer
   already guards on their absence, so those moved behind the paint.
   ========================================================================== */

/** Pre-fetched per-job side data — replaces what used to be one Supabase
    round-trip per rendered card. `null` means "we looked and there is no
    row yet"; absent means "we never looked" (handled gracefully by the
    consumer components). */
export interface GroupHelperLite {
  id: string;
  job_id: string;
  /** NULL once this roster member deletes their account — 20260902014651 kept
      the row and severed the identity, because the roster is the poster's
      record of who worked the job. Rendered as FORMER_MEMBER_LABEL, never as the
      generic "Helpr" fallback, which would be indistinguishable from a member
      whose profile lookup merely failed. */
  helper_id: string | null;
  status: string;
  /** This member's own confirmation of their spot. A crew has no lead (Q407):
      the cancellation quote counts confirmed members, one share each. */
  helper_confirmed_at?: string | null;
  /** This member's share of the budget in cents, frozen at hire (20260925154606). */
  share_cents?: number | null;
  /** This member's own lifecycle stamps (Q1382): the poster's roster shows
      where each member is and offers "Confirm they've arrived" per member. */
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  /** JOB-494: GPS verified this member's arrival, so the poster's tap is not needed (the 10-08 rule). */
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  helper_completed_at?: string | null;
  /** JOBS-3: the poster confirmed this member's work; they are paid on their own (rpc_poster_approve_member). */
  poster_confirmed_completion_at?: string | null;
  /** JOB-504: when this member's unanswered spot offer runs out (group_job_helpers.response_deadline). */
  response_deadline?: string | null;
  /** Nullable per the generated DB types (has a server default but the
      column accepts NULL). Forwarded as-is to the legacy GroupJobHelpers
      shape, which never read this field. */
  joined_at: string | null;
  helperName: string;
  /** JOB-513: the member's photo (get_safe_profiles avatar_url); null = none, the roster shows their initial. */
  helperAvatarUrl?: string | null;
}

/** What My Posts needs before it can paint a correct card. */
export interface PostedActivity {
  postedJobs: Job[];
  applicantCounts: Record<string, number>;
  /** Applications still awaiting the poster's decision — drives "Needs you". */
  pendingApplicantCounts: Record<string, number>;
  /** Per job: "1 applicant · offer expired" when its applications are all
   *  closed (closedApplicantsSummary). Absent = nothing to name. */
  closedApplicantSummaries: Record<string, string>;
}

/** Decoration for My Posts — resolves after the list is on screen. */
export interface PostedActivityDetail {
  helperNames: Record<string, string>;
  /** Avatar URL per helper, from the same get_safe_profiles row as the name —
   *  the Helpr profile tile on an expanded Posts card (VN-22). */
  helperAvatars: Record<string, string | null>;
  completedJobMeta: Record<string, CompletedJobMetaEntry>;
  latestTracking: Record<string, TrackingData | null>;
  groupHelpersByJob: Record<string, GroupHelperLite[]>;
}

/**
 * Tip / review state of one completed posted job. On a GROUP job (Q407: a crew
 * has no lead, one review per Helpr) `crewToReview` lists the members the
 * poster has not reviewed yet, in hire order, and `reviewed` means every member
 * has been. Absent on a single-helper job.
 */
interface CompletedJobMetaEntry {
  tipped: boolean;
  reviewed: boolean;
  crewToReview?: Array<{ id: string; name: string }>;
  /** Q709(c), owner 2026-10-05: on a crew, every member in hire order and
   *  whether this poster has tipped THEM (a paid tip naming that member). */
  crewTips?: Array<{ id: string; name: string; tipped: boolean }>;
}

/** What My Jobs needs before it can paint a correct card. */
export interface AppliedActivity {
  /** `posterName` is deliberately absent here — it is decoration, is only
      rendered on an EXPANDED card, and every consumer already guards on it. */
  appliedApps: AppliedApp[];
  declinedJobIds: Set<string>;
  helperReviewedJobIds: Set<string>;
}

/** Decoration for My Jobs — resolves after the list is on screen. */
export interface AppliedActivityDetail {
  posterNames: Record<string, string>;
  latestTracking: Record<string, TrackingData | null>;
}

const EMPTY_POSTED: PostedActivity = {
  postedJobs: [],
  applicantCounts: {},
  pendingApplicantCounts: {},
  closedApplicantSummaries: {},
};

const EMPTY_POSTED_DETAIL: PostedActivityDetail = {
  helperNames: {},
  helperAvatars: {},
  completedJobMeta: {},
  latestTracking: {},
  groupHelpersByJob: {},
};

const EMPTY_APPLIED: AppliedActivity = {
  appliedApps: [],
  declinedJobIds: new Set(),
  helperReviewedJobIds: new Set(),
};

const EMPTY_APPLIED_DETAIL: AppliedActivityDetail = {
  posterNames: {},
  latestTracking: {},
};

/** Owner bug 11-03: a job under way with an open SET continue day is dated by that day (jobOnContinueDay, the tracker's
    rule), so jobIsOverdue, the status lines and the poster's steps do not call it "Late" on its passed first date. */
const onContinueDay = <J extends { id: string; status?: string | null; date_needed?: string | null; start_time?: string | null }>(
  j: J, days: Record<string, OpenContinueDay>, active?: ReadonlyMap<string, unknown>,
): J => {
  if (j.status !== "in_progress") return j;
  const dated = jobOnContinueDay(j, days[j.id]);
  // JOB-205: the active (proposed or set) day rides on the job, so the buckets file it the way Home's to-do does.
  const day = active?.get(j.id);
  return day ? { ...dated, active_continue_day: day } : dated;
};

const isActiveStatus = (s: string | null | undefined) =>
  s === "accepted" || s === "in_progress" || s === "disputed";

// ---------------------------------------------------------------------------
// MY POSTS — core
// ---------------------------------------------------------------------------

/**
 * ONE wave. The two enrichment reads are scoped to "rows belonging to a job I
 * posted" with an embedded `!inner` filter rather than an `.in(jobIds)` list,
 * so they no longer have to wait for the jobs query to come back first. That
 * server-side-join pattern is the same one useActivityBadgeCounts has used
 * against production since the nav badges shipped.
 */
/** created_at descending, then id descending: a total order (see fetchPostedActivity). A missing created_at sorts last. */
function newestFirst(a: { id: string; created_at?: string | null }, b: { id: string; created_at?: string | null }): number {
  const ta = a.created_at ?? "";
  const tb = b.created_at ?? "";
  if (ta !== tb) return ta < tb ? 1 : -1;
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

export async function fetchPostedActivity(userId: string, opts: { lean?: boolean } = {}): Promise<PostedActivity> {
  // The third read here used to be `job_checkins WHERE type = 'start_request'`,
  // feeding a `startRequestedJobIds` set that gated the poster's "Confirm
  // Start" button. Nothing in this app has ever inserted a job_checkins row
  // (0 in prod), so the set was always empty and the button never rendered —
  // one query per Activity load, forever, for a control nobody could see.
  // Both cores in one request when the database has get_my_activity_cores (Q104; src/lib/activityCores.ts).
  // Null: the three reads below, as before.
  // Owner bug 11-03: the open continue days come in the cores payload (20261103231310), so a continuing job is never
  // "Late" and Activity stays ONE request; an older database or a failed cores read sends their own read.
  // Q2812: Home and the nav badge ask for the LEAN posted core (only the jobs Home can act on; fetchLeanPostedCores).
  // Without it (an older database, any failure) they read the whole posted core, as before.
  const cores = (opts.lean ? await fetchLeanPostedCores(userId) : null) ?? await fetchActivityCores(userId, "posted");
  // Home's first continue-days answer for the jobs I posted (20261106054856; src/lib/activityCoreContinueDays.ts).
  if (cores) keepActiveContinueDays(userId, "posted", (cores.posted_jobs as { id?: string }[]).map((j) => j?.id), cores.active_continue_days);
  const continueDays = openContinueDaysFrom(cores?.open_continue_days) ?? await fetchMyOpenContinueDays(userId, "posted");
  const [jobsRes, appCountRes, offerTargets] = cores ? [
    { data: cores.posted_jobs, error: null },
    { data: cores.poster_applications, error: null },
    offerTargetMap(cores.offer_targets),
  ] as const : await Promise.all([
    // Named columns, not `*`: jobs.offered_to_helper_id is not selectable by a
    // signed-in client (20260915045110, owner decision 2026-09-14), and `*`
    // would 42501 the whole read. The poster gets their own offerees from
    // get_job_offer_targets below and they are merged back onto the rows.
    // Q1461: plus the poster's own materials note, which their card shows.
    // poster_marked_done_at (owner 2026-10-25) files a cancelled job under Done.
    // It is newer than the deploy that may serve this build, so it is read
    // through readJobsAheadOfDb (dropped and asked again on 42703).
    readJobsAheadOfDb(`${JOB_READABLE_COLUMNS}, materials_note, onboarding_fee_amount, poster_marked_done_at, date_window_end`, (columns) => supabase
      .from("jobs")
      .select(columns)
      .eq("customer_id", userId)
      .order("created_at", { ascending: false })),
    // `status` rides along so the two counts below can be told apart. Without
    // it every application ever filed counted as an applicant, including the
    // ones already declined.
    supabase.from("applications").select("job_id, status, closed_reason, jobs!inner(customer_id)").eq("jobs.customer_id", userId),
    // Every job this user posted that carries an offer (poster-scoped server
    // side). Enrichment: a refusal is reported inside and reads as "no offer";
    // a dropped connection throws, so React Query retries this read.
    fetchJobOfferTargets(undefined, { throwOnNetwork: true }),
  ]);

  // Surface a failed primary fetch so the screen can show an ErrorState
  // instead of a misleading "nothing here yet" empty state.
  unwrap(jobsRes);

  // Enrichments — not fatal, but a silent drop means the poster sees 0
  // applicants and no start-request badge on jobs that actually have
  // them. Warn-report so we notice, then still degrade gracefully.
  if (appCountRes.error) {
    report(appCountRes.error, { severity: "warning", tags: { source: "useActivityData.applicantCounts" } });
  }
  /* TWO counts, deliberately.

     `applicantCounts` is EVERY application on the job. It is what the
     "Applicants (N)" button and the views→applications conversion rate in
     useJobAnalytics want: a declined applicant still applied, and dropping
     them would understate the funnel.

     `pendingApplicantCounts` is only the ones still awaiting a decision, and
     it is what the "Needs you" bucket wants. The bucket used to read the
     total, so an open job whose every applicant had been DECLINED sat under
     "Needs you" forever, insisting on a decision the poster had already made
     — and moved back out the moment any other field changed. Two different
     questions ("how many applied" vs "how many am I holding up"), so two
     different numbers. */
  const applicantCounts: Record<string, number> = {};
  const pendingApplicantCounts: Record<string, number> = {};
  (appCountRes.data ?? []).forEach((a) => {
    applicantCounts[a.job_id] = (applicantCounts[a.job_id] || 0) + 1;
    if (a.status === "pending") {
      pendingApplicantCounts[a.job_id] = (pendingApplicantCounts[a.job_id] || 0) + 1;
    }
  });
  // The collapsed card names what happened to applications nobody is waiting
  // on (owner, 2026-10-07), with the applicant list's own badge words.
  const closedByJob: Record<string, { status: string; closed_reason?: string | null }[]> = {};
  (appCountRes.data ?? []).forEach((a) => {
    if (a.status !== "pending") (closedByJob[a.job_id] ??= []).push(a);
  });
  const closedApplicantSummaries: Record<string, string> = {};
  for (const [jobId, apps] of Object.entries(closedByJob)) {
    const line = closedApplicantsSummary(apps);
    if (line) closedApplicantSummaries[jobId] = line;
  }

  // Cast, not `.overrideTypes()`: see the note in src/lib/jobColumns.ts.
  // Newest first, ties broken by id (Q2705, 11-17). Both reads order by created_at alone, and jobs created in one
  // statement share it to the microsecond (the cwv-lab poster's 5 seeded "in progress" jobs: 2026-11-08 18:28:13.691),
  // so two reads could list them in different orders: Posted's first cards, drawn from the lean read, reordered when
  // the whole list landed. One total order makes every read of the same jobs list them the same way.
  const rows = [...readableJobRows(jobsRes.data)].sort(newestFirst);
  // The series state rides on its own read (JOB_SERIES_STATE_COLUMNS: a
  // column the web deploy selects before db-deploy adds it must not fail the
  // whole list). Series parents only; never throws.
  const seriesState = await fetchJobSeriesState(
    rows.filter((j) => !j.parent_job_id && (j.recurrence_days?.length ?? 0) > 0).map((j) => j.id),
  );
  // JOB-502: crews where a member waits on my Confirm arrived / Confirm work (the cores payload; absent = none known).
  const crewMoveDue = new Set(cores?.crew_poster_move_due ?? []);
  const posterClaims = guaranteeClaimMap(cores?.poster_guarantee_claims);
  const posterRefunds = refundRequestMap(cores?.poster_refund_requests);
  const postedActiveDays = activeContinueDayByJob(cores?.active_continue_days);
  const postedJobs: Job[] = rows.map((j) => {
    // JOB-468: an open refund request rides on its job the same way.
    const row: Job = {
      ...onContinueDay(withRefundRequest(j, posterRefunds), continueDays, postedActiveDays),
      series_ended_on: null,
      series_split_ok: false,
      ...seriesState.get(j.id),
      offered_to_helper_id: offerTargets.get(j.id) ?? null,
    };
    // JOB-457: an open Helpr Guarantee request rides on its job (the buckets and the card's line read it).
    return withGuaranteeClaim(crewMoveDue.has(j.id) ? Object.assign(row, { crew_poster_move_due: true }) : row, posterClaims);
  });

  return {
    postedJobs,
    applicantCounts,
    pendingApplicantCounts,
    closedApplicantSummaries,
  };
}

// ---------------------------------------------------------------------------
// MY POSTS — deferred detail
// ---------------------------------------------------------------------------

export interface PostedDetailInputs {
  helperIds: string[];
  completedIds: string[];
  /** Jobs whose poster card mounts a <JobTracking> that would query: the
      batched tracking prefetch covers exactly these (trackerMounts.ts). */
  trackedIds: string[];
  groupIds: string[];
  /** Completed GROUP jobs: their crews are who the poster reviews (Q407). */
  completedGroupIds: string[];
}

/** The id sets `fetchPostedActivityDetail` needs, derived from the core data.
    Also the React Query key material, so the detail refetches exactly when the
    set of things it would look up has changed (including after an optimistic
    status patch moves a job into "completed" — its tip/review badge then
    genuinely matters). Sorted so key equality is order-independent. */
export function postedDetailInputs(postedJobs: Job[]): PostedDetailInputs {
  return {
    helperIds: [...new Set(postedJobs.filter((j) => j.helper_id).map((j) => j.helper_id!))].sort(),
    completedIds: postedJobs.filter((j) => j.status === "completed").map((j) => j.id).sort(),
    trackedIds: postedJobs.filter(postedCardTrackerQueries).map((j) => j.id).sort(),
    // Q707: an OPEN crew can already have hired members (a crew stays open
    // while it fills), and the card decides "booked" (no Edit) from this
    // roster, so open crews are fetched too.
    groupIds: postedJobs
      .filter((j) => (isActiveStatus(j.status) || j.status === "open") && j.is_group_job)
      .map((j) => j.id)
      .sort(),
    completedGroupIds: postedJobs
      .filter((j) => j.status === "completed" && j.is_group_job)
      .map((j) => j.id)
      .sort(),
  };
}

export async function fetchPostedActivityDetail(
  userId: string,
  inputs: PostedDetailInputs,
): Promise<PostedActivityDetail> {
  const { helperIds, completedIds, trackedIds, groupIds, completedGroupIds = [] } = inputs;

  const [helperProfilesRes, tipsRes, reviewsRes, trackingRes, groupHelpersRes, completedCrewRes] = await Promise.all([
    helperIds.length ? supabase.rpc("get_safe_profiles", { user_ids: helperIds }) : emptyResult<SafeProfileRow>(),
    completedIds.length
      // `payment_status = 'paid'` matters: without it ANY tips row counted as
      // "tipped", including the `pending` row create-payment writes before the
      // user reaches Stripe. So abandoning the checkout permanently locked the
      // Tip button to a disabled "Tipped" state for that job — the poster could
      // never tip, and the helper never got one, with nothing to show why.
      ? supabase.from("tips").select("job_id, helper_id").in("job_id", completedIds).eq("tipper_id", userId).eq("payment_status", "paid")
      : emptyResult<{ job_id: string; helper_id: string }>(),
    completedIds.length
      ? supabase.from("reviews").select("job_id, reviewee_id").in("job_id", completedIds).eq("reviewer_id", userId)
      : emptyResult<{ job_id: string; reviewee_id: string }>(),
    trackedIds.length ? fetchTracking(trackedIds) : emptyResult<TrackingRow>(),
    groupIds.length
      ? supabase
          .from("group_job_helpers")
          .select("id, job_id, helper_id, status, joined_at, helper_confirmed_at, share_cents, helper_on_the_way_at, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, helper_completed_at, poster_confirmed_completion_at, response_deadline")
          .in("job_id", groupIds)
      : emptyResult<GroupHelperRow>(),
    completedGroupIds.length
      ? supabase.from("group_job_helpers").select("job_id, helper_id, joined_at").in("job_id", completedGroupIds)
      : emptyResult<{ job_id: string; helper_id: string | null; joined_at: string | null }>(),
  ]);

  // Enrichment, not primary data — a failed name lookup degrades to the
  // "Helpr" fallback rather than blanking the tab, but must still be
  // observable (this RPC's grant has silently vanished before).
  if (helperProfilesRes.error) {
    report(helperProfilesRes.error, { severity: "warning", tags: { source: "useActivityData.helperNames" } });
  }
  // Post-completion badges (tipped / reviewed) — a silent drop makes an
  // already-tipped job re-prompt the poster to tip.
  if (tipsRes.error) report(tipsRes.error, { severity: "warning", tags: { source: "useActivityData.tipsBadge" } });
  if (reviewsRes.error) {
    report(reviewsRes.error, { severity: "warning", tags: { source: "useActivityData.reviewsBadge" } });
  }

  const helperNames: Record<string, string> = {};
  const helperAvatars: Record<string, string | null> = {};
  (helperProfilesRes.data ?? []).forEach((p) => {
    helperNames[p.user_id] = formatName(p.full_name, "Helpr");
    helperAvatars[p.user_id] = p.avatar_url ?? null;
  });

  const completedJobMeta: Record<string, CompletedJobMetaEntry> = {};
  completedIds.forEach((id) => {
    completedJobMeta[id] = { tipped: false, reviewed: false };
  });
  (tipsRes.data ?? []).forEach((t) => {
    if (completedJobMeta[t.job_id]) completedJobMeta[t.job_id].tipped = true;
  });
  const completedCrew = new Set(completedGroupIds);
  (reviewsRes.data ?? []).forEach((r) => {
    if (completedJobMeta[r.job_id] && !completedCrew.has(r.job_id)) completedJobMeta[r.job_id].reviewed = true;
  });

  // A crew (Q407): one review per member. `reviewed` only once every member
  // who still has an account has been reviewed; until then `crewToReview`
  // names who is left, in hire order.
  if (completedCrewRes.error) {
    report(completedCrewRes.error, { severity: "warning", tags: { source: "useActivityData.completedCrew" } });
  }
  if (completedGroupIds.length > 0 && !completedCrewRes.error) {
    const crewRows = [...(completedCrewRes.data ?? [])].sort((a, b) => (a.joined_at ?? "").localeCompare(b.joined_at ?? ""));
    const crewIds = [...new Set(crewRows.map((r) => r.helper_id).filter((id): id is string => !!id))];
    const { data: crewProfiles, error: crewProfilesErr } = crewIds.length
      ? await supabase.rpc("get_safe_profiles", { user_ids: crewIds })
      : { data: [] as SafeProfileRow[], error: null };
    if (crewProfilesErr) {
      report(crewProfilesErr, { severity: "warning", tags: { source: "useActivityData.completedCrewNames" } });
    }
    const crewNames = new Map((crewProfiles ?? []).map((p: SafeProfileRow) => [p.user_id, formatName(p.full_name, "Helpr")]));
    const reviewedPairs = new Set((reviewsRes.data ?? []).map((r) => `${r.job_id}:${r.reviewee_id}`));
    for (const jobId of completedGroupIds) {
      const meta = completedJobMeta[jobId];
      if (!meta) continue;
      const toReview = crewRows
        .filter((r) => r.job_id === jobId && r.helper_id && !reviewedPairs.has(`${jobId}:${r.helper_id}`))
        .map((r) => ({ id: r.helper_id as string, name: crewNames.get(r.helper_id as string) || "Helpr" }));
      const members = crewRows.filter((r) => r.job_id === jobId && r.helper_id).length;
      meta.crewToReview = toReview;
      meta.crewTips = crewTipsFor(jobId, crewRows, crewNames, tipsRes.data ?? []);
      meta.reviewed = members > 0 && toReview.length === 0;
    }
  }

  const groupHelpersByJob: Record<string, GroupHelperLite[]> = {};
  const groupRows = groupHelpersRes.error ? [] : (groupHelpersRes.data ?? []);
  if (groupRows.length > 0) {
    // Departed members (null helper_id) are filtered out before the `.in()`
    // list is built: a null inside a PostgREST `in.(...)` is a malformed
    // filter, not a no-match, and there is no profile to fetch for them.
    const groupHelperIds = [
      ...new Set(groupRows.map((r) => r.helper_id).filter((id): id is string => !!id)),
    ];
    // Batch the profile lookup for every group helper across every job —
    // one round-trip, regardless of how many group-job cards are open. Skipped
    // entirely when every member of every roster has departed, so we never
    // send `user_id=in.()`.
    // get_safe_profiles, like every other name lookup in this file: the
    // poster cannot read another account's `profiles` row (RLS), so that
    // select came back EMPTY with no error and every crew member read "Helpr"
    // (measured 2026-10-05 on prod as poster-e2e, Q1382).
    const { data: profiles, error: groupHelperProfilesError } = groupHelperIds.length
      ? await supabase.rpc("get_safe_profiles", { user_ids: groupHelperIds })
      : { data: [] as SafeProfileRow[], error: null };
    if (groupHelperProfilesError) {
      report(groupHelperProfilesError, { severity: "warning", tags: { source: "useActivityData.groupHelperNames" } });
    }
    const nameMap = new Map(profiles?.map((p) => [p.user_id, formatName(p.full_name, "Helpr")]) ?? []);
    const avatarMap = new Map(profiles?.map((p) => [p.user_id, p.avatar_url ?? null]) ?? []);
    for (const row of groupRows) {
      (groupHelpersByJob[row.job_id] ??= []).push({
        ...row,
        helperAvatarUrl: row.helper_id ? avatarMap.get(row.helper_id) ?? null : null,
        helperName: row.helper_id
          ? nameMap.get(row.helper_id) || "Helpr"
          : FORMER_MEMBER_LABEL,
      });
    }
  }

  return {
    helperNames,
    helperAvatars,
    completedJobMeta,
    latestTracking: latestTrackingByJob(trackedIds, trackingRes),
    groupHelpersByJob,
  };
}

// ---------------------------------------------------------------------------
// MY JOBS — core
// ---------------------------------------------------------------------------

/**
 * ONE wave. Everything here is answerable from nothing but the user id — the
 * applications, the job rows behind them, the pending direct offers, the
 * job-denial violations, and the reviews this helper has already written.
 *
 * ── IT WAS TWO, AND THE SECOND ONE WAS NOT DEPENDENT ─────────────────────
 * Owner, 2026-09-21: "check into jobs exhaustivly bc it stills jumps really
 * bad and takes long to load."
 *
 * `get_jobs_for_my_applications()` used to be awaited AFTER `appsRes`, inside
 * `if (apps.length > 0)`. The note on that call already said the reason it
 * needn't be: "The RPC is keyed off my applications server-side, so it needs
 * no id list". The only thing the await bought was skipping one cheap RPC for
 * a helper with zero applications — paid for by a whole extra round trip for
 * every helper who has any.
 *
 * Measured on prod (helper-e2e, /jobs at 375, this checkout's local build,
 * Chromium, 2026-09-21), the request timeline from `goto`:
 *
 *     +180ms   GET  applications?select=*          ← wave 1 issued
 *     +548ms   POST rpc/get_jobs_for_my_applications  ← wave 2, on wave 1's reply
 *     ~1050ms  first card in the DOM
 *
 * Two serial Supabase round trips of ~350-500ms each, for two reads that
 * could have left together. `directOffersRes` is the proof it was safe: that
 * RPC is also unconditional, also keyed off the caller, and has always been in
 * wave 1.
 *
 * The `jobIds` intersection is unchanged and still deliberate — the RPC's row
 * set is scoped to the map of apps in THIS payload, not trusted to match it.
 */
export async function fetchAppliedActivity(userId: string): Promise<AppliedActivity> {
  // Both cores in one request when the database has get_my_activity_cores (Q104; src/lib/activityCores.ts).
  // Null: the five reads below, as before.
  const cores = await fetchActivityCores(userId, "applied");
  // ...and for the jobs I applied to (the server scopes the key to my applications' job ids).
  if (cores) keepActiveContinueDays(userId, "applied", (cores.my_applications as { job_id?: string }[]).map((a) => a?.job_id), cores.active_continue_days);
  const continueDays = openContinueDaysFrom(cores?.open_continue_days) ?? await fetchMyOpenContinueDays(userId, "applied");
  const [appsRes, jobsRes, directOffersRes, violationsRes, helperReviewsRes] = cores ? [
    { data: cores.my_applications, error: null },
    { data: cores.application_jobs as Job[], error: null },
    { data: cores.direct_offers as Job[], error: null },
    { data: cores.violations, error: null },
    { data: cores.reviews, error: null },
  ] as const : await Promise.all([
    // The readable columns, not "*": flag_reason is withheld from clients (Q1232).
    // Through readApplicationRows: it retries without a column the database
    // does not have yet (42703) when the web ships ahead of db-deploy (Q1206).
    readApplicationRows((columns) => supabase.from("applications").select(columns).eq("helper_id", userId).order("created_at", { ascending: false })),
    /* The job rows behind my applications. An RPC rather than
       `.in("id", jobIds)` because a helper with a merely PENDING application
       is not entitled to the poster's street address, and no RLS policy can
       withhold one column: `get_jobs_for_my_applications()` returns the
       identical row set (proven equal to the policy predicates over live data)
       with the address masked to "City, ST" — unless I'm the poster or the
       assigned helper, who still get it in full. Keyed off my applications
       server-side, so it takes no id list and needs nothing from the query
       above; see the note on this function for what awaiting it cost. */
    supabase.rpc("get_jobs_for_my_applications"),
    // Pending direct offers come through an RPC, not the table. The street
    // address in `jobs.location` is withheld until the offer is ACCEPTED, and
    // RLS is row-level — a policy that grants the row hands over every column.
    // `get_my_pending_direct_offers()` returns the same rows (same filter,
    // same ordering) with `mask_job_location()` applied, exactly as the browse
    // RPCs already do. Accepting the offer stamps `helper_id = me`, and the
    // unchanged "Users can view their own jobs" policy then gives the full
    // address.
    supabase.rpc("get_my_pending_direct_offers"),
    supabase.from("user_violations").select("job_id").eq("user_id", userId).eq("violation_type", "job_denial"),
    // No `.in("job_id", …)` any more — one column, scoped to reviews this user
    // wrote, so it can be issued in wave 1 instead of waiting for the app list.
    supabase.from("reviews").select("job_id").eq("reviewer_id", userId),
  ]);

  unwrap(appsRes);
  unwrap(directOffersRes);

  // Runtime Zod check at one of the app's highest-stakes Supabase reads —
  // see validateResult.ts. The applied-jobs list drives the entire helper
  // Activity tab; a schema mismatch here means wrong status badges, stale
  // proposed rates, or missing applications. Logged-only — the screen
  // still renders the raw payload on drift.
  if (appsRes.data) {
    checkDrift("helperApplications", appsRes.data, "useActivityData.applicationsForHelper");
  }

  // Enrichments — a dropped violations fetch would show declined jobs as
  // normal-pending, a dropped checkins fetch would hide start-request
  // badges, and a dropped reviews fetch would re-prompt for a review the
  // helper already left. Warn-report + degrade rather than crash.
  if (violationsRes.error) {
    report(violationsRes.error, { severity: "warning", tags: { source: "useActivityData.helperDeclinedJobs" } });
  }
  if (helperReviewsRes.error) {
    report(helperReviewsRes.error, { severity: "warning", tags: { source: "useActivityData.helperReviews" } });
  }

  let appliedApps: AppliedApp[] = [];
  const apps = readableApplicationRows(appsRes.data);
  if (apps.length > 0) {
    const jobIds = new Set(apps.map((a) => a.job_id));
    // The applied-jobs list is meaningless without the job rows behind it —
    // a failed jobs fetch would leave every app with `job: null` and render
    // a blank tab. Surface it as a query error, like the primary fetches.
    //
    // Checked HERE rather than beside the primary reads above, deliberately: a
    // helper with no applications has no cards for these rows to be missing
    // from, and failing their whole tab on an RPC whose result would have
    // been discarded is worse than the extra request the move above costs.
    unwrap(jobsRes);
    // We still intersect with `jobIds` to keep the map scoped to the apps in
    // this payload rather than trusting the RPC's row set to match it.
    const jobMap = new Map(
      (jobsRes.data ?? []).filter((j) => jobIds.has(j.id)).map((j) => [j.id, j]),
    );
    // The series state for the Helpr's series parents too (A2-C42, lead 2026-10-29): without it every Helpr
    // card read a split series as one-Helpr (series_split_ok unknown). Same never-throwing read as posted rows.
    const appliedSeries = await fetchJobSeriesState(
      [...jobMap.values()].filter((j) => !j.parent_job_id && (j.recurrence_days?.length ?? 0) > 0).map((j) => j.id),
    );
    // JOBS-12: a job closed to this Helpr has no row above; its title and date come from their own applications.
    const helprClaims = guaranteeClaimMap(cores?.helpr_guarantee_claims);
    const helprRefunds = refundRequestMap(cores?.helpr_refund_requests);
    // W-NEEDS: my own roster row on each crew job I'm on, so its bucket and the badge follow my part (asCrewMember).
    const crewSlots = await fetchMyCrewSlots(userId, apps.filter((a) => a.status === "accepted" && jobMap.get(a.job_id)?.is_group_job === true).map((a) => a.job_id));
    const crewReports = await fetchCrewReportsAboutMe(userId, [...crewSlots.keys()].filter((jobId) => jobMap.get(jobId)?.status === "disputed"));
    const closedLabels = await fetchClosedJobLabels(apps.some((a) => !jobMap.has(a.job_id)));
    const activeDays = activeContinueDayByJob(cores?.active_continue_days);
    appliedApps = apps.map((a) => {
      const row = jobMap.get(a.job_id);
      // JOB-468: an open refund request waiting on my answer rides on its job.
      const job = row && withRefundRequest(row, helprRefunds);
      // JOB-457: an open Helpr Guarantee request on the job rides on it (the buckets and the card's line read it).
      return { ...a, job: job ? withGuaranteeClaim({ ...onContinueDay(job, continueDays, activeDays), ...appliedSeries.get(job.id), ...(crewSlots.has(job.id) ? { crew_slot: crewSlots.get(job.id) } : {}), ...(crewReports.has(job.id) ? { crew_report_about_me: crewReports.get(job.id) } : {}) }, helprClaims) : null, closed_job_label: job ? null : closedLabels.get(a.job_id) ?? null };
    });
  }

  const directOffers = directOffersRes.data ?? [];
  if (directOffers.length > 0) {
    const synthetic: AppliedApp[] = directOffers.map((job) => ({
      id: `direct-${job.id}`,
      job_id: job.id,
      helper_id: userId,
      status: "pending",
      message: null,
      offer_message: null,
      // A direct offer has NO `applications` row behind it — this literal is
      // the synthetic stand-in for one, and `get_my_pending_direct_offers()`
      // returns `jobs` rows, which carry no decline reason to copy. The offer
      // is pending by construction (that RPC returns only pending offers), so
      // it has never been declined and the column's own default, null, is the
      // truthful value — same as `message` / `offer_message` above. A real
      // decline goes through `useOfferHandlers`, which writes the reason onto
      // a real row.
      decline_reason: null,
      // No applications row stands behind a direct offer, so nothing has
      // closed one: null, the column's default.
      closed_reason: null,
      // Same reasoning as `decline_reason`: these belong to the contact-info
      // scanner (20260907005738), which runs on the text of a REAL application
      // as it is written. A direct offer has no such row and no applicant-authored
      // text to scan, so it has never been flagged — not-flagged is the truthful
      // value here, not a placeholder.
      flag_reason: null,
      flagged_hidden: false,
      offer_message_flagged_hidden: false,
      // 20260907061408 snapshots the job's 2dp point onto a real application at
      // apply time so the proximity RPCs read a fixed point instead of a
      // poster-movable one. A direct offer never went through apply, so there
      // is no snapshot — and nothing reads these off a synthetic row.
      job_latitude: null,
      job_longitude: null,
      attachment_urls: null,
      poster_viewed_at: null,
      stake_amount: null,
      stake_status: "none",
      // A direct offer is the poster's own day/time: there is no applicant suggestion.
      suggested_date: null,
      suggested_start_time: null,
      created_at: job.created_at,
      updated_at: job.updated_at,
      job,
    }));
    const existingIds = new Set(appliedApps.map((a) => a.job_id));
    appliedApps = [...synthetic.filter((s) => !existingIds.has(s.job_id)), ...appliedApps];
  }

  return {
    appliedApps,
    declinedJobIds: new Set(
      (violationsRes.data ?? []).map((v) => v.job_id).filter((id): id is string => Boolean(id)),
    ),
    helperReviewedJobIds: new Set((helperReviewsRes.data ?? []).map((r) => r.job_id)),
  };
}

/** For each disputed crew job: whether its open report is about me. A failed read is reported and says nothing. */
async function fetchCrewReportsAboutMe(userId: string, jobIds: string[]): Promise<Map<string, boolean>> {
  if (jobIds.length === 0) return new Map();
  const [cases, sides] = await Promise.all([
    supabase.from("disputes").select("id, job_id").in("job_id", jobIds).eq("status", "open"),
    supabase.from("crew_dispute_sides").select("dispute_id, report_words").eq("helper_id", userId).in("job_id", jobIds),
  ]);
  const error = cases.error ?? sides.error;
  if (error) {
    report(error, { severity: "warning", tags: { source: "useActivityData.crewReportsAboutMe" } });
    return new Map();
  }
  const mine = new Set((sides.data ?? []).filter((s) => s.report_words).map((s) => s.dispute_id));
  return new Map((cases.data ?? []).map((d) => [d.job_id, mine.has(d.id)]));
}

/** My roster rows on these crew jobs, by job. A failed read is reported and leaves the job row's own bucket. */
async function fetchMyCrewSlots(userId: string, jobIds: string[]): Promise<Map<string, CrewMemberStamps>> {
  if (jobIds.length === 0) return new Map();
  const res = await supabase.from("group_job_helpers")
    .select("job_id, helper_confirmed_at, helper_on_the_way_at, helper_arrival_verified_at, helper_arrived_at, poster_confirmed_arrival_at, helper_completed_at, response_deadline")
    .eq("helper_id", userId).in("job_id", jobIds);
  if (res.error) {
    report(res.error, { severity: "warning", tags: { source: "useActivityData.myCrewSlots" } });
    return new Map();
  }
  return new Map((res.data ?? []).map((r) => [r.job_id, r]));
}

// ---------------------------------------------------------------------------
// MY JOBS — deferred detail
// ---------------------------------------------------------------------------

export interface AppliedDetailInputs {
  posterIds: string[];
  /** Jobs whose Helpr card mounts a tracker (trackerMounts.ts). */
  trackedIds: string[];
}

export function appliedDetailInputs(appliedApps: AppliedApp[]): AppliedDetailInputs {
  return {
    posterIds: [
      ...new Set(appliedApps.map((a) => a.job?.customer_id).filter((id): id is string => Boolean(id))),
    ].sort(),
    trackedIds: appliedApps
      .filter((a) => appliedCardMountsTracker(a, a.job))
      .map((a) => a.job_id)
      .sort(),
  };
}

export async function fetchAppliedActivityDetail(
  inputs: AppliedDetailInputs,
): Promise<AppliedActivityDetail> {
  const { posterIds, trackedIds } = inputs;
  const [profilesRes, trackingRes] = await Promise.all([
    posterIds.length ? supabase.rpc("get_safe_profiles", { user_ids: posterIds }) : emptyResult<SafeProfileRow>(),
    trackedIds.length ? fetchTracking(trackedIds) : emptyResult<TrackingRow>(),
  ]);
  if (profilesRes.error) {
    report(profilesRes.error, { severity: "warning", tags: { source: "useActivityData.posterNames" } });
  }
  const posterNames: Record<string, string> = {};
  (profilesRes.data ?? []).forEach((p) => {
    posterNames[p.user_id] = formatName(p.full_name);
  });
  return { posterNames, latestTracking: latestTrackingByJob(trackedIds, trackingRes) };
}

// ---------------------------------------------------------------------------
// Shared query helpers
// ---------------------------------------------------------------------------

interface Result<T> {
  data: T[] | null;
  error: unknown;
}

/** A resolved "we didn't need to ask" result, shaped like a Supabase one. */
function emptyResult<T>(): Promise<Result<T>> {
  return Promise.resolve({ data: null, error: null });
}

type SafeProfileRow = { user_id: string; full_name: string | null; avatar_url?: string | null };

type GroupHelperRow = {
  id: string;
  job_id: string;
  /** Nullable — see GroupHelperLite.helper_id. */
  helper_id: string | null;
  status: string;
  joined_at: string | null;
  helper_confirmed_at: string | null;
  share_cents: number | null;
  helper_on_the_way_at: string | null;
  helper_arrived_at: string | null;
  helper_arrival_verified_at: string | null;
  poster_confirmed_arrival_at: string | null;
  helper_completed_at: string | null;
  response_deadline?: string | null;
};

type TrackingRow = {
  id: string;
  job_id: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  eta_minutes: number | null;
  updated_at: string | null;
  created_at?: string | null;
};

/** Pull every tracking row for the relevant job set in one query; the caller
    keeps just the latest per job_id. Activity feeds have small active-job
    counts, so the extra rows are cheap compared with N round-trips. */
function fetchTracking(jobIds: string[]) {
  return supabase
    .from("job_tracking")
    .select("id, job_id, status, latitude, longitude, eta_minutes, updated_at, created_at")
    .in("job_id", jobIds)
    .order("created_at", { ascending: false });
}

function latestTrackingByJob(
  jobIds: string[],
  res: Result<TrackingRow>,
): Record<string, TrackingData | null> {
  const latestTracking: Record<string, TrackingData | null> = {};
  // Pre-seed every active job with `null` so the consumer can tell
  // "not pre-fetched" (key absent) from "pre-fetched, no row yet"
  // (key present, value null) — that distinction is what lets
  // <JobTracking> skip its initial round-trip.
  for (const id of jobIds) latestTracking[id] = null;
  if (res.error) return latestTracking;
  for (const row of res.data ?? []) {
    // Rows arrive newest-first per `order("created_at", desc)`, so the
    // first row seen per job_id is the latest.
    if (latestTracking[row.job_id] == null) {
      latestTracking[row.job_id] = {
        id: row.id,
        status: row.status,
        latitude: row.latitude,
        longitude: row.longitude,
        eta_minutes: row.eta_minutes,
        // Generated types mark `updated_at` nullable (the column has a
        // server default), but every insert/update on this table writes
        // a fresh ISO string — so the value here is effectively non-null.
        // Fall back to the row's created_at (always set) to satisfy the
        // consumer's `string` shape.
        updated_at: row.updated_at ?? row.created_at ?? new Date().toISOString(),
      };
    }
  }
  return latestTracking;
}

// ---------------------------------------------------------------------------
// Cache warming
// ---------------------------------------------------------------------------

export const CORE_STALE = 60 * 1000;

/**
 * MOUNTING /jobs OR /posts ALWAYS REVALIDATES, EVEN WHEN THE CACHE SAYS FRESH.
 *
 * `staleTime: CORE_STALE` plus React Query's default `refetchOnMount: true`
 * means "refetch on mount only if stale". The cache is persisted to IndexedDB
 * (src/lib/queryPersister.ts), so that combination survives a full page
 * reload — and produced a state with no recovery path at all. Measured on the
 * preview build at 375, helper account, one application added server-side
 * between the two loads:
 *
 *   reload → t=1s/2s/3s skeleton, t=5s and t=8s "No applications yet",
 *            requests to /rest/v1/applications after the reload: 0
 *
 * Not slow, not erroring: the page states, as a fact about the account, that
 * the user has no applications, and nothing is even trying to find out
 * otherwise for the rest of the 60s window. Their real work is invisible and
 * the only escape is waiting it out.
 *
 * WHY `refetchOnMount: "always"` AND NOT `staleTime: 0`.
 *   `staleTime: 0` would fix this repro and throw away everything the cache is
 *   for: every re-render that mounts a new observer, every tab switch, every
 *   window focus becomes a fresh network wave, and the idle warm of the other
 *   tab (`prefetchActivityCores` / the warm effect below) stops being a warm
 *   because nothing it writes is ever considered usable.
 *   `"always"` keeps the exact property that matters — cached rows paint
 *   IMMEDIATELY, with no skeleton — and adds one background revalidation at
 *   the moment the claim is put back on screen. Stale-while-revalidate, which
 *   is what these two routes wanted all along.
 *
 * WHY NOT "shorten the window only when the answer was zero rows".
 *   `staleTime` can be a function of the query in v5, so a zero-row-specific
 *   window is expressible. It was rejected because it fixes only the most
 *   visible half: a cached list of three applications that has since become
 *   four is wrong in exactly the same way, just less obviously, and a rule
 *   keyed on row count would leave it stale. The defect is "we re-showed a
 *   cached claim without checking it", not "empty is suspicious".
 *
 * The cost is one extra core read per mount of these two routes — the user's
 * own work list, on a screen they opened deliberately. The detail queries are
 * deliberately NOT given this: they are keyed on values derived from the core
 * result, so a core that comes back changed re-keys them and they refetch on
 * their own; forcing them too would double the wave for no extra freshness.
 *
 * The empty-state hold from a520a50a8 (skeleton over a zero-row cached result
 * while this refetch ran) was removed 2026-10-01 at the owner's request: it
 * made /jobs flash a skeleton on every visit for anyone with no applications,
 * while /posts and /messages painted from cache. A cached result now paints
 * at once and this revalidation corrects it behind it — see `loading` below.
 */
const ACTIVITY_REFETCH_ON_MOUNT = "always" as const;

/**
 * ONE debounced invalidation of the whole activity cache per QueryClient, shared by every mounted useActivityData.
 * /profile (YourActivity) and /home (useHomeSummary) mount the hook TWICE (posted + applied), and each instance's
 * channels hear the same realtime event. With a debounce per instance, one event invalidated ["activity"] twice ~0 ms
 * apart; the second invalidation cancelled the first refetch and sent get_my_activity_cores again (the posted part had
 * already taken the first read), so every event cost two cores reads (privacy-journey 41792903580: x7 over ~4 cold
 * loads). Now the instances' events land in one 800 ms window and one invalidation.
 */
const ACTIVITY_INVALIDATE_DEBOUNCE_MS = 800;
const activityInvalidateTimers = new WeakMap<QueryClient, { timer: ReturnType<typeof setTimeout> | null; holders: number }>();

export function scheduleActivityInvalidate(queryClient: QueryClient): void {
  const slot = activityInvalidateTimers.get(queryClient) ?? { timer: null, holders: 0 };
  activityInvalidateTimers.set(queryClient, slot);
  if (slot.timer) clearTimeout(slot.timer);
  slot.timer = setTimeout(() => {
    slot.timer = null;
    queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
  }, ACTIVITY_INVALIDATE_DEBOUNCE_MS);
}

/** An unmounting instance drops a pending invalidation only when no other instance is still mounted. */
export function holdActivityInvalidate(queryClient: QueryClient): void {
  const slot = activityInvalidateTimers.get(queryClient) ?? { timer: null, holders: 0 };
  slot.holders += 1;
  activityInvalidateTimers.set(queryClient, slot);
}

export function cancelActivityInvalidate(queryClient: QueryClient): void {
  const slot = activityInvalidateTimers.get(queryClient);
  if (!slot) return;
  slot.holders = Math.max(0, slot.holders - 1);
  if (slot.holders === 0 && slot.timer) {
    clearTimeout(slot.timer);
    slot.timer = null;
  }
}

/** Warm BOTH tabs' core caches (the Dashboard idle prefetch). Posted warms its LEAN core (JOB-226): Posted paints its
    first cards from it (`leanFirst` below) and reads the whole list, every job ever posted, only when it is opened.
    Browse used to download that whole list in the background on every visit past CORE_STALE. The detail
    queries are deliberately NOT prefetched — they are keyed on the core data,
    so they cannot even be issued until the core has landed, and nothing on a
    first-paint path waits for them. */
export function prefetchActivityCores(queryClient: QueryClient, userId: string) {
  queryClient.prefetchQuery({
    queryKey: queryKeys.activity.postedLean(userId),
    queryFn: () => fetchPostedActivity(userId, { lean: true }),
    staleTime: CORE_STALE,
  });
  queryClient.prefetchQuery({
    queryKey: queryKeys.activity.applied(userId),
    queryFn: () => fetchAppliedActivity(userId),
    staleTime: CORE_STALE,
  });
}

// ---------------------------------------------------------------------------
// The hook
// ---------------------------------------------------------------------------

/**
 * @param tab which Activity tab is on screen. ONLY that tab's data blocks the
 *        first paint; the other tab's core is warmed on idle so switching
 *        still comes out of cache.
 */
export function useActivityData(
  user: SupaUser | null,
  tab: "posted" | "applied" = "posted",
  opts: { lean?: boolean; leanFirst?: boolean; holdWhole?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const userId = user?.id;
  const isPosted = tab === "posted";
  // Q2812: Home reads the LEAN posted core (its own key; fetchPostedActivity's lean read). Activity reads the whole one.
  const lean = !!opts.lean;

  // Q2705 (11-17): Activity's Posted tab paints its first cards from the LEAN posted core (the nav badge's own query:
  // same key, same fetch, so it is one read) while the whole list is still loading. The lean set is every job outside
  // Done and Cancelled (src/test/homeReadsLeanPosted.test.ts), so the Needs you, Waiting and Upcoming groups it draws
  // are already the whole list's; Done and Cancelled join below them when the whole read lands. Only when the caller
  // says the view needs nothing else (`leanFirst`: no deep link, a lean-covered filter, no search; JobListPage).
  // prod-audit 44032555275 (11-17): the first card painted at 10872 ms, waiting on the whole read (831 jobs).
  const leanFirstWanted = !!opts.leanFirst && isPosted && !lean;
  // Read, not watched: the whole query below watches its own key and re-renders this hook when it lands.
  const wholeCached = userId && leanFirstWanted ? queryClient.getQueryData(queryKeys.activity.posted(userId)) !== undefined : false;
  const postedLeanFirst = useQuery({
    queryKey: userId ? queryKeys.activity.postedLean(userId) : ["activity", "postedLeanFirst", "anon"],
    queryFn: () => fetchPostedActivity(userId!, { lean: true }),
    enabled: !!userId && leanFirstWanted && !wholeCached,
    staleTime: CORE_STALE,
  });
  const leanFirstData = postedLeanFirst.data;
  const leanHasCards = (leanFirstData?.postedJobs.length ?? 0) > 0;
  // The whole read WAITS on a lean-first load while the lean read is out, and while it has cards to show and the caller
  // still holds (`holdWhole`: the Posted tab's chunk is not in yet), so the first cards' data and code never share the
  // slow link with the whole list (lab, same build: with both at once the whole read ran 3528 -> 8660 ms and the first
  // card drew at 6.7-7.9 s). A lean read that fails or finds no card releases it at once; so does a cached whole list.
  const wholeHeld = leanFirstWanted && !wholeCached && !postedLeanFirst.isError
    && (leanFirstData === undefined || (leanHasCards && !!opts.holdWhole));

  const postedCore = useQuery({
    queryKey: userId ? (lean ? queryKeys.activity.postedLean(userId) : queryKeys.activity.posted(userId)) : ["activity", "posted", "anon"],
    queryFn: () => fetchPostedActivity(userId!, { lean }),
    enabled: !!userId && isPosted && !wholeHeld,
    staleTime: CORE_STALE,
    refetchOnMount: ACTIVITY_REFETCH_ON_MOUNT,
  });
  const partial = leanFirstWanted && postedCore.data === undefined && !postedCore.isError && leanHasCards;

  const appliedCore = useQuery({
    queryKey: userId ? queryKeys.activity.applied(userId) : ["activity", "applied", "anon"],
    queryFn: () => fetchAppliedActivity(userId!),
    enabled: !!userId && !isPosted,
    staleTime: CORE_STALE,
    refetchOnMount: ACTIVITY_REFETCH_ON_MOUNT,
  });

  const postedJobs = (postedCore.data ?? (partial ? leanFirstData : undefined))?.postedJobs;
  const postedInputs = useMemo(() => postedDetailInputs(postedJobs ?? []), [postedJobs]);
  const postedDetail = useQuery({
    queryKey: userId
      ? queryKeys.activity.postedDetail(userId, postedInputs)
      : ["activity", "postedDetail", "anon"],
    queryFn: () => fetchPostedActivityDetail(userId!, postedInputs),
    enabled: !!userId && isPosted && !!postedJobs,
    staleTime: CORE_STALE,
    // Q2705: the lean first cards' helper names stay on screen while the whole list's detail is read (its key moves
    // when the whole list lands), never blanking under the reader. Same member only.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === userId ? prev : undefined),
  });

  const appliedApps = appliedCore.data?.appliedApps;
  const appliedInputs = useMemo(() => appliedDetailInputs(appliedApps ?? []), [appliedApps]);
  const appliedDetail = useQuery({
    queryKey: userId
      ? queryKeys.activity.appliedDetail(userId, appliedInputs)
      : ["activity", "appliedDetail", "anon"],
    queryFn: () => fetchAppliedActivityDetail(appliedInputs),
    enabled: !!userId && !isPosted && !!appliedApps,
    staleTime: CORE_STALE,
  });

  // Warm the OTHER tab's core once this one is painted. My Posts and My Jobs
  // are separate routes, so without this the switch would pay its own cold
  // wave; with it, it comes out of cache.
  const activeCoreSettled = (isPosted ? postedCore : appliedCore).isFetched;
  useEffect(() => {
    // Not until THIS tab's core has landed. requestIdleCallback fires happily
    // while the page is waiting on the network, and an early warm would put a
    // second tab's worth of requests alongside the ones the first card is
    // waiting for.
    if (!userId || !activeCoreSettled) return;
    const run = () => {
      if (isPosted) {
        queryClient.prefetchQuery({
          queryKey: queryKeys.activity.applied(userId),
          queryFn: () => fetchAppliedActivity(userId),
          staleTime: CORE_STALE,
        });
      } else {
        // Q2812: Home warms its LEAN posted core, never the whole list.
        queryClient.prefetchQuery({
          queryKey: lean ? queryKeys.activity.postedLean(userId) : queryKeys.activity.posted(userId),
          queryFn: () => fetchPostedActivity(userId, { lean }),
          staleTime: CORE_STALE,
        });
      }
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: object) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    // Safari / WKWebView has no requestIdleCallback — a plain timer past the
    // first-paint budget is the equivalent guarantee there.
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(run, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, 1200);
    return () => clearTimeout(t);
  }, [userId, activeCoreSettled, isPosted, lean, queryClient]);

  // Realtime: invalidate the whole activity cache — both tabs' cores AND their
  // details, via the ["activity"] prefix — so React Query refetches in the
  // background. Debounced so a burst of related changes (a job, its tracking
  // row and an application all updating together) collapses into one refetch
  // instead of firing every query in the family per event.
  useEffect(() => {
    if (!userId) return;
    holdActivityInvalidate(queryClient);
    const invalidate = () => scheduleActivityInvalidate(queryClient);
    // A failed channel is a SILENT failure — the app renders fine, it just
    // never hears about anyone else's writes.
    //
    // This was a local `observeStatus` that reported to Sentry and stopped
    // there: useful to us, invisible to the person holding a screen that had
    // quietly stopped updating, and it never reconnected. It is now
    // subscribeWithRecovery, which keeps the Sentry report, adds backoff,
    // publishes the outage to the global banner, and invalidates on the way
    // back so the writes made during the gap are actually read.
    // CORE channel — jobs (as helper) / job_tracking.
    // Every binding here MUST be on a table in the `supabase_realtime`
    // publication: Realtime rejects a channel containing ANY binding on an
    // unpublished table, and the whole channel dies — none of its bindings
    // deliver. That is exactly how the poster's My Posts card went
    // permanently stale (a `reviews` binding used to sit on this channel
    // while `reviews` was unpublished, killing the jobs bindings with it).
    // src/test/realtimePublication.test.ts now cross-checks every binding
    // against the migrations' publication set.
    const coreSub = subscribeWithRecovery(
      (name) => supabase
      .channel(name)
      // jobs: scope to rows that can appear in this user's activity feed via
      // server-side filters, so platform-wide job churn never reaches this
      // client. postgres_changes filters are single-column — hence one per
      // column; the `customer_id` half is on the shared channel below.
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs", filter: `helper_id=eq.${userId}` }, invalidate)
      // job_tracking — scoped to rows involving this user so platform-wide
      // write churn on this high-volume table never fans out to every
      // connected client.
      .on("postgres_changes", { event: "*", schema: "public", table: "job_tracking", filter: `helper_id=eq.${userId}` }, invalidate),
      { name: "activity-realtime", onRecovered: invalidate },
    );
    // jobs (customer_id), notifications INSERT and applications (helper_id)
    // ride the ONE shared per-user channel (src/lib/userRealtimeBus.ts, Q105):
    // the nav badges, mounted on this same page, bind exactly those rows, and
    // a second copy here was a duplicate realtime.subscription row each.
    //
    // Pending direct offers are NOT covered by a `jobs` filter any more: the
    // helper has no RLS SELECT grant on an unaccepted offer (that policy
    // leaked the street address), and Realtime only delivers rows the
    // subscriber can read. The DB trigger that creates the offer also
    // inserts a notification addressed to the offered helper, so the
    // notifications topic carries the same wake-up — and it is a row the
    // helper is genuinely entitled to.
    const sharedUnsubs = (["jobs:customer", "notifications:insert", "applications:helper"] as const).map(
      (topic) => subscribeUserRealtime(userId, topic, invalidate, { onRecovered: invalidate }),
    );
    // reviews rides on its OWN channel: it was added to the publication by
    // migration 20260829061737, but isolating it means that if publication
    // membership ever regresses (or the deploy lags the code), only the
    // review-received invalidation dies — the jobs/applications/tracking
    // bindings above keep delivering.
    const reviewsSub = subscribeWithRecovery(
      (name) => supabase
      .channel(name)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "reviews", filter: `reviewee_id=eq.${userId}` }, invalidate),
      { name: "activity-reviews", onRecovered: invalidate },
    );
    return () => {
      cancelActivityInvalidate(queryClient);
      coreSub.close();
      reviewsSub.close();
      for (const u of sharedUnsubs) u();
    };
  }, [userId, queryClient]);

  // JOB-213 (audit 12-03): a crew member's own stamps live on group_job_helpers (published by
  // 20261217110100_group_job_helpers_realtime.sql). A member hears their own row; a poster hears the rosters of their
  // crews still under way. On its OWN channel, like reviews above: if the publication ever lags the code, only this
  // binding dies, never the jobs / tracking / notifications ones.
  const crewJobKey = (postedJobs ?? [])
    .filter((j) => j.is_group_job && ["open", "accepted", "in_progress", "revision_requested"].includes(j.status ?? ""))
    .map((j) => j.id)
    .sort()
    .slice(0, 20)
    .join(",");
  useEffect(() => {
    if (!userId) return;
    const invalidate = () => scheduleActivityInvalidate(queryClient);
    const sub = subscribeWithRecovery(
      (name) =>
        supabase
          .channel(name)
          .on("postgres_changes", { event: "*", schema: "public", table: "group_job_helpers", filter: `helper_id=eq.${userId}` }, invalidate),
      { name: "activity-crew", onRecovered: invalidate },
    );
    // The poster's own crews: one nonced channel per crew job still under way, each `job_id=eq.<id>` (zz-runtime-probe
    // admits only single-id filters). crewJobKey is already capped; a poster rarely has more than a few live crews.
    const crewSubs = (crewJobKey ? crewJobKey.split(",") : []).map((crewJobId) =>
      subscribeWithRecovery(
        (name) =>
          supabase
            .channel(name)
            .on("postgres_changes", { event: "*", schema: "public", table: "group_job_helpers", filter: `job_id=eq.${crewJobId}` }, invalidate),
        { name: `activity-crew-job-${crewJobId}`, onRecovered: invalidate },
      ),
    );
    return () => {
      sub.close();
      for (const s of crewSubs) s.close();
    };
  }, [userId, queryClient, crewJobKey]);

  const postedRefetch = postedCore.refetch;
  const postedDetailRefetch = postedDetail.refetch;
  const appliedRefetch = appliedCore.refetch;
  const appliedDetailRefetch = appliedDetail.refetch;
  const refresh = useCallback(async () => {
    // Only the visible tab — the other one is warmed on idle and revalidated
    // by realtime; refetching it here would put its waterfall back in front of
    // the pull-to-refresh spinner this tab is showing.
    //
    // AWAITED, deliberately: pull-to-refresh awaits this callback to decide
    // when to drop its spinner. The old fire-and-forget version resolved
    // immediately, so the spinner vanished before the network round-trip —
    // and when a refetch failed (e.g. expired token after an iOS resume) the
    // gesture looked successful while the screen silently kept stale rows.
    // React Query's refetch() never rejects (errors land in query state), so
    // inspect the settled results and surface a failed pull-to-refresh.
    const results = isPosted
      ? await Promise.all([postedRefetch(), postedDetailRefetch()])
      : await Promise.all([appliedRefetch(), appliedDetailRefetch()]);
    const failed = results.find((r) => r.status === "error");
    if (failed) {
      report(failed.error ?? new Error("activity refresh refetch failed"), {
        severity: "warning",
        tags: { source: "useActivityData.refresh", tab: isPosted ? "posted" : "applied" },
      });
      // JOB-212 (audit 12-03): said on screen too, so stale cards never pass for fresh ones.
      toast.error(wordInLang("sys.refreshFailed", "Couldn’t refresh. Showing what we had."));
    }
  }, [isPosted, postedRefetch, postedDetailRefetch, appliedRefetch, appliedDetailRefetch]);

  const posted = postedCore.data ?? (partial && leanFirstData ? leanFirstData : EMPTY_POSTED);
  const postedD = postedDetail.data ?? EMPTY_POSTED_DETAIL;
  const applied = appliedCore.data ?? EMPTY_APPLIED;
  const appliedD = appliedDetail.data ?? EMPTY_APPLIED_DETAIL;

  // Hydrate poster names onto the applied rows once the detail lands. Until
  // then `posterName` is undefined, and every consumer guards on that (the
  // "Posted by" line only renders on an expanded card, and the review dialog
  // falls back to "Poster") — so nothing paints a placeholder that then
  // changes under the reader.
  const appliedAppsList = applied.appliedApps;
  const posterNames = appliedD.posterNames;
  const appliedAppsWithNames = useMemo(() => {
    // Until the detail query lands, leave `posterName` undefined: the card
    // reserves the name row with a same-height placeholder (VN-32). Once it
    // lands, every row gets a string, even when no name came back.
    if (!appliedDetail.data) return appliedAppsList;
    return appliedAppsList.map((a) => {
      if (!a.job) return a;
      // `customer_id` is nullable since 20260901033011 — a poster who deleted
      // their account leaves the job standing with no owner. Null is not a
      // key: `posterNames` is only ever built from the non-null ids collected
      // above, so an ownerless job is named FORMER_MEMBER_LABEL (Q369) rather
      // than indexing the record with null.
      const posterId = a.job.customer_id;
      const name = posterId ? posterNames[posterId] : FORMER_MEMBER_LABEL;
      return { ...a, posterName: name ?? "a neighbor" };
    });
  }, [appliedAppsList, posterNames, appliedDetail.data]);

  // Q1575: an open back-out notice rides on its job, so every bucket, count and
  // card reads the same fact (activityFilters, BackoutBanner).
  const backout = useBackoutNotices(user?.id);
  // Q1551: which jobs have a date/time request waiting on this person (one read).
  const asked = useQuery({
    queryKey: ["activity", "scheduleAsks", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: () => scheduleChangeApi().then((m) => (m ? m.fetchScheduleChangesAskedOf(user!.id) : untilReload())),
  }).data;
  // Q1326: a Helpr booked for two overlapping jobs sees it on both cards (one read).
  const clashes = useQuery({
    queryKey: ["activity", "scheduleClashes", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: () => scheduleClashesApi().then((m) => (m ? m.fetchMyScheduleClashes() : untilReload())),
  }).data;
  const postedJobsList = posted.postedJobs;
  // JWO-03: the server's confirm deadline (a moved time, an outage), asked only while a booked job still waits on one.
  const confirmDue = useConfirmDeadlines(user?.id, postedJobsList.some(waitsOnConfirm) || appliedAppsList.some((a) => waitsOnConfirm(a.job)));
  const tag = useCallback(
    <J extends { id: string; status?: string | null }>(j: J): J => {
      // A closed job shows no "it's open again" banner (20261019020032).
      const open = backout.get(j.id);
      const n = open && backoutNoticeApplies(open.backout_kind, j.status) ? open : undefined;
      const a = asked?.includes(j.id);
      const c = clashes?.get(j.id);
      const due = confirmDue?.get(j.id);
      return n || a || c || due
        ? { ...j, ...(n ? { backout_notice: n } : {}), ...(a ? { schedule_change_asked_of_me: true } : {}), ...(c ? { schedule_clash: c } : {}), ...(due ? { confirm_due_at: due } : {}) }
        : j;
    },
    [backout, asked, clashes, confirmDue],
  );
  const postedWithBackout = useMemo(() => postedJobsList.map(tag), [postedJobsList, tag]);
  const appliedWithBackout = useMemo(
    () => appliedAppsWithNames.map((a) => (a.job ? { ...a, job: tag(a.job) } : a)),
    [appliedAppsWithNames, tag],
  );

  const activeCore = isPosted ? postedCore : appliedCore;

  // THE SKELETON IS FOR A COLD CACHE ONLY — the same rule as the Messages inbox
  // (useMessagesData: `loading = conversationsPending && !allConversations`).
  //
  // This used to also hold the skeleton while a ZERO-ROW cached result was
  // being refetched (a520a50a8), so an empty list could never be shown before
  // the network confirmed it. Combined with `refetchOnMount: "always"` that
  // meant: every visit to a tab whose list is empty showed the skeleton first,
  // every time, while a tab with rows painted from cache at once. Owner,
  // 2026-10-01: "messages and post load immediately but jobs has a skeleton
  // then loads ... i prefer it load immediately like the other". Measured on
  // prod the owner's account has 1 posted job and 0 applications — exactly
  // the zero-row branch, on /jobs only.
  //
  // So /jobs and /posts now behave like /messages: a cached answer (empty or
  // not) paints on the first frame and is revalidated behind it
  // (refetchOnMount "always" still fires); only a genuinely cold cache — or a
  // query still waiting on identity — shows the skeleton.
  // src/hooks/useActivityData.firstPaint.test.tsx pins this.
  // Q2705: the lean first cards (`partial`) are a painted list, not a loading one.
  const loading = !activeCore.isError && activeCore.data === undefined && !partial;

  return {
    loading,
    /** Q2705: the Posted list on screen is the lean core (every group but Done and Cancelled); the whole one is loading. */
    partial,
    loadError: activeCore.isError,
    postedJobs: postedWithBackout,
    appliedApps: appliedWithBackout,
    applicantCounts: posted.applicantCounts,
    pendingApplicantCounts: posted.pendingApplicantCounts,
    closedApplicantSummaries: posted.closedApplicantSummaries,
    helperNames: postedD.helperNames,
    helperAvatars: postedD.helperAvatars,
    completedJobMeta: postedD.completedJobMeta,
    declinedJobIds: applied.declinedJobIds,
    helperReviewedJobIds: applied.helperReviewedJobIds,
    latestTracking: isPosted ? postedD.latestTracking : appliedD.latestTracking,
    groupHelpersByJob: postedD.groupHelpersByJob,
    refresh,
  };
}
