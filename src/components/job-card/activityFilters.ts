import { useMemo } from "react";
import { confirmOpensMs, isPastDue, jobDateMs, todayMs } from "@/lib/jobDate";
import { jobStartDateTime } from "@/lib/dateUtils";
import { hasDateWindow, jobLastDay } from "@/lib/jobDateWindow";
import { hasStartTime } from "@/lib/anyTimeThatDay";
import { noShowOpensAt } from "@/lib/noShowOpens";
import { asCrewMember } from "@/lib/crewProgress";
import { useExpiryClock } from "@/lib/useExpiryClock";
import { isDirectOffer, offerClock } from "@/components/job-card/offerClock";
import type { Job, AppliedApp } from "@/components/job-card/activityConstants";
import { cardPaymentProblem } from "@/lib/jobPaymentCardState";
// The rule itself, not src/lib/arrivalGate.ts: that module now registers its own copy (enTracker) on import, so
// importing it runs its chunk (job-lifecycle), which carries the What next sheet and the whole dialog stack onto
// Home's and Profile's first load (critical-path, #5149: /home 294 -> 319 KB gz). arrivalGate re-exports this.
import { arrivalEstablished } from "../../../supabase/functions/_shared/arrivalRule";
import { beforePhotoIsThePrimary } from "@/components/job-card/primaryPhotoAsk";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";
import { isExpiredListing } from "@/lib/expiredListing";
import { seriesHasFutureVisit } from "@/lib/recurringSchedule";
import { guaranteeHelprMove, guaranteePosterMove } from "@/lib/guarantee/cardClaim";
import { refundAnswerDue } from "@/lib/refundRequests/cardRequest";
import { continueDayNextStep, type ContinueDay } from "@/lib/continueDayWords";
import {
  BUCKET_ORDER,
  BUCKET_LABEL,
  BUCKET_SHORT_LABEL,
  type ActivityBucket,
  type WorkingChip,
  WORKING_CHIPS,
  WORKING_CHIP_LABEL,
} from "@/lib/activityBuckets";

/**
 * activityFilters — status-filter definitions and the memoized list/count
 * derivations for the Activity page.
 *
 * The filter keys are no longer job_status enum values, so they no longer
 * borrow `jobStatusLabel` / `jobStatusColorClasses`: the four are derived
 * buckets about WHOSE MOVE IT IS (see ActivityBucket below), and a bucket that
 * spans several statuses has no single enum colour to paint itself with. The
 * legacy enum keys still work as filter VALUES for deep links — they just have
 * no chip of their own any more.
 */

export interface StatusFilter {
  key: string;
  label: string;
  /** The narrow-phone stand-in for `label` — see BUCKET_SHORT_LABEL. */
  shortLabel?: string;
  color: string;
}

// Neutral palette for broad-bucket filters (All, Active).
const ALL_FILTER_COLOR = "bg-[hsl(var(--olivewood)/0.08)] text-[hsl(var(--olivewood))] border-[hsl(var(--olivewood)/0.18)]";

// Granular sub-status filters (Open, Accepted, In Progress, etc.) are
// intentionally omitted — those statuses are surfaced as colored banners
// on each job card, so the filter sheet stays at the high-level bucket level.
/**
 * THE FIVE BUCKETS AND THEIR TWO VOCABULARIES LIVE IN A LEAF MODULE.
 *
 * They moved to `src/lib/activityBuckets.ts` (which imports nothing) so the
 * browser checks can read the same inventory this file renders instead of
 * restating it — the reason `src/lib/searchFieldFloor.ts` exists too. Every
 * name is re-exported here, so nothing that imports them from this module has
 * to change and there is still exactly one definition.
 */
export type { ActivityBucket } from "@/lib/activityBuckets";
export {  BUCKET_LABEL,  } from "@/lib/activityBuckets";

/**
 * ORDER: Needs you · Waiting · Scheduled · Done · Cancelled (owner, 2026-09-19).
 *
 * It runs the job's own story: something is asked of you, then you are waiting
 * on somebody else, then it is agreed and upcoming, then it is over, then it
 * never happened. The two UNRESOLVED buckets sit together, then the settled
 * one, then the two terminal ones.
 *
 * Supersedes Needs you · Scheduled · Waiting · Done · Cancelled (owner,
 * 2026-08-30), which ranked by how much attention each deserved and put
 * Scheduled second because a commitment outranks a wait.
 *
 * WHY THE SWAP IS SAFE NOW, AND WAS NOT BEFORE: the objection to demoting
 * Scheduled was that it also held jobs happening TODAY and jobs already
 * underway — putting a job that starts in an hour below a bucket that by
 * definition needs nothing from you. `bucketFor` no longer files those under
 * Scheduled at all (see `jobIsLive`); Scheduled is now purely "agreed and still
 * ahead of you", which genuinely is the calmer of the two.
 */
const BUCKET_FILTERS: StatusFilter[] = BUCKET_ORDER.map((key) => ({
  key,
  label: BUCKET_LABEL[key],
  shortLabel: BUCKET_SHORT_LABEL[key],
  color: ALL_FILTER_COLOR,
}));

export const POSTED_STATUS_FILTERS: StatusFilter[] = BUCKET_FILTERS;
/** F107: Working's filters are its chips (All · Needs you · Applied · Active · Completed), not Posted's buckets. */
export const APPLIED_STATUS_FILTERS: StatusFilter[] = WORKING_CHIPS.map((key) => ({
  key,
  label: WORKING_CHIP_LABEL[key],
  shortLabel: WORKING_CHIP_LABEL[key],
  color: ALL_FILTER_COLOR,
}));

/**
 * Which bucket a job I POSTED belongs in.
 *
 * `applicantCount` is what separates an open job with people waiting on a
 * reply (my move) from one nobody has answered yet (nothing to do). Without it
 * every open job would read as "waiting", which is the opposite of true for the
 * ones with a queue.
 */
/**
 * Is there a submission sitting on the poster's approval RIGHT NOW?
 *
 * `helper_completed_at` is NOT cleared when the poster sends work back for a
 * revision — it is kept deliberately, as a record of what happened (see the
 * note in JobTracking.tsx, which makes the same allowance in the progress
 * tracker). So the raw stamp answers "has this helpr ever submitted", not "is
 * a submission waiting on me".
 *
 * Reading it as the latter is what made a job stick in "Needs you" forever
 * after a revision round-trip: the poster asks for changes, the helpr goes
 * back to work, the job returns to in_progress — and the stale stamp still
 * out-ranked the `in_progress → scheduled` line below it. Any later write that
 * arrived without the field flipped the card to Scheduled and the next one
 * flipped it back, which is the bucket "jumping" the owner reported.
 *
 * A submission counts only if it is NEWER than the last revision request.
 * Unparseable timestamps compare false and fall through to the old behaviour
 * (treat as outstanding), which is the safe side: it asks for a look rather
 * than hiding work.
 */
/**
 * Is this job's day gone with the job still unresolved?
 *
 * "Scheduled" is a promise about the FUTURE. A job dated 27 August, still
 * `in_progress` on the 31st, is not scheduled — it is the single thing on the
 * screen most needing someone to act, and filing it under Scheduled is the app
 * telling the reader it is fine. Twelve prod jobs were sitting exactly there
 * (owner, 2026-08-31: "These jobs were posted for Aug 27 still marked under
 * scheduled?").
 *
 * Deliberately NOT its own sixth bucket. The five are "whose move is it", and
 * an overdue job's answer is the same as every other Needs You row: yours.
 * A sixth chip would also split a poster's attention across two tabs on the one
 * day they can least afford it, and would not fit the chip row at 320px.
 *
 * DAY granularity, not minute: a job dated today is never overdue, however late
 * in the day it is read. `jobs.date_needed` is a bare `date` and the day is the
 * only promise the poster made; flipping a card to "Needs you" at 9:05am
 * because a 9:00 start had not been stamped yet would cry wolf on every job.
 * `isPastDue` resolves both midnights in the PLATFORM's zone (America/Chicago),
 * which is what stops a reader in another timezone seeing a different verdict —
 * see the note in `@/lib/jobDate`.
 *
 * Terminal states are checked BEFORE this in both bucketers: a job that
 * completed or was cancelled has nothing left to chase, whatever its date.
 */
/** A cancelled job filed under the poster's Done list (owner 2026-10-25;
 *  jobs.poster_marked_done_at, display only). F104 (owner 11-09, "one job status everywhere"): never an expired
 *  listing, whatever the flag says; it is Expired (owner 10-31). Guard: src/test/expiredNeverDone.test.ts. */
function jobMarkedDone(j: { status?: string | null; poster_marked_done_at?: string | null; helper_id?: string | null; cancellation_reason?: string | null; cancelled_by?: string | null }): boolean {
  return j.status === "cancelled" && !!j.poster_marked_done_at && !isExpiredListing(j);
}

/**
 * NIGHT-JOBSLO6-1: a job with a start time is never overdue sooner than this after its start, so one that starts late in
 * the evening is not "Late" at midnight. Only a start after 9 PM is touched; a job's day passing is otherwise the rule
 * (a multi-day job is overdue the next day by design; `stalled` is its scheduled end + 2 h).
 */
export const LATE_AFTER_START_HOURS = 3;

export function jobIsOverdue(j: { status?: string | null; date_needed?: string | null; start_time?: string | null; date_window_end?: string | null }): boolean {
  if (j.status === "completed" || j.status === "cancelled") return false;
  // JPO-09: an "any day this week" job is past its day once its LAST day has gone. On its second day the card said
  // "Day passed, nobody hired" over Cancel alone, so the people who had applied could not be reached, let alone hired.
  if (hasDateWindow(j)) return jobIsOverdue({ ...j, date_needed: jobLastDay(j), date_window_end: null });
  if (!isPastDue(j.date_needed)) return false;
  // NIGHT-JOBSLO6-1: an 11 PM job was "Late" at midnight while the Helpr was on time. With a start time, the day
  // passing is not enough: LATE_AFTER_START_HOURS from the start must have passed too. No start time (or Flexible):
  // jobStartDateTime gives the day's midnight, so the day passing decides, as before.
  const start = jobStartDateTime(j.date_needed, j.start_time);
  if (!start) return true;
  return Date.now() >= start.getTime() + LATE_AFTER_START_HOURS * 3_600_000;
}


/**
 * Is this job's day HERE — today, or already underway?
 *
 * The owner's 2026-09-19 reorder moved Scheduled below Waiting, and the one
 * real objection was that Scheduled held today's work as well as next week's.
 * A job starting in an hour is not a calm commitment, it is the thing most
 * likely to need you — so it belongs in Needs You, and Scheduled keeps its
 * plain meaning of "agreed, and still ahead of you".
 *
 * Day-grained and resolved in the PLATFORM's zone, exactly like `jobIsOverdue`
 * above — `todayMs()` is America/Chicago midnight. The two rules are adjacent
 * on purpose: together they say a job's day is either ahead of you (Scheduled),
 * here (Needs You), or behind you (Needs You). There is no fourth answer, and
 * nothing falls between them.
 */
function jobIsLive(j: { status?: string | null; date_needed?: string | null }): boolean {
  if (j.status === "completed" || j.status === "cancelled") return false;
  // THE DAY, not the status. An earlier draft also treated any `in_progress`
  // job as live whatever its date, which re-broke the bucket-jumping bug the
  // owner reported on 2026-08-28 ("My post jumps a lot between needs you and
  // scheduled"): a job sitting `in_progress` with a revision back in the
  // helper's hands would have been dragged into Needs You even though nothing
  // was on the poster's desk. `jobIsOverdue` above already catches a job whose
  // day has gone, so status adds nothing here that the calendar does not say.
  const ms = jobDateMs(j.date_needed);
  return ms !== null && ms === todayMs();
}

/**
 * WHERE AN AGREED JOB SITS, FOR ONE SIDE (owner, 2026-10-08, Q1574): accepted ->
 * Scheduled; the 24-hour confirm window opens and THIS side has not confirmed ->
 * Needs You; this side confirmed -> Scheduled; the job starts (its start time, or
 * the Helpr heads out) -> Needs You. Accepting never counts as confirming.
 */
export function agreedJobStage(
  j: {
    status?: string | null;
    date_needed?: string | null;
    start_time?: string | null;
    helper_on_the_way_at?: string | null;
    poster_confirmed_at?: string | null;
    helper_dayof_confirmed_at?: string | null;
    is_group_job?: boolean | null;
  },
  side: "poster" | "helper",
  now: Date = new Date(),
): "started" | "confirm_owed" | "scheduled" {
  if (j.status === "in_progress" || j.helper_on_the_way_at) return "started";
  if (!j.date_needed) return "scheduled";
  const confirmed = side === "poster" ? j.poster_confirmed_at : j.helper_dayof_confirmed_at;
  const start = jobStartDateTime(j.date_needed, j.start_time ?? null);
  // JWO-13 (docs/JOB-STAGES.md): "any time that day" has no start to pass, so its confirm is owed all day until it is
  // given (On my way is refused without it). It read "started" from midnight: a step with no button on either side.
  // A crew owes no day-of confirm (A3-51).
  const dayOnly = !hasStartTime(j) && !confirmed && j.is_group_job !== true;
  if (!dayOnly && (start ? now.getTime() >= start.getTime() : jobIsLive(j))) return "started";
  if (!confirmed && now.getTime() >= confirmOpensMs(j.date_needed)) return "confirm_owed";
  return "scheduled";
}

/**
 * The poster asked for changes and the helper has not resubmitted.
 *
 * The exact inverse of the tail of {@link submissionAwaitingPoster}, kept
 * separate because it answers a different question: not "is a submission
 * waiting on me" but "is the ball demonstrably in the other court". Today's
 * live rule must not override that — a job can be happening today and still be
 * entirely somebody else's move.
 */
export function workIsBackWithHelper(j: {
  helper_completed_at?: string | null;
  revision_requested_at?: string | null;
  /** create-payment resolve_revision's stamp ("Mark it done" on the fix); set_revision_deadline clears it on a new ask. */
  revision_completed_at?: string | null;
}): boolean {
  if (!j.revision_requested_at) return false;
  const sentBack = Date.parse(j.revision_requested_at);
  if (Number.isNaN(sentBack)) return false;
  // Q2668: the fix marked done (resolve_revision stamps revision_completed_at, never helper_completed_at) is with the poster.
  if (j.revision_completed_at && Date.parse(j.revision_completed_at) >= sentBack) return false;
  const submitted = j.helper_completed_at ? Date.parse(j.helper_completed_at) : NaN;
  // No resubmission, or one that predates the send-back, means it is still out.
  return Number.isNaN(submitted) || submitted <= sentBack;
}

/** Same comparison as the feed: expired once `expires_at <= now`. */
export function listingHasExpired(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return !Number.isNaN(t) && t <= now.getTime();
}

export function submissionAwaitingPoster(j: {
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
  revision_requested_at?: string | null;
}): boolean {
  if (!j.helper_completed_at || j.poster_completed_at) return false;
  if (!j.revision_requested_at) return true;
  const submitted = Date.parse(j.helper_completed_at);
  const sentBack = Date.parse(j.revision_requested_at);
  if (Number.isNaN(submitted) || Number.isNaN(sentBack)) return true;
  return submitted > sentBack;
}

/**
 * The Helpr's "I've arrived" that missed the geofence, within the last 12 hours: it stands in for an arrival on the
 * in-progress step (posterStepContract's ladder enables Confirm arrival on it). One rule for the ladder and the bucket.
 */
export function arrivalNearMissWithin12h(job: { helper_arrival_near_miss_at?: string | null }, now: number = Date.now()): boolean {
  const at = job.helper_arrival_near_miss_at;
  return !!at && now - new Date(at).getTime() < 12 * 3_600_000;
}

/**
 * IS A POSTER MOVE DUE on a single-Helpr job that is in progress (lead 10-31, on b49's finding)? A Helpr who is
 * working is the Helpr's move, not the poster's: the card says "Eli is working" under a Waiting eyebrow, so Home's
 * Jobs count, the Explore badge and Next up must not call it a to-do. The poster's moves while the work runs are
 * the card's own "you" lines (derivePosterWait): confirm an arrival the Helpr claimed ("confirm_arrival"), and a
 * start time that passed with nobody checked in ("started_no_checkin", Report no-show). Approving submitted work
 * and a job past its day are filed before this is asked (submissionAwaitingPoster, jobIsOverdue). A crew's arrivals
 * are confirmed per member on the roster, never on the job row: a crew underway is Waiting unless a member waits on
 * the poster's tap (JOB-502, fix queue 12-03 Q3-27: Confirm they arrived, or Confirm their work), which the server
 * works out from group_job_helpers (get_my_activity_cores' crew_poster_move_due, attached by useActivityData).
 * Guards: src/test/helprWorkingIsWaiting.test.ts, src/test/fixQueue1203/q3-27.test.tsx.
 */
function posterMoveDueWhileInProgress(
  j: {
    is_group_job?: boolean | null;
    crew_poster_move_due?: boolean | null;
    helper_completed_at?: string | null;
    helper_on_the_way_at?: string | null;
    helper_arrived_at?: string | null;
    helper_arrival_verified_at?: string | null;
    helper_arrival_near_miss_at?: string | null;
    poster_confirmed_arrival_at?: string | null;
    poster_confirmed_working_at?: string | null;
    date_needed?: string | null;
    start_time?: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (j.is_group_job) return !!j.crew_poster_move_due;
  if (j.helper_completed_at) return false;
  // Confirm arrival: the Helpr says they are there (or their tap just missed the geofence) and the poster has not confirmed.
  // JOB-269: not one their phone already proved (helper_arrival_verified_at): nothing waits on the poster then.
  if (!j.poster_confirmed_arrival_at && !j.helper_arrival_verified_at && (j.helper_arrived_at || arrivalNearMissWithin12h(j, now.getTime()))) return true;
  // On the way, at the job, or working: the Helpr's move.
  if (j.helper_on_the_way_at || j.helper_arrived_at || j.poster_confirmed_arrival_at || j.poster_confirmed_working_at) return false;
  // Started by the clock with no check-in: the poster's Report no-show, once it opens. F284 (owner 11-11): a timed
  // job opens 30 minutes after its start (noShowOpensAt, the server's GUARD 2); a job with no start time keeps its rule.
  const opens = j.start_time ? noShowOpensAt(j.date_needed ?? null, j.start_time) : jobStartDateTime(j.date_needed ?? null, null);
  return !(opens && opens.getTime() > now.getTime());
}

/**
 * JOB-206 (audit 12-03): a new date or time asked of ME (useActivityData's `schedule_change_asked_of_me`) is my move. It
 * lapses at the job's original start, so it must not sit under Scheduled.
 */
export const scheduleAskedOfMe = (j: unknown): boolean => !!(j as { schedule_change_asked_of_me?: boolean } | null)?.schedule_change_asked_of_me;

/**
 * JOB-205 (audit 12-03): a job under way with an active continue day (proposed or set) is filed by that day's next
 * step, the same rule Home's to-do list and the nav badges use (needsYouTodos: continueDayNextStep(...).who === 'you').
 * useActivityData attaches the day as `active_continue_day`. Null = no day attached: the bucket's own rules decide.
 */
export function continueDayBucket(
  j: { status?: string | null; active_continue_day?: ContinueDay | null },
  side: "poster" | "helpr",
  now: Date = new Date(),
): ActivityBucket | null {
  if (j.status !== "in_progress" || !j.active_continue_day) return null;
  const step = continueDayNextStep(j.active_continue_day, { side, now });
  if (!step) return null;
  return step.who === "you" ? "needs_you" : step.who === "them" ? "waiting" : "scheduled";
}

export function postedActivityBucket(
  j: {
    status: string;
    is_group_job?: boolean | null;
    /** JOB-502: a crew member waits on the poster's Confirm arrived / Confirm work (useActivityData attaches it). */
    crew_poster_move_due?: boolean | null;
    helper_on_the_way_at?: string | null;
    helper_arrived_at?: string | null;
    helper_arrival_verified_at?: string | null;
    helper_arrival_near_miss_at?: string | null;
    poster_confirmed_arrival_at?: string | null;
    poster_confirmed_working_at?: string | null;
    start_time?: string | null;
    helper_id?: string | null;
    helper_confirmed_at?: string | null;
    helper_dayof_confirmed_at?: string | null;
    helper_completed_at?: string | null;
    poster_completed_at?: string | null;
    revision_requested_at?: string | null;
    direct_offer_status?: string | null;
    date_needed?: string | null;
    expires_at?: string | null;
    payment_status?: string | null;
    parent_job_id?: string | null;
    recurrence_days?: readonly number[] | null;
    recurrence_weeks?: number | null;
    series_ended_on?: string | null;
  },
  /** Applications still AWAITING a decision — not every application ever filed. */
  pendingApplicantCount = 0,
  now: Date = new Date(),
): ActivityBucket {
  // SOMEONE BACKED OUT and the poster has not tapped Got It (Q1575): Needs You,
  // whatever else is true. Attached by useActivityData from backout_notices.
  if ((j as { backout_notice?: unknown }).backout_notice) return "needs_you";
  // MONEY FIRST (Q360 review). A chargeback leaves jobs.status 'completed' (or
  // wherever it was) and a declined card leaves it 'open', so every rule below
  // would file the alarm card under Done or Waiting, where nobody looks. The
  // same predicate the card's status line and notice use.
  if (cardPaymentProblem(j)) return "needs_you";
  // A cancelled job the poster's support filed under Done (owner 2026-10-25,
  // jobs.poster_marked_done_at): it sits in Done; status and money unchanged.
  if (j.status === "cancelled") return jobMarkedDone(j) ? "done" : "cancelled";
  // JOB-523 (audit 12-03): a running series parent is visit 1. Its later visits are still ahead, so it stays under
  // Scheduled (where its strip, visit dates and End series live) until the series ends or its last date passes.
  // JOB-457 (fix queue 12-03 Q3-27): the Helpr says the Guarantee fix is done and my answer-by is still ahead.
  if (j.status === "completed" && guaranteePosterMove(j, now.getTime())) return "needs_you";
  if (j.status === "completed") return seriesHasFutureVisit(j, now) ? "scheduled" : "done";
  // JOB-206: a new time asked of me waits on my answer, whatever the day's own step is.
  if (scheduleAskedOfMe(j)) return "needs_you";
  // JOB-468: my refund request is with the Helpr until they answer or answer_by passes. Work already marked done is
  // still mine to approve, so that stays under Needs You.
  if (!submissionAwaitingPoster(j) && refundAnswerDue(j, now.getTime())) return "waiting";
  // JOB-205: a job under way on a continue day follows that day's next step (Home's rule).
  const onDay = continueDayBucket(j as { status?: string | null; active_continue_day?: ContinueDay | null }, "poster", now);
  if (onDay) return onDay;
  // An open dispute, or a fix sent back to me, is a decision sitting with me; a fix the Helpr is still making is theirs
  // (W-FIXNEEDS: the card said "Hallie is making the fix" under Needs you, and the badge counted it).
  if (j.status === "revision_requested") return workIsBackWithHelper(j) ? "waiting" : "needs_you";
  if (j.status === "disputed") return "needs_you";
  if (submissionAwaitingPoster(j)) return "needs_you";
  // The day came and went and the job never resolved. Whatever the status
  // underneath — nobody applied, nobody confirmed, nobody finished — the next
  // move is the poster's: chase the helpr, close it out, or re-post it. See
  // jobIsOverdue for why this is not a bucket of its own.
  if (jobIsOverdue(j)) return "needs_you";
  // Today, or already underway. Scheduled is a promise about a day still
  // AHEAD of you; once that day arrives the job is the most live thing on the
  // screen and the reorder (owner, 2026-09-19) puts Scheduled below Waiting,
  // so leaving it here would rank a job starting in an hour under one that
  // needs nothing at all. An UNCONFIRMED booking stays Waiting even today —
  // the move is still the helpr's, and the day arriving does not change whose.
  if (
    jobIsLive(j) &&
    // An agreed job (accepted / in progress) is judged by agreedJobStage below
    // (Q1574); this rule is for an OPEN job whose day has come.
    j.status !== "accepted" &&
    j.status !== "in_progress" &&
    !workIsBackWithHelper(j)
  ) {
    return "needs_you";
  }
  // IN PROGRESS (lead 10-31): Needs You only while a poster move is due; a Helpr at work is Waiting, as the card says.
  if (j.status === "in_progress") {
    if (workIsBackWithHelper(j)) return "scheduled";
    return posterMoveDueWhileInProgress(j, now) ? "needs_you" : "waiting";
  }
  if (j.status === "accepted" && j.helper_confirmed_at) {
    if (agreedJobStage(j, "poster", now) !== "scheduled") return "needs_you";
    // FILED WHERE THE LINE SAYS (owner, 2026-10-23, card critique item 10): the confirm window is open, the poster
    // is in and the Helpr is not, so the card says "Waiting on Hallie to confirm by ..." and sits under Waiting.
    return j.date_needed && now.getTime() >= confirmOpensMs(j.date_needed) && !j.helper_dayof_confirmed_at ? "waiting" : "scheduled";
  }
  if (j.status === "accepted") {
    // Booked and confirmed is scheduled; booked and unconfirmed is me waiting
    // on the helpr to say yes.
    return j.helper_confirmed_at ? "scheduled" : "waiting";
  }
  if (j.status === "open") {
    if (pendingApplicantCount > 0) return "needs_you";
    // The listing has closed: from `expires_at <= now()` the job is gone from
    // every helper's feed (useDashboardData, get_open_jobs_for_map), so there
    // is nothing left to wait for. Minute-grained on purpose, unlike the
    // day-grained overdue rule above — this is the instant the server hides
    // it, not a promise about a day. It used to sit here until CT midnight
    // (or the hourly auto-expire-jobs cancel). Owner, 2026-09-12: leave
    // Waiting immediately.
    if (listingHasExpired(j.expires_at, now)) return "needs_you";
    return "waiting";
  }
  return "waiting";
}

/**
 * F260a (audit 11-10, You tab): the Posted tile counts every LIVE post, "waiting for applicants or booked". An open job
 * with applicants to answer is still live, but its bucket is Needs you (the applicants), so it fell out of the count
 * ("Posted · 1 live" for a poster with two funded open jobs, one with an applicant). Live = Waiting or Booked, or a job
 * whose ONLY Needs-you reason is its pending applicants (with none it would be Waiting: funded, listed, not overdue).
 */
export function postedJobIsLive(
  j: Parameters<typeof postedActivityBucket>[0] & { payment_status?: string | null },
  pendingApplicantCount = 0,
  now: Date = new Date(),
): boolean {
  // FTU-1704: a never-paid job is not a post (jobIsUnfundedDraft); My Posts hides it, so the tile must not count it.
  if (jobIsUnfundedDraft(j)) return false;
  const bucket = postedActivityBucket(j, pendingApplicantCount, now);
  if (bucket === "waiting" || bucket === "scheduled") return true;
  return pendingApplicantCount > 0 && j.status === "open" && postedActivityBucket(j, 0, now) === "waiting";
}

/**
 * F107: which Working chip a job I applied to sits under (activityBuckets.WORKING_CHIPS), or null (not picked: All
 * only). From the bucket, so a chip never disagrees with the card's own "whose move" line: Needs you as is; Done is
 * Completed; Waiting / Booked split on whether I am hired (an application or an offer still open is Applied; booked
 * work, or work waiting on the poster's confirm, is Active).
 */
export function workingChip(app: AppliedApp): WorkingChip | null {
  const bucket = appliedActivityBucket(app);
  if (bucket === "needs_you") return "needs_you";
  if (bucket === "done") return "completed";
  if (bucket === "cancelled") return null;
  return app.status === "accepted" ? "active" : "applied";
}

/**
 * Which cards a member may hide from Jobs (JOB-211): finished and cancelled ones, and applications not picked. JOB-201:
 * never a dispute or anything else in Needs you, whose badge would keep counting a card that is gone.
 */
export const postedCardCanHide = (j: Parameters<typeof postedActivityBucket>[0], pendingApplicantCount: number): boolean =>
  ["done", "cancelled"].includes(postedActivityBucket(j, pendingApplicantCount));
export const workingCardCanHide = (app: AppliedApp): boolean => ["done", "cancelled"].includes(appliedActivityBucket(app));

/** Which bucket a job I APPLIED to belongs in. */
export function appliedActivityBucket(card: AppliedApp): ActivityBucket {
  // W-NEEDS: a crew member's bucket is read off their own part, as their card's line is (asCrewMember).
  const app = asCrewMember(card);
  const jobStatus = app.job?.status;
  // The poster backed out and the Helpr has not tapped Got It (Q1575).
  if ((app.job as { backout_notice?: unknown } | null)?.backout_notice) return "needs_you";
  // NO JOB ROW = THE JOB IS GONE, NOT "still waiting on a decision".
  // `get_jobs_for_my_applications` returns a job to a helper only when
  // customer_id = me, helper_id = me, status = 'open', or they are on the
  // group roster. A job CANCELLED BEFORE ANYONE WAS HIRED matches none of
  // those, so the row simply never arrives and `app.job` is null — which used
  // to fall all the way through to the "Applied, awaiting their decision"
  // default at the bottom of this function and park the application in Waiting
  // forever.
  //
  // The card already knew better: with no job it renders "Job no longer
  // available — this job has closed, so its details aren't available any
  // more." So the list and the card were saying different things about the
  // same row, and the count on the Waiting tab was the one that was wrong.
  // Measured in prod: 15 such applications across 10 helpers, against 3
  // genuinely pending.
  //
  // Since Q274 (20260923205811) a job's cancel DOES close its pending
  // applications as 'rejected', but stamps closed_reason='job_cancelled' so no
  // reader tells the applicant a poster turned them down. A job that merely
  // closed to someone else is still read here, from the missing job row.
  if (!app.job) return "cancelled";
  // MONEY FIRST (Q360 review), for everyone still on the job: a passed-over
  // applicant is not told about someone else's payment. Same predicate as the
  // status line (deriveHelperWait) and AppliedJobCard's notice.
  if (app.status !== "rejected" && cardPaymentProblem(app.job)) return "needs_you";
  if (app.status === "rejected" || jobStatus === "cancelled") return "cancelled";
  // JOB-457 (fix queue 12-03 Q3-27): a Helpr Guarantee request waits on my answer, or on the fix I said I'd make.
  if (jobStatus === "completed" && guaranteeHelprMove(app.job)) return "needs_you";
  if (jobStatus === "completed") return "done";
  // JOB-206: a new time asked of me waits on my answer, whatever the day's own step is.
  if (scheduleAskedOfMe(app.job)) return "needs_you";
  // JOB-468: a refund request waits on my answer (after answer_by our team decides).
  if (refundAnswerDue(app.job)) return "needs_you";
  // JOB-205: a job under way on a continue day follows that day's next step (Home's rule).
  const onDay = continueDayBucket(app.job as { status?: string | null; active_continue_day?: ContinueDay | null }, "helpr");
  if (onDay) return onDay;
  // An offer whose answer window has closed is over: the card says "This offer
  // has expired", and the server files the application as rejected on its
  // next sweep, so it goes where that will put it, now (owner, 2026-10-03: "If
  // the offer expired then it should no longer be in needs you").
  if (offerHasExpired(app)) return "cancelled";
  // An offer held for me, or a revision the poster asked for — my move, and the
  // offer is the one that expires if I do nothing.
  if (needsHelperResponse(app)) return "needs_you";
  // W-FIXNEEDS (walk 12-29): "You sent the fix. Waiting on E2E to check it" sat in Needs you and its badge.
  if (jobStatus === "revision_requested") return workIsBackWithHelper(app.job) ? "needs_you" : "waiting";
  // An open dispute carries a required action for the helper (Respond to
  // Dispute) — their move, not a quiet scheduled state.
  // On a crew only the member the report is about has something to answer; for the rest it waits (crew_report_about_me,
  // useActivityData; unknown = as before).
  if (jobStatus === "disputed") return (app.job as { crew_report_about_me?: boolean }).crew_report_about_me === false ? "waiting" : "needs_you";
  if (jobStatus === "in_progress") {
    // Work submitted, sitting on the poster's approval — waiting on the
    // other party by definition, not "scheduled". Stays WAITING even when the
    // day has passed: the helpr has done everything asked of them, and moving
    // it to "Needs you" would ask them for a second thing they cannot give.
    if (app.job?.helper_completed_at && !app.job?.poster_completed_at) return "waiting";
    // Underway, day gone, nothing submitted — the helpr's move. Mirrors the
    // poster side so the same job never reads "Scheduled" to one party and
    // overdue to the other.
    if (jobIsOverdue({ ...app.job, status: jobStatus })) return "needs_you";
    // ARRIVED, WAITING ON THE POSTER'S CONFIRM (item 10): Start working is locked on the arrival rule and the card
    // says "Waiting on <name> to confirm you arrived", so it is filed under Waiting, not Needs you. An owed before
    // photo is still this Helpr's move.
    if (app.job?.helper_arrived_at && !arrivalEstablished(app.job) && !beforePhotoIsThePrimary(app.job)) return "waiting";
    // TODAY IS LIVE — the helper's half of the owner's 2026-09-19 reorder.
    // Scheduled now sits BELOW Waiting, so a job happening today cannot be
    // filed in the calmer of the two on either side of the marketplace. The
    // submitted-and-awaiting-approval case above returns first and stays
    // Waiting, so this only catches work that is genuinely still the helpr's.
    // Underway: the job has started (Q1574).
    return "needs_you";
  }
  // W-NEEDS: a crew spot offered to me is held for me until response_deadline, as a single offer is.
  if (app.status === "accepted" && app.job.is_group_job === true && (app.job as { crew_member_stamps?: boolean }).crew_member_stamps && !app.job.helper_confirmed_at) return "needs_you";
  if (app.status === "accepted") {
    // A booking whose day has passed and which never even started.
    if (jobIsOverdue({ ...app.job, status: jobStatus })) return "needs_you";
    // The day is here and they accepted it — today is theirs to turn up for.
    // A3-51 (audit 11-01): a crew owes no day-of confirm, so its confirm window is not the member's move.
    const stage = agreedJobStage({ ...app.job, status: jobStatus }, "helper");
    return stage === "scheduled" || (stage === "confirm_owed" && app.job?.is_group_job === true) ? "scheduled" : "needs_you";
  }
  // Applied, awaiting their decision.
  return "waiting";
}

/**
 * Section bucket — used by the grouped "All" view to fold every status
 * into Active / Completed / Cancelled. Each list/card on the screen
 * goes through one of these three buckets exactly once.
 */
export type Bucket = "active" | "completed" | "cancelled";

/** Classify a posted job into Active / Completed / Cancelled. */
export function bucketPostedJob(job: { status: string; poster_marked_done_at?: string | null }): Bucket {
  switch (job.status) {
    case "completed": return "completed";
    case "cancelled": return jobMarkedDone(job) ? "completed" : "cancelled";
    case "disputed":  return "cancelled";
    default:          return "active"; // open / accepted / in_progress / revision_requested / direct_offer holders
  }
}

/**
 * Is this card waiting on the helper right now?
 *
 * Two states qualify, and they are the two where the job is being HELD for
 * this helper and lapses if they do nothing:
 *   - a pending direct offer from a poster, and
 *   - an accepted application the helper has not yet confirmed.
 *
 * `helper_confirmed_at` is the discriminator for the second: an application
 * can read `accepted` while the helper still has to say yes.
 */
type HeldOfferApp = {
  id: string;
  helper_id?: string | null;
  status: string;
  updated_at?: string | null;
  job?: {
    status?: string;
    direct_offer_status?: string | null;
    helper_confirmed_at?: string | null;
    helper_id?: string | null;
    offered_to_helper_id?: string | null;
    is_group_job?: boolean | null;
    response_deadline?: string | null;
    direct_offer_expires_at?: string | null;
  } | null;
};

/**
 * The job is held for this helper's answer, whether or not time is left. The
 * server's own definition of a live offer (respond_to_direct_offer,
 * accept_job_offer): a confirmed booking is never an offer, whatever stale
 * direct-offer marker the row still carries (a poster can PATCH that marker:
 * UI review of d39666f53, must-fix 1), and a direct offer is open, unassigned
 * and this helper's. Group crews have no job-level answer window.
 */
function isHeldOffer(app: HeldOfferApp): boolean {
  const job = app.job;
  if (!job || job.helper_confirmed_at || job.is_group_job) return false;
  // the direct-offer half can only ever add a true: a marker never hides a Hire's offer
  if (job.direct_offer_status === "pending" && job.status === "open" && !job.helper_id
      && (isDirectOffer(app) || (!!job.offered_to_helper_id && job.offered_to_helper_id === app.helper_id))) return true;
  return app.status === "accepted" && (job.status === "accepted" || job.status === "open");
}

/** A held offer whose answer window has closed (offerClock, the card's own rule). */
export function offerHasExpired(app: HeldOfferApp, now: number = Date.now()): boolean {
  return isHeldOffer(app) && offerClock(app, app.job, now).isExpired;
}

/** When a held offer's answer window closes (null for anything else): the instant its bucket changes. */
function heldOfferDeadline(app: HeldOfferApp): string | null {
  if (!isHeldOffer(app)) return null;
  const { hardDeadline, derivedDeadline } = offerClock(app, app.job);
  return hardDeadline ?? derivedDeadline;
}

function needsHelperResponse(app: HeldOfferApp): boolean {
  return isHeldOffer(app) && !offerClock(app, app.job).isExpired;
}

export function bucketAppliedApp(app: HeldOfferApp): Bucket {
  const jobStatus = app.job?.status;
  // Same rule as appliedActivityBucket above, for the grouped "All" view: a
  // missing job row means the job is gone, so the application belongs under
  // Cancelled rather than defaulting to Active at the bottom of this function.
  if (!app.job) return "cancelled";
  if (jobStatus === "completed") return "completed";
  if (jobStatus === "cancelled") return "cancelled";
  if (app.status === "rejected") return "cancelled";
  // An expired offer, as in appliedActivityBucket.
  if (offerHasExpired(app)) return "cancelled";
  return "active";
}

/**
 * A job whose checkout never landed — so it is NOT a post, and never was.
 *
 * Owner, 2026-09-21: "waiting should not show needs you or finish paying to
 * post it. waiting means they are waiting for peole to apply and the poster to
 * seelct the helpr. a job can never be posted if it was enver paid for." And on
 * where it belongs instead: "It would be in post a job, drafts. The job can
 * never be posted anywhere or move forward until it's paid."
 *
 * The three payment states are one fact to everyone who reads the row — the
 * money never landed — and all four browse feeds already filter them out, so no
 * Helpr can see the job. My Posts was the one surface that showed it anyway,
 * and showed it as a healthy card in Waiting: a job nobody could apply to,
 * filed under "waiting for applicants". Which of the three it carries is
 * bookkeeping about how the checkout ended (`unpaid` = never completed,
 * `abandoned` = walked away, `failed` = card declined), not a difference any
 * reader cares about.
 *
 * EVERY STATUS, not just `open` (owner, 2026-09-27: "Unpaid jobs should not
 * show in post anywhere. Even hidden."). A never-paid job the poster or the
 * sweeper later cancelled used to land in Cancelled; one held for review sat in
 * Waiting. On prod that day: 117 open, 52 cancelled, 1 pending_approval, none
 * with a helper. A job exists for the poster only once it is paid.
 *
 * FILTERED AT THE SOURCE, not per bucket. The list and the tab counts both walk
 * `postedJobs`, so a rule applied to one and not the other is how a tab reads
 * "Waiting 1" over an empty list — the same one-fact-two-columns shape this
 * repo has paid for before.
 */
export function jobIsUnfundedDraft(j: { payment_status?: string | null }): boolean {
  return (NEVER_PAID_STATUSES as readonly (string | null | undefined)[]).includes(j.payment_status);
}

export interface UseActivityFiltersArgs {
  postedJobs: Job[];
  appliedApps: AppliedApp[];
  statusFilter: string;
  searchQuery: string;
  userId: string | undefined;
  /** Applications STILL AWAITING A DECISION, per posted job id — decides
   *  whether an OPEN job is waiting for applicants or waiting on the poster to
   *  read the ones it has. Deliberately not the total: a job whose every
   *  applicant was declined is not asking the poster for anything. */
  pendingApplicantCounts?: Record<string, number>;
}

/** The text search on a posted job. `location` is null once the poster deletes
 *  their account (20260901033011); this runs inside a filter callback, where an
 *  unguarded null throws and empties the WHOLE list, so a job with no address
 *  simply never matches on location. */
function postedJobMatchesSearch(j: Job, q: string): boolean {
  return j.title.toLowerCase().includes(q) || j.description.toLowerCase().includes(q) || (j.location?.toLowerCase().includes(q) ?? false);
}

/** The text search on an application: same null-location guard, same reason.
 *  An application whose job row did not load is never hidden by a search. */
function appliedAppMatchesSearch(a: AppliedApp, q: string): boolean {
  if (!a.job) return true;
  return a.job.title.toLowerCase().includes(q) || a.job.description.toLowerCase().includes(q) || (a.job.location?.toLowerCase().includes(q) ?? false);
}

export function useActivityFilters({
  postedJobs: allPostedJobs,
  appliedApps,
  statusFilter,
  searchQuery,
  userId,
  pendingApplicantCounts,
}: UseActivityFiltersArgs) {
  /* Never-paid rows leave here and nowhere else — see `jobIsUnfundedDraft`.
     They belong to no bucket on this page, in any status. */
  const postedJobs = useMemo(() => allPostedJobs.filter((j) => !jobIsUnfundedDraft(j)), [allPostedJobs]);
  const searchLower = searchQuery.toLowerCase().trim();
  // Re-bucket at the instant an open listing expires: it leaves Waiting then,
  // not on the next unrelated re-render.
  const now = useExpiryClock(postedJobs.map((j) => (j.status === "open" ? j.expires_at : null)));

  const filteredPostedJobs = useMemo(() =>
    postedJobs.filter((j) => {
      // Status filter — "all" disables the status gate; the page renders
      // groups instead. Search still applies in both modes.
      let statusMatch: boolean;
      // The five buckets come first. The legacy keys below them are NOT dead:
      // notification deep links still arrive as `?filter=completed` and the
      // like, and a link that lands on an empty list because its key stopped
      // being understood is worse than a tab set with more keys than chips.
      if (
        statusFilter === "needs_you" ||
        statusFilter === "waiting" ||
        statusFilter === "scheduled" ||
        statusFilter === "done" ||
        statusFilter === "cancelled"
      ) {
        statusMatch =
          postedActivityBucket(j, pendingApplicantCounts?.[j.id] ?? 0, now) === statusFilter;
      }
      else if (statusFilter === "all") statusMatch = true;
      else if (statusFilter === "active") statusMatch = bucketPostedJob(j) === "active";
      else if (statusFilter === "direct_offer") statusMatch = !!j.offered_to_helper_id && j.direct_offer_status === "pending";
      else if (statusFilter === "offered") statusMatch = j.status === "accepted" && !j.helper_confirmed_at;
      else if (statusFilter === "accepted") statusMatch = j.status === "accepted" && !!j.helper_confirmed_at;
      else statusMatch = j.status === statusFilter && !(statusFilter === "open" && j.direct_offer_status === "pending");
      if (!statusMatch) return false;
      // Search filter
      if (searchLower) {
        // Null-safe on `location`; see postedJobMatchesSearch.
        return postedJobMatchesSearch(j, searchLower);
      }
      return true;
    })
      // Overdue floats to the top — the one visual treatment an overdue job
      // gets from this layer.
      //
      // A STABLE partition, not a re-sort (same shape as the applied-side lift
      // below): within each group the incoming order is untouched, so this only
      // ever pulls the jobs whose day has already gone past the ones still to
      // come. Needs You can hold both a fresh application and a job that is
      // four days late, and the late one is not something to scroll for.
      //
      // Then a job under way leads its group (lead 10-31): a Helpr at work now files under Waiting, and it is the
      // most live row there, above listings still waiting for applicants.
      .sort((a, b) => Number(jobIsOverdue(b)) - Number(jobIsOverdue(a)) || Number(b.status === "in_progress") - Number(a.status === "in_progress")),
    [postedJobs, statusFilter, searchLower, pendingApplicantCounts, now]);

  // Re-read exactly when a held offer's answer window closes, so the card
  // leaves Needs You at that instant, not on the next unrelated re-render.
  const offerNow = useExpiryClock(appliedApps.map(heldOfferDeadline));

  const filteredAppliedApps = useMemo(() => {
    const query = searchLower;
    return appliedApps.filter((a) => {
      let statusMatch = false;
      if (
        statusFilter === "needs_you" ||
        statusFilter === "waiting" ||
        statusFilter === "scheduled" ||
        statusFilter === "done" ||
        statusFilter === "cancelled"
      ) {
        statusMatch = appliedActivityBucket(a) === statusFilter;
      }
      // JOB-202 / FTU-0316 (12-03): All holds EVERY row, as Posted's does and as F107 meant ("Not picked shows under
      // All only"): no chip holds a not-picked, expired, withdrawn or poster-cancelled row, so leaving them out of All
      // too made them vanish, cancellation pay line and all. They sit in the collapsed Closed row at the foot.
      // (F260: what Needs you counts, All shows; it still does.)
      else if (statusFilter === "all") statusMatch = true;
      // F107: the Working chips (Applied / Active / Completed), one rule with their counts below.
      else if (statusFilter === "applied" || statusFilter === "active" || statusFilter === "completed") statusMatch = workingChip(a) === statusFilter;
      else if (statusFilter === "direct_offer") statusMatch = !!a.job?.offered_to_helper_id && a.job?.offered_to_helper_id === userId && a.job?.direct_offer_status === "pending";
      else if (statusFilter === "pending") statusMatch = a.status === "pending" && a.job?.status !== "cancelled";
      else if (statusFilter === "offered") statusMatch = a.status === "accepted" && a.job?.status === "accepted" && !a.job?.helper_confirmed_at;
      else if (statusFilter === "accepted") statusMatch = a.status === "accepted" && a.job?.status === "accepted" && !!a.job?.helper_confirmed_at;
      else if (statusFilter === "in_progress") statusMatch = a.status === "accepted" && a.job?.status === "in_progress";
      else if (statusFilter === "disputed") statusMatch = a.status === "accepted" && a.job?.status === "disputed";
      else if (statusFilter === "revision") statusMatch = a.status === "accepted" && a.job?.status === "revision_requested";
      else if (statusFilter === "not_selected") statusMatch = a.status === "rejected" || a.job?.status === "cancelled";
      if (!statusMatch) return false;
      if (query) {
        // Null-safe on `location`; see appliedAppMatchesSearch.
        return appliedAppMatchesSearch(a, query);
      }
      return true;
    })
      // Anything waiting on the HELPER floats to the top of the list.
      //
      // Owner: "Offered to you should always be shown first — I don't want them
      // to miss an offer." A direct offer and an unconfirmed booking are the
      // only two states where a job is being held for this helper and will be
      // given away if they do nothing. Everything else — applications out for
      // review, work already booked, jobs in progress — can wait its turn,
      // because nothing expires while the helper reads it.
      //
      // A STABLE partition, not a re-sort: within each group the existing
      // order is preserved untouched, so this only ever lifts the time-critical
      // cards past the ones that aren't.
      //
      // Overdue is the tie-break, never the lead: an offer expires if it is
      // missed, a late job does not get any later for being read second.
      .sort((a, b) =>
        Number(needsHelperResponse(b)) - Number(needsHelperResponse(a)) ||
        Number(jobIsOverdue({ status: b.job?.status, date_needed: b.job?.date_needed })) -
          Number(jobIsOverdue({ status: a.job?.status, date_needed: a.job?.date_needed })));
    // Dep list intentionally matches the pre-refactor Activity.tsx exactly
    // (userId omitted) to preserve identical memo behavior — userId comes
    // from a stable session and the page only renders past `loading`.
    // `offerNow` re-runs it when an offer's window closes.
  }, [appliedApps, statusFilter, searchLower, offerNow]);

  const appliedCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0, active: 0, applied: 0, pending: 0, direct_offer: 0, offered: 0, accepted: 0, in_progress: 0, revision: 0, completed: 0, disputed: 0, not_selected: 0, needs_you: 0, waiting: 0, scheduled: 0, done: 0, cancelled: 0 };
    appliedApps.forEach((a) => {
      // The four tab counts. Tallied on their own line, never inside the
      // `else if` chain below — an app belongs to exactly one bucket AND to one
      // legacy status, and folding them together would let whichever branch
      // matched first swallow the row from the other tally.
      const box = appliedActivityBucket(a);
      counts[box]++;
      // "all" counts every row (JOB-202), the same rule as filteredAppliedApps.
      counts.all++;
      // F107: the Working chips, counted on their own line (they overlap the single-status counters below, so they
      // must not consume an `else if` branch and steal rows from them). Needs you is the bucket tally above.
      const chip = workingChip(a);
      if (chip === "applied" || chip === "active" || chip === "completed") counts[chip]++;
      if (a.job?.offered_to_helper_id === userId && a.job?.direct_offer_status === "pending") counts.direct_offer++;
      if (a.status === "pending" && a.job?.status !== "cancelled") counts.pending++;
      else if (a.status === "accepted" && a.job?.status === "accepted" && !a.job?.helper_confirmed_at) counts.offered++;
      else if (a.status === "accepted" && a.job?.status === "accepted" && !!a.job?.helper_confirmed_at) counts.accepted++;
      else if (a.status === "accepted" && a.job?.status === "in_progress") counts.in_progress++;
      else if (a.status === "accepted" && a.job?.status === "disputed") counts.disputed++;
      else if (a.status === "accepted" && a.job?.status === "revision_requested") counts.revision++;
      else if (a.status === "rejected" || a.job?.status === "cancelled") counts.not_selected++;
    });
    return counts;
    // `offerNow` re-tallies when an offer's window closes.
  }, [appliedApps, offerNow]);

  const postedCounts = useMemo(() => {
    const counts: Record<string, number> = { all: postedJobs.length, active: 0, open: 0, direct_offer: 0, offered: 0, accepted: 0, in_progress: 0, revision_requested: 0, completed: 0, cancelled: 0, disputed: 0, needs_you: 0, waiting: 0, scheduled: 0, done: 0 };
    postedJobs.forEach((j) => {
      // See the note in appliedCounts — bucket tallies stay out of the chain.
      counts[postedActivityBucket(j, pendingApplicantCounts?.[j.id] ?? 0, now)]++;
      if (bucketPostedJob(j) === "active") counts.active++;
      if (j.offered_to_helper_id && j.direct_offer_status === "pending") counts.direct_offer++;
      if (j.status === "accepted" && !j.helper_confirmed_at) counts.offered++;
      else if (j.status === "accepted" && !!j.helper_confirmed_at) counts.accepted++;
      // `j.status === "cancelled"` is skipped here — the bucket tally above
      // already counted it under the SAME "cancelled" key (the new
      // ActivityBucket literally shares its name with the legacy status
      // string), so falling through to this generic per-status tally too
      // would double-count every cancelled job.
      else if (j.status !== "cancelled") counts[j.status] = (counts[j.status] || 0) + 1;
    });
    return counts;
  }, [postedJobs, pendingApplicantCounts, now]);

  /* SEARCH MATCHES PER BUCKET. The bucket counts above are pre-search, so on a
     search miss they say where the user's jobs are, not where their MATCHES
     are. These are the same buckets counted over search hits only, so the
     search-miss empty state can say "no matches under Waiting — 2 in Done
     match" and offer a jump that lands on real matches (with the query kept)
     instead of the generic "no jobs match your search". Empty with no query. */
  const postedSearchCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!searchLower) return counts;
    postedJobs.forEach((j) => {
      if (!postedJobMatchesSearch(j, searchLower)) return;
      const b = postedActivityBucket(j, pendingApplicantCounts?.[j.id] ?? 0, now);
      counts[b] = (counts[b] ?? 0) + 1;
    });
    return counts;
  }, [postedJobs, searchLower, pendingApplicantCounts, now]);

  const appliedSearchCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!searchLower) return counts;
    appliedApps.forEach((a) => {
      if (!appliedAppMatchesSearch(a, searchLower)) return;
      // F107: per Working chip, so the search-miss jump lands on a chip that exists.
      const b = workingChip(a);
      if (b) counts[b] = (counts[b] ?? 0) + 1;
    });
    return counts;
  }, [appliedApps, searchLower]);

  return { filteredPostedJobs, filteredAppliedApps, appliedCounts, postedCounts, postedSearchCounts, appliedSearchCounts };
}
