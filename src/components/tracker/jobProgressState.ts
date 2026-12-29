/**
 * ONE job tracker (owner, 2026-10-21: "we need 1 tracker"). Chat, the job page and both job cards drew three
 * different trackers for the same job (4 bars twice, an 8-icon stepper on the card). Every job-progress render
 * now goes through `jobProgress` (this file) and `<JobProgress>` (src/components/tracker/JobProgress.tsx):
 * EIGHT steps (owner, 2026-10-22): Posted · Offered · Hired · Confirmed · On the way · Arrived · Working · Done,
 * the current one flagged `waitingOnYou` when the next move is the viewer's (accept the offer, confirm the day,
 * set out, confirm arrival, mark it done, check the work), and ONE exact "next step" line from the same rules
 * the card's primary follows (the day-before confirm window and its deadline, on the way, arrived, marked done).
 * Guard: src/test/oneJobTracker.test.ts.
 */
import { continueDayNextStep, jobOnContinueDay, type ContinueDay } from "@/lib/continueDayWords";
import { nextStepWords } from "@/lib/nextStepWords";
import { confirmDeadlineMs, confirmOpensMs, jobDayStart, posterConfirmClosesMs } from "@/lib/jobDate";
import { EXPIRED_WORD, jobStartDateTime } from "@/lib/dateUtils";
import { hasStartTime } from "@/lib/anyTimeThatDay";
import { jobIsUnfundedDraft, workIsBackWithHelper } from "@/components/job-card/activityFilters";
import { JOB_STATUS_LABELS } from "@/lib/statusLabels";
import { formatPriceExact } from "@/lib/format";
import { autoCompleteAt, confirmWindowPassedLine, helperStatusLine, sanitizeCancellationReason, posterStatusLine, type HelperWait, type PosterWait } from "@/components/job-card/jobStatusLine";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { cardBar, type CardFace, type Stage, type StepTone } from "@/components/tracker/jobStepFromWait";
import { posterFaceAction } from "@/pages/posts/postedJobCard/posterFaceAction";
import { helperFaceNextStep } from "@/pages/jobs/appliedJobCard/helperFaceAction";
import { HELPR_NOT_STARTED, workHasBegun } from "@/components/tracker/workHasBegun";
import { isExpiredListing } from "@/lib/expiredListing";

export type { Stage, StepTone } from "@/components/tracker/jobStepFromWait";

// The step names live in jobProgressSteps.ts, so the tracker component (on Home's first draw) does not import this
// file's derivation (B51).
export { JOB_PROGRESS_DRAWN, JOB_PROGRESS_STEPS } from "@/components/tracker/jobProgressSteps";
import { JOB_PROGRESS_STEPS } from "@/components/tracker/jobProgressSteps";
import { nextLineCode, type NextBy, type NextLineId } from "@/components/tracker/nextLineCode";
import "@/lib/i18n/enJobLines";
import { getLang, t } from "@/lib/i18n/language";

export type ProgressJob = {
  status: string | null;
  helper_id: string | null;
  payment_status?: string | null;
  date_needed?: string | null;
  start_time?: string | null;
  /** FTU-1728: when the Helpr was hired; a late hire gets an hour to confirm (confirmDeadlineMs). */
  accepted_at?: string | null;
  /** The server's own confirm deadline (useConfirmDeadlines), when the screen has read it. */
  confirm_due_at?: string | null;
  helper_confirmed_at?: string | null;
  helper_dayof_confirmed_at?: string | null;
  poster_confirmed_at?: string | null;
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  poster_confirmed_working_at?: string | null;
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
  /** When the job was done (the server's stamp); the finished line's time (JA-11). */
  completed_at?: string | null;
  has_active_dispute?: boolean | null;
  /** When the parties' own window to settle a dispute ends and Louisiana Helpr support decides (JA-30). */
  dispute_deadline?: string | null;
  /** 'escalated' once our team has it. */
  dispute_status?: string | null;
  /** isExpiredListing reads these: an auto-expired listing is never shown as cancelled (JA-23). */
  cancellation_reason?: string | null;
  cancelled_by?: string | null;
  /** Who posted it and when it was cancelled: the cancelled line says who and when (JA-26). */
  customer_id?: string | null;
  cancelled_at?: string | null;
  /** What a poster's late cancel kept for the Helpr's time (poster_cancel_job), in dollars: the poster's line says it (Q2701). */
  cancellation_fee?: number | null;
  /** A crew job: its helper_id is null (the members are on group_job_helpers), so "hired" is read from the status. */
  is_group_job?: boolean | null;
  /** Area 11 H3: the server's no-show marker (report_helper_no_show, 20261111213317). A solo job cancelled after it,
   *  with no confirmed Helpr since, is refunded in full (void-cancelled-payments F272), so the poster's line says so. */
  no_show_reported_at?: string | null;
  /** A series visit (the repost sweep skips it): the past-deadline confirm line claims "reposted" only when this is read as null. */
  parent_job_id?: string | null;
  /** What the Helpr's card line reads past arrival (photo asks): the open card's tracker passes them too. */
  id?: string | null;
  require_photo_proof?: boolean | null;
  proof_before_urls?: string[] | null;
  proof_after_urls?: string[] | null;
  /** A fix asked for (Q2668): when it was asked, the server's fix deadline (set_revision_deadline), when the Helpr
   *  marked the fix done (resolve_revision) and until when the poster then has to check it. */
  revision_requested_at?: string | null;
  revision_deadline?: string | null;
  revision_completed_at?: string | null;
  revision_acceptance_deadline?: string | null;
};

export type JobProgressState = {
  /** Index into JOB_PROGRESS_STEPS of the CURRENT step (0..7; the ones before it are done), 8 when every step
   *  is done; null = off the path (cancelled, under review, not picked). */
  stage: Stage | null;
  /** The current step waits on the viewer (yellow); false = on the other person or the clock (olive). */
  waitingOnYou: boolean;
  /** "progress" (green / yellow / olive), "problem" (no-show, overdue, dispute: warning colour + alert icon),
   *  "cancelled" (all grey). From the card's own state id (src/components/tracker/jobStepFromWait.ts). */
  tone: StepTone;
  /** The current step's word when it is not the step's own name ("No-show?", "Dispute", "Cancelled"). */
  label?: string;
  /** The bold word for the state ("Hired", "Cancelled", ...). */
  word: string;
  /** What happens next, in the viewer's words; "" when nothing is pending. */
  next: string;
  /** Plain text under `next` when the line needs explaining (Q2600: the dispute's "We're looking into it"). */
  body?: string;
  /** True only while the job's payment is held (payment_status 'escrow'). */
  held: boolean;
  /** The poster's job was never paid for (jobIsUnfundedDraft): nobody sees it, and its one step is paying (G6). */
  unpaid?: boolean;
  /**
   * When each step happened, by index into JOB_PROGRESS_STEPS, for the full tracker's tap/hover time on a done
   * step (the old rail's tooltips, kept: owner 2026-10-23). The old rail's stamps exactly: Hired = the Helpr's
   * accept, Confirmed = the poster's confirm, On the way, Arrived (claim, else geofence, else the poster's
   * confirm), Done (the Helpr's, else the poster's). Posted, Offered and Working have no single stamp: no time.
   */
  stamps?: readonly (string | null)[];
  /**
   * HAS THE CURRENT STEP BEGUN (owner, 2026-10-31: "it should be white right now while we wait"; yellow "until he
   * is actually on the way" while it happens). Set only on On the way, Arrived and Working while the job is on its
   * path: false = the step has not started yet (both confirmed, not set out; arrived, not started working), drawn
   * WHITE like a later step but still marked (the hand / hourglass and the bold word); true = the step is happening
   * (helper_on_the_way_at, an arrival on the row, work underway), drawn the app's bright yellow. Undefined (every
   * other step) keeps the amber "you are here". Read from the job row and the card's own line, never the base rules.
   * Guard: src/test/trackerStepWhiteUntilBegun.test.tsx.
   */
  begun?: boolean;
  /**
   * WHAT THE LINE SAYS, AS A CODE (F260q): jobNextStep keys off this, never the English words, so the line can be
   * worded in any language. Paired with the exact `next` it was made for: a later override of `next` (the crew's
   * line, a continue day, a late line) leaves a code that no longer matches, read as none (nextLineCode).
   */
  nextCode?: { id: NextLineId; line: string };
  /**
   * THE LINE'S DEADLINE, HANDED BACK SEPARATELY (F260q): "Confirm you'll be at the job" and "by Wed 9:00 AM", for
   * jobNextStep's "· by" part, so it never splits English words. Paired with the exact `next` (nextLineBy).
   */
  nextBy?: NextBy;
};

/** A state whose line carries its code. */
const withCode = (p: JobProgressState, id: NextLineId): JobProgressState => ({ ...p, nextCode: { id, line: p.next } });

/** The card's wait ids whose line is one of NextLineId. */
const CARD_LINE_CODE: Partial<Record<string, NextLineId>> = { working: "working", offer: "offered_you", confirm_booking: "offered_you" };

const at = (stage: Stage | null, waitingOnYou: boolean, word: string, next: string, held: boolean): JobProgressState => ({ stage, waitingOnYou, tone: "progress", word, next, held });

/** A line with a deadline: `next` is "<text> <by>", and the two parts ride beside it (nextBy). */
function atBy(stage: Stage | null, waitingOnYou: boolean, word: string, text: string, by: string, held: boolean): JobProgressState {
  const p = at(stage, waitingOnYou, word, `${text} ${by}`, held);
  return { ...p, nextBy: { line: p.next, text, by } };
}

/** Statuses the card's rule knows (every job_status, derived from the exhaustive label record): anything else keeps the line's own answer. */
const CARD_STATUSES = new Set<string>(Object.keys(JOB_STATUS_LABELS));

const LIVE = new Set(["accepted", "in_progress", "revision_requested"]);


/** "Wed 9:00 AM" in Louisiana time. */
function when(ms: number): string {
  return new Date(ms).toLocaleString(locale(), { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
}

/**
 * "Mon, Nov 9 at 12:28 PM": the house date style (continueDayLabel) for a stamp that may be days or weeks old. The
 * finished line reads long after the fact, where a bare weekday ("Finished Mon 12:28 PM") no longer says which Monday
 * (audit 11-10 W2 F275); every other line on the page already carries the date.
 */
function whenDated(ms: number): string {
  const d = new Date(ms);
  const day = d.toLocaleString(locale(), { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric" });
  const clock = d.toLocaleString(locale(), { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  return t("jl.at", { day, clock });
}

/** F260q: the tracker's times read in the member's language (es-US for Spanish). */
function locale(): string {
  return getLang() === "es" ? "es-US" : "en-US";
}

/** JOB-504: an instant (a crew member's answer-by) in the slot's own words: "Thu 3:30 PM" in Louisiana time. */
export function instantLabel(ms: number): string {
  return when(ms);
}

/** The job's slot in Louisiana time: "Thu 9:00 AM", or the weekday alone when it has no start time. */
export function slotLabel(dateNeeded: string | null | undefined, startTime: string | null | undefined): string {
  if (!dateNeeded) return "";
  const start = startTime ? jobStartDateTime(dateNeeded, startTime) : null;
  if (start) return when(start.getTime());
  return jobDayStart(dateNeeded).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short" });
}

type ProgressOpts = {
    /** Who is looking: the poster, the Helpr on the job, or (chat) a Helpr in a thread. */
    viewer: "poster" | "helpr";
    /** The other person's first name; a neutral word is used when unknown. */
    otherFirst?: string | null;
    /** Chat only: the Helpr in this thread, so a job filled by someone else says so. */
    threadHelprId?: string | null;
    /** The thread Helpr's application status, when they have applied (chat, an open job). */
    application?: string | null;
    /** Poster, an open job: how many applicants wait on their pick, when the surface knows (the job page). 0 = nobody
     *  has applied yet, so the line says it is waiting for applicants, not "Pick your Helpr" (audit 2026-10-28 A2-C30). */
    pendingApplicants?: number;
    /** The viewer is on this crew job's roster (the job page's own read): their spot confirmed or not (JA-33). */
    crewMember?: { confirmed: boolean };
    /** The date or time was moved by an accepted change (useJobRescheduled): both sides confirm the NEW slot. */
    rescheduled?: boolean;
    /** Poster, a refunded job: the cents the payment_refunds ledger says came back (useJobRefundedCents, Q2701).
     *  Unknown (null/undefined) keeps the words without a number. */
    refundedCents?: number | null;
    /** F105: what the card kept on that refunded job (usePosterJobRefund, the Receipts numbers). */
    refundKeptCents?: number | null;
    now?: Date;
    /** The open card's own progress (JobTracking: work underway, the tracking row), so its tracker reads the same
     *  Helpr line and button as the collapsed card (helperCardLine / helperFaceNextStep). */
    workUnderway?: boolean;
    tracking?: { status?: string | null } | null;
    /** A job CARD passes its own status line and face button (computed once, the same objects it draws), so
     *  its bar is read from exactly what it shows. Elsewhere (chat, job page, Home) they are derived here with
     *  the same functions. */
    card?: CardFace;
    /**
     * The job's active continue day (job_continue_days, owner 2026-11-01): while a job under way continues on another
     * day, the line is the job page's own continueDayNextStep, and a SET day stands in for day 1's date, on Home,
     * the chat's job card and every card that passes it.
     */
    continueDay?: ContinueDay | null;
};

/**
 * THE tracker state for a job. The words (`word`, `next`) come from the rules below; the bar's current step, whose
 * move it is and its tone come from the CARD'S OWN state id (posterStatusLine / helperStatusLine, mapped by
 * src/components/tracker/jobStepFromWait.ts), so the bar and the card's sentence and button can never disagree.
 */
/** When each of the eight steps happened (see JobProgressState.stamps). */
function stepStamps(j: ProgressJob): readonly (string | null)[] {
  return [
    null,
    null,
    j.helper_confirmed_at ?? null,
    j.poster_confirmed_at ?? null,
    j.helper_on_the_way_at ?? null,
    j.helper_arrived_at ?? j.helper_arrival_verified_at ?? j.poster_confirmed_arrival_at ?? null,
    null,
    j.helper_completed_at ?? j.poster_completed_at ?? null,
  ];
}

export function jobProgress(job: ProgressJob, o: ProgressOpts): JobProgressState {
  if (o.continueDay && job.status === "in_progress") {
    // The caller's clock (o.now), so "the new day passed" is judged at the same moment as the rest of the line.
    const step = continueDayNextStep(o.continueDay, { side: o.viewer, otherFirst: o.otherFirst, now: o.now });
    // Q2791: a caller that read the tracking row (the chat's job card, the job page) passes it, so the new day's rail
    // drops day 1's On the way / Arrived until that day's own check-ins; a caller that never reads it leaves it out.
    const newDay = o.tracking === undefined ? undefined : o.tracking?.status ?? null;
    const base = jobProgress(jobOnContinueDay(job, o.continueDay, newDay), { ...o, continueDay: null });
    // Area 11 M8 (11-18): "Eli confirmed Thu, Nov 19" headlined every later stage too (the day passed with no
    // check-in, marked done with no new photo, a late start). That line is the plan, so it only stands while the new
    // day is still ahead and nothing on it needs anyone; after that the new day's own stage line (base) says it.
    const dayStart = jobStartDateTime(o.continueDay.new_date, o.continueDay.new_start_time || null);
    const planOnly = step?.who === "info" && !base.waitingOnYou && !job.helper_completed_at
      && !(dayStart && (o.now ?? new Date()).getTime() >= dayStart.getTime());
    if (step && (step.who !== "info" || planOnly)) return { ...base, next: nextStepWords(step), waitingOnYou: step.who === "you" };
    if (step) return base;
  }
  const base = { ...lineRules(job, o), stamps: stepStamps(job) };
  // Chat-only thread states the card never shows: another Helpr was hired, or this one was not picked.
  if (base.word === "Filled" || base.word === "Not picked") return base;
  // A dispute flag the status column does not carry: the warning step, never a progress colour.
  // An expired listing is greyed like a cancel but named for what it is (JA-23).
  if (isExpiredListing(job)) return { ...base, stage: 0, waitingOnYou: false, tone: "cancelled", label: base.word };
  // JA-33 (audit 11-01): a crew member's own spot, never "<Name> offered you this job" once they confirmed it.
  if (o.viewer === "helpr" && o.crewMember && job.is_group_job === true && job.status === "accepted" && !job.helper_confirmed_at) {
    return o.crewMember.confirmed
      ? { ...base, stage: 2, waitingOnYou: false, tone: "progress", word: "Hired", next: t("jl.crewIn") }
      : { ...base, stage: 1, waitingOnYou: true, tone: "progress", word: "Offered", next: t("jl.crewConfirm") };
  }
  // JA-32: the crew's own line (the card's single-Helpr rule would read "accept the offer").
  // JWO-09: once the surface has read the roster (crewProgress.ts), the card's own line and bar say where the crew is.
  if (o.viewer === "poster" && crewBookedOnRow(job) && base.word === "Hired" && !("crew_progress" in job)) return base;
  if (base.word === "Under review") return { ...base, stage: 7, waitingOnYou: false, tone: "problem", label: "Dispute" };
  const now = o.now ?? new Date();
  const card = o.card ?? cardFaceFor(job, o, now);
  const bar = card ? cardBar(o.viewer, card, job, now.getTime()) : null;
  if (!card || !bar) return base.word === "Cancelled" ? { ...base, stage: 0, waitingOnYou: false, tone: "cancelled", label: "Cancelled" } : withBegun(base, job, null, o.workUnderway);
  if (bar.stage === null) return { ...base, stage: null, waitingOnYou: false };
  // The tracker's own sentence is kept only where it describes the step the card is on; otherwise the line under
  // the bar is the card's own sentence, so the job page's bar and line can never disagree either.
  const sameStep = bar.tone === "progress" && base.stage === bar.stage && base.waitingOnYou === bar.waitingOnYou;
  // JA-2 (audit 11-01): with nobody applied, the page's own "No applicants yet" block says so; the tracker line is
  // "Waiting for Helprs to apply", never the card's "No applicants yet" a second time right above it.
  const noApplicantsYet = o.viewer === "poster" && o.pendingApplicants === 0 && base.stage === 0 && bar.stage === 0 && bar.tone === "progress";
  const posterLate = o.viewer === "poster" && bar.tone === "progress" && bar.stage === 4 && base.stage === 4 && !!minutesLate(job, now.getTime());
  const offPath = bar.tone === "cancelled" || (bar.label === "Dispute" && base.word === "Under review");
  // Q2681 (audit 1102e row 18): both confirmed, before the start, the Helpr read only the card's status "You're
  // scheduled" while the poster read what happens next. The Helpr reads the tracker's own step, "Tap I'm on my way
  // when you leave" (the face offers the button only from 3 hours before, owner 2026-10-23: "when you leave", not now).
  const helprBothIn = o.viewer === "helpr" && !job.is_group_job && card.line.id === "confirmed" && base.stage === 4;
  // F284 (audit 11-10): past the start (and its grace) with no I'm on my way, the Helpr reads how late they are, as the
  // poster's late line does, never a calm "It's time" while the other side is already offered Report no-show.
  const helprLateBy = o.viewer === "helpr" && !job.is_group_job && bar.tone === "progress" && bar.stage === 4 && !job.helper_on_the_way_at ? minutesLate(job, now.getTime()) : null;
  const fromCard = CARD_LINE_CODE[card.line.id];
  return withBegun(withCardCode({
    ...base,
    stage: bar.stage,
    waitingOnYou: bar.waitingOnYou,
    tone: bar.tone,
    ...(bar.label ? { label: bar.label } : {}),
    word: sameStep || offPath ? base.word : bar.label ?? ((JOB_PROGRESS_STEPS as readonly string[])[bar.stage] ?? "Done"),
    // JOBS3-48: arrived and not started, the Helpr's bar is on Working, but the line is the card's ("Tap Start working when you begin"), never the finish.
    // JA-12 / JA-13: the poster's late line wins over the card's calm one while the bar is on On the way.
    // Owner 11-01 (job 7b1da54b): after photos in, not marked done: the base's line says so, unless the card owes the
    // poster a step first (confirm the arrival) or the Helpr is waiting on one.
    next: helprLateBy ? t("jl.helprLate", { late: helprLateBy, name: o.otherFirst || t("jl.them") }) : helprBothIn ? base.next : ((nextLineCode(base) === "after_photos" && bar.stage === 6 && bar.waitingOnYou === (o.viewer !== "poster")) || posterLate || noApplicantsYet || ((sameStep || offPath) && !HELPR_NOT_STARTED.has(card.line.id)) ? base.next : card.line.detail),
  }, card.line.detail, fromCard, card.line.detailBy), job, card.line.id, o.workUnderway);
}

/** The card's line keeps its code when the line shown IS the card's (a base line keeps its own code, matched by its words). */
function withCardCode(p: JobProgressState, cardLine: string, id: NextLineId | undefined, by?: NextBy): JobProgressState {
  const coded = id && p.next === cardLine ? { ...p, nextCode: { id, line: cardLine } } : p;
  return by && by.line === p.next ? { ...coded, nextBy: by } : coded;
}

/**
 * JobProgressState.begun for the FINAL stage (owner 2026-10-31: white while waiting, yellow while it happens).
 * On the way begins when the Helpr taps On my way; Arrived when an arrival is on the row (their tap, the geofence,
 * or the poster's confirm); Working once the job is in progress past arrival, except while the Helpr's own card
 * still says Start working / take the before photo (JOBS3-48: the bar sits on Working before work starts), or while
 * the surface's tracking row says work has not started (`workUnderway` false: the job page and the open card pass
 * helperProgress, where the Helpr's own tracking row wins over the poster's arrival confirm).
 */
function withBegun(p: JobProgressState, job: ProgressJob, lineId: string | null, workUnderway?: boolean): JobProgressState {
  if (p.tone !== "progress" || p.stage === null || p.stage < 4 || p.stage > 6) return p;
  const begun =
    p.stage === 4 ? !!job.helper_on_the_way_at || lineId === "crew_on_the_way"
    : p.stage === 5 ? !!(job.helper_arrived_at || job.helper_arrival_verified_at || job.poster_confirmed_arrival_at)
    : workHasBegun(job, { workUnderway, lineId });
  return { ...p, begun };
}

/**
 * Someone is hired on this job. A one-Helpr job says so in helper_id; a crew job never does (helper_id stays null,
 * the roster is group_job_helpers), and leaves `open` only once its crew is hired, so its status says it (audit
 * 2026-10-28 A2-B8: a booked crew read "Posted · They haven't replied yet"). Guard: src/test/crewTrackerCountsTheRoster.test.ts.
 */
function someoneHired(job: ProgressJob): boolean {
  return !!job.helper_id || (job.is_group_job === true && !!job.status && job.status !== "open");
}

/** A crew job whose roster is hired (status 'accepted') and whose job row has no single Helpr's accept (JA-32). */
function crewBookedOnRow(job: ProgressJob): boolean {
  return job.is_group_job === true && job.status === "accepted" && !job.helper_id && !job.helper_confirmed_at;
}

/** Grace after the start before a Helpr not yet there reads as late (JA-12). */
const LATE_GRACE_MIN = 10;

/** "75 min" / "1 h 20 min" past the job's start when that is more than the grace, else null (no start time: null). */
function minutesLate(job: ProgressJob, nowMs: number): string | null {
  // Q2588: no start time is "any time that day" (anyTimeThatDay.ts): never late on its day.
  if (!hasStartTime(job)) return null;
  const start = jobStartDateTime(job.date_needed ?? null, job.start_time ?? null);
  if (!start || job.helper_arrived_at) return null;
  const mins = Math.floor((nowMs - start.getTime()) / 60_000);
  if (mins <= LATE_GRACE_MIN) return null;
  return mins < 60 ? t("jl.min", { n: mins }) : mins % 60 ? t("jl.hoursMin", { h: Math.floor(mins / 60), n: mins % 60 }) : t("jl.hours", { h: Math.floor(mins / 60) });
}

/** The card's line and face for a surface that is not a card, from the same functions the cards call. */
function cardFaceFor(job: ProgressJob, o: ProgressOpts, now: Date): CardFace | null {
  const row = job as unknown as Job;
  // Only the statuses the card's rule knows (anything else would hit its assertNever): the rest keep the line.
  if (!CARD_STATUSES.has(job.status ?? "")) return null;
  if (o.viewer === "poster") {
    // JA-1 (audit 11-01): the job page knows how many applicants wait (pendingApplicants); chat knows only its thread's
    // one application. Reading only the thread's made the page say "No applicants yet" above "Review 2 applicants".
    const pending = o.pendingApplicants ?? (o.application === "pending" ? 1 : 0);
    const line = posterStatusLine(row, pending, now, undefined, false, o.otherFirst ?? null, o.workUnderway === undefined ? undefined : { workUnderway: o.workUnderway });
    const noop = () => {};
    const face = posterFaceAction(line.id as PosterWait, row, {
      pendingApplicants: pending, helperName: o.otherFirst ?? "", confirmingArrival: false, completing: false,
      openApplicants: noop, confirmArrival: noop, approve: noop, review: noop, tip: noop, postAgain: noop, message: noop, manage: noop,
      confirm: noop, noShow: noop, cancel: noop, viewDispute: noop,
    });
    return { line, face };
  }
  const line = helperStatusLine({
    // A synthetic application: the card reads only these (a real direct-offer card id is "direct-<job id>").
    id: "progress",
    job: row,
    helper_id: o.threadHelprId ?? job.helper_id,
    status: o.application ?? (someoneHired(job) ? "accepted" : "pending"),
    closed_reason: null,
    posterName: o.otherFirst ?? null,
  } as unknown as AppliedApp, false, o.workUnderway === undefined ? undefined : { workUnderway: o.workUnderway });
  const step = helperFaceNextStep({ ...row, id: row.id ?? "progress" }, (o.tracking ?? null) as Parameters<typeof helperFaceNextStep>[1], line.id as HelperWait);
  return { line, face: step ? { tone: "primary", step: step.key } : null };
}

/**
 * A FIX ASKED FOR (Q2668, audit 1102e row 1): the step line, the What to fix box (RevisionAsk) and the Helpr's page
 * button agree, with ONE deadline from the server. While the fix is owed (no revision_completed_at, workIsBackWithHelper)
 * it is the Helpr's move until revision_deadline (set_revision_deadline: the ask + 72 h); once they mark it done
 * (create-payment resolve_revision) it is the poster's, until revision_acceptance_deadline. Never "You marked it done.
 * <Poster> has until ..." (the review window off helper_completed_at) while the poster is waiting on the fix.
 * Guard: src/test/fixAskedForStepAgrees.test.tsx.
 */
function revisionLine(job: ProgressJob, poster: boolean, other: string, held: boolean): JobProgressState {
  if (workIsBackWithHelper(job)) {
    const dueMs = Date.parse(job.revision_deadline ?? "");
    const due = Number.isNaN(dueMs) ? null : dueMs;
    const text = poster ? t("jl.fixWait", { name: other }) : t("jl.fixIt");
    return due === null ? at(6, !poster, "Working", text, held) : atBy(6, !poster, "Working", text, t("jl.by", { when: when(due) }), held);
  }
  const checkMs = Date.parse(job.revision_acceptance_deadline ?? "");
  if (poster) return at(7, true, "Done", t("jl.fixSent", { name: other }), held);
  return at(7, false, "Done", Number.isNaN(checkMs) ? t("jl.youSentWait", { name: other }) : t("jl.youSentUntil", { name: other, when: whenDated(checkMs) }), held);
}

/**
 * JA-26 (audit 11-01): a cancelled job says who cancelled, when, why, and (to the poster) that the money came back:
 * "You cancelled Sat 9:00 AM · Plans changed · Refund sent to your card". Who is read from cancelled_by against the
 * job's two parties; anyone else (an admin, the system) is not named. The reason is the card's own sanitized one.
 */
function cancelledLine(job: ProgressJob, poster: boolean, other: string, refundedCents?: number | null, refundKeptCents?: number | null): string {
  const by = job.cancelled_by ?? null;
  const posterDid = !!by && by === job.customer_id;
  const helprDid = !!by && !!job.helper_id && by === job.helper_id;
  const atMs = Date.parse(job.cancelled_at ?? "");
  const stamp = Number.isNaN(atMs) ? null : when(atMs);
  const youDid = (posterDid && poster) || (helprDid && !poster);
  const who = posterDid || helprDid
    ? (youDid ? (stamp ? t("jl.cx.youAt", { when: stamp }) : t("jl.cx.you")) : (stamp ? t("jl.cx.otherAt", { name: other, when: stamp }) : t("jl.cx.other", { name: other })))
    : t("jl.cx.job");
  // Area 11 H3 (11-18): a no-show then a cancel read like a plain cancel. void-cancelled-payments (F272) refunds every
  // cent when the job carries no_show_reported_at, is not a crew and has no confirmed Helpr; only then "Full refund".
  const noShowFull = poster && !!job.no_show_reported_at && job.is_group_job !== true && !job.helper_confirmed_at;
  if (noShowFull) {
    const name = (other ?? "").trim();
    const head = name && name !== t("jl.yourHelpr") ? t("jl.cx.noShow", { name }) : t("jl.cx.noShowAnon");
    return job.payment_status === "refunded" ? [head, t("jl.cx.fullRefundSent")].join(" · ") : head;
  }
  const reason = sanitizeCancellationReason(job.cancellation_reason);
  // Q2701 (audit 1102e row 3): a late cancel kept part of the payment for the Helpr's time (the cancel sheet's amount),
  // so the line never reads like a full refund. Guard: src/test/lateCancelByPosterSaysTheMoney.test.tsx.
  const fee = Number(job.cancellation_fee ?? 0);
  const kept = poster && posterDid && fee > 0 ? t("jl.cx.kept", { amount: formatPriceExact(fee), name: other }) : null;
  const refunded = poster && job.payment_status === "refunded";
  // Q2701 (owner 11-03): the dollars that came back, from the refund ledger, when the surface read them.
  const back = typeof refundedCents === "number" && refundedCents > 0 ? t("jl.cx.back", { amount: formatPriceExact(refundedCents / 100) }) : null;
  // F105 (owner UI audit 2026-11-09): never "Your payment was refunded" (it read as whole on a part refund); the card
  // kept part only for the card processing cost when nobody was owed for their time (the Receipts numbers).
  const refund = refunded ? (back ?? (kept ? t("jl.cx.rest") : t("jl.cx.refundSent"))) : null;
  const cardCost = refunded && back && !kept && !(fee > 0) && (refundKeptCents ?? 0) > 0 ? t("jl.cx.cardCost") : null;
  return [who, reason, kept, refund, cardCost].filter(Boolean).join(" · ");
}

/** The Helpr's setting-out line once they are confirmed: "Tap I'm on my way when you leave", "It's time…", or the
 *  any-time-today line for a job with no start time (Q2588, anyTimeThatDay.ts). */
function helprSetOutLine(job: ProgressJob, status: string, now: number): string {
  const startAt = jobStartDateTime(job.date_needed, job.start_time ?? null);
  // AUD31-76: once the start has passed (or auto_start_due_jobs has moved the job to in_progress), the line is the
  // card's "today" line, not "when you leave".
  const started = status === "in_progress" || (!!startAt && now >= startAt.getTime());
  return !hasStartTime(job) ? (started ? t("jl.todayAnyTime") : t("jl.tapLeave")) : started ? t("jl.itsTime") : t("jl.tapLeave");
}

function lineRules(job: ProgressJob, o: ProgressOpts): JobProgressState {
  const poster = o.viewer === "poster";
  const other = (o.otherFirst ?? "").trim() || (poster ? t("jl.yourHelpr") : t("jl.poster"));
  const otherLow = (o.otherFirst ?? "").trim() || (poster ? t("jl.yourHelprLow") : t("jl.posterLow"));
  const held = job.payment_status === "escrow";
  const status = job.status ?? "";
  const now = (o.now ?? new Date()).getTime();

  // JA-23: expired is not cancelled (owner 10-31, src/lib/expiredListing.ts). The poster reads "Expired · No Helpr was
  // hired in time" (the card's own line); anyone else "Closed · No longer open". Never "Cancelled".
  if (isExpiredListing(job)) return at(null, false, poster ? EXPIRED_WORD : "Closed", poster ? t("jl.expiredDetail") : t("jl.noLongerOpen"), held);
  if (status === "cancelled" || status === "expired") return at(null, false, "Cancelled", cancelledLine(job, poster, other, o.refundedCents, o.refundKeptCents), held);
  if (job.has_active_dispute || status === "disputed") {
    // JA-30 (Jobs audit 11-01): say WHEN they hear back (the dispute's own deadline, after which support decides) and
    // the brand in full. Guard: src/test/disputeLineSaysWhen.test.ts.
    const decideMs = Date.parse(job.dispute_deadline ?? "");
    const by = !Number.isNaN(decideMs) && decideMs > now ? whenDated(decideMs) : null;
    // Q2600 (Jobs audit 1102b row 14): a short title, with the explanation as body text under it (a full sentence).
    // Guard: src/test/disputeLineTitleAndBody.test.tsx.
    // W-NOWITHDRAW (walk 12-29): that time is the two people's own to settle it; our team decides after it (or once one of
    // them asks). The page promised "an answer by Thu" while the dispute sheet said our team only starts then.
    const settling = !!by && job.dispute_status !== "escalated";
    if (settling) return { ...at(null, false, "Under review", t("jl.disputeOpen"), held), body: t("jl.disputeBodyBy", { when: by }) };
    return { ...at(null, false, "Under review", t("jl.disputeNext"), held), body: t("jl.disputeBody") };
  }

  if (status === "open" && !job.helper_id) {
    // An applicant waiting on the poster's pick is the poster's move.
    if (o.application === "pending") return at(0, poster, "Posted", poster ? t("jl.applied", { name: other }) : t("jl.youApplied", { name: otherLow }), held);
    if (o.application === "rejected") return at(null, false, "Not picked", poster ? t("jl.passed") : t("jl.notPicked"), false);
    // JOBS-9: nobody can see a job that never got paid for, so it is not waiting for anyone. Audit 11-21 (G6): nor is it
    // "Posted"; it says so ("Not posted yet", the step is paying), and the next line never offers "Choose a Helpr".
    if (poster && jobIsUnfundedDraft(job)) return { ...at(0, true, t("jl.notPosted"), t("jl.payToPost"), false), unpaid: true };
    // JA-1: applicants waiting are the poster's move (the card's bar says so too, from the same count). G6: a surface
    // that passes no count but passes its card (the open Posted card's tracker) reads the card's own line, so the two
    // never disagree ("No applicants yet" over "Pick your Helpr" and an Applicants button).
    const pending = o.pendingApplicants ?? (o.card?.line.id === "no_applicants" ? 0 : undefined);
    const picking = poster && (pending ?? 0) > 0;
    return at(0, picking, "Posted", poster ? (pending === 0 ? t("jl.waitApply") : t("jl.pick")) : t("jl.openForHelprs"), held);
  }

  if (job.helper_id && o.threadHelprId && job.helper_id !== o.threadHelprId) {
    return at(0, false, "Filled", poster ? t("jl.hiredElse") : t("jl.hiredElseName", { name: other }), false);
  }

  // JA-11 (audit 11-01): a finished job's tracker says when it finished, never a blank line under eight full steps.
  if (status === "completed" || job.poster_completed_at) {
    const doneMs = Date.parse(job.poster_completed_at ?? job.completed_at ?? job.helper_completed_at ?? "");
    return at(8, false, "Done", Number.isNaN(doneMs) ? t("jl.finished") : t("jl.finishedAt", { when: whenDated(doneMs) }), held);
  }
  if (!LIVE.has(status) || !someoneHired(job)) return at(null, false, "", "", held);

  // JA-32: a booked crew's job row carries no one Helpr's stamps (each member's are on their roster row), so it is
  // never "Waiting on your Helpr to accept the offer": the poster follows each member on the page's crew roster.
  if (poster && crewBookedOnRow(job)) return at(2, false, "Hired", t("jl.crewBooked"), held);
  // An offer is not a booking: until the Helpr accepts, nobody is hired.
  if (!job.helper_confirmed_at) {
    return poster ? at(1, false, "Offered", t("jl.waitAccept", { name: otherLow }), held) : withCode(at(1, true, "Offered", t("jl.offeredYou", { name: other }), held), "offered_you");
  }

  if (status === "revision_requested") return revisionLine(job, poster, other, held);
  // Marked done: the last step waits on the poster to check the work.
  if (job.helper_completed_at) {
    // JA-21 (audit 11-01): the Helpr is told until when the poster has to check (the card's own auto_complete clock).
    const checkBy = autoCompleteAt({ helper_completed_at: job.helper_completed_at });
    const checkMs = checkBy ? Date.parse(checkBy) : NaN;
    // Audit 11-10 W2 F286: the deadline carries its date (it is read a day later), and once it has passed the line says
    // what happens now (the poster's window closed; support steps in, as the poster's side already says) instead of
    // "has until <a time already gone>".
    const helprLine = !checkBy ? t("jl.youDoneWait", { name: otherLow })
      : checkMs <= now ? t("jl.youDoneLate", { name: other })
      : t("jl.youDoneUntil", { name: other, when: whenDated(checkMs) });
    return at(7, poster, "Done", poster ? t("jl.theyDone", { name: other }) : helprLine, held);
  }
  // Owner 11-01 11:55 AM (job 7b1da54b): after photos are in but the Helpr has not marked it done. The page said
  // "Yusef is working"; it now says what it waits on, and the Helpr is told the one step left.
  // Guard: src/components/ui/NextStep.test.tsx ("after photos").
  if (status === "in_progress" && !job.is_group_job && (job.proof_after_urls ?? []).some(Boolean)) {
    return withCode(at(6, !poster, "Working", poster ? t("jl.afterPhotosPoster", { name: other }) : t("jl.afterPhotosHelpr"), held), "after_photos");
  }
  const working =
    status === "in_progress" &&
    !!(job.poster_confirmed_working_at || job.poster_confirmed_arrival_at || job.helper_arrival_verified_at);
  // "is working" only once the poster has vouched for it; arrival evidence alone says where they are, not what
  // they are doing (the Helpr's Start working is not on the job row; the card's line says when it comes).
  // "is working" exactly when the bar's Working step has begun (workHasBegun, the same rule as JobProgressState.begun
  // and the poster's card line), so the line and the step colour can never disagree.
  if (working) {
    if (poster && workHasBegun(job, { workUnderway: o.workUnderway })) return withCode(at(6, false, "Working", t("jl.working", { name: other }), held), "working");
    return at(6, !poster, "Working", poster ? t("jl.atJob", { name: other }) : t("jl.markDone"), held);
  }
  if (job.helper_arrived_at) {
    return at(5, poster, "Arrived", poster ? t("jl.arrivedPoster", { name: other }) : t("jl.arrivedHelpr", { name: otherLow }), held);
  }
  // JA-12 / JA-13 (audit 11-01): past the start time the poster is told the Helpr is late, never only the calm line.
  const lateBy = minutesLate(job, now);
  if (job.helper_on_the_way_at) return at(4, !poster, "On the way", poster ? (lateBy ? t("jl.onWayLate", { name: other, late: lateBy }) : t("jl.onWay", { name: other })) : t("jl.tapArrived"), held);

  // Booked, before setting out: the day-before confirm (the server's rule, _shared/confirmDeadline.ts:
  // opens at midnight the day before, owed until 2 hours before the start).
  if (job.date_needed) {
    const opens = confirmOpensMs(job.date_needed);
    const due = confirmDeadlineMs(job.date_needed, job.start_time ?? null, job); // FTU-1728
    // Moved by an accepted change (owner, 2026-10-21): the line names the NEW slot.
    const slot = o.rescheduled ? slotLabel(job.date_needed, job.start_time) : "";
    if (!Number.isNaN(opens) && now < opens) {
      // JA-5 (audit 11-01): the day, never "Opens Mon 12:00 AM" (a midnight time reads like a system stamp).
      // W-ONMON: a week or more away it carries the date ("On Mon" read on a Monday was four weeks off).
      const day = new Date(opens).toLocaleString(locale(), { timeZone: "America/Chicago", weekday: "short", ...(opens - now >= 6 * 86_400_000 ? { month: "short" as const, day: "numeric" as const } : {}) });
      // F442 (audit 11-10): say WHAT is confirmed. F270: "Hallie confirms on Thu" over a clock "until you can confirm"
      // left the poster asking who confirms; both do (the note under it says so), so the poster's line says "You both".
      const wait = poster ? t("jl.bothConfirmOn", { day }) : t("jl.confirmOn", { day });
      return at(2, false, "Hired", slot ? t("jl.newTime", { slot, wait }) : wait, held);
    }
    const helprIn = !!job.helper_dayof_confirmed_at;
    const posterIn = !!job.poster_confirmed_at;
    // Confirmed is done only when BOTH have confirmed: the old rail's job_confirmed step lit on the mutual stamp
    // (deriveCurrentStatusIdx), kept (owner 2026-10-23: "all the steps i built ... back"). The Helpr may still set
    // out on their own tap (helper_mark_on_the_way never reads the poster's), so their card offers On my way.
    if (!helprIn || !posterIn) {
      const mine = poster ? !posterIn : !helprIn;
      if (slot) {
        // JOB-614: a Helpr who confirmed the new time is not waiting on the poster either.
        return at(3, mine, "Confirmed", mine ? (poster ? t("jl.confirmNewTime", { slot }) : t("jl.confirmThere", { slot })) : poster ? t("jl.waitConfirmSlot", { name: otherLow, slot }) : helprSetOutLine(job, status, now), held);
      }
      // A2-C40: past the start the poster's "I'm still on" is gone (JobConfirmation, posterConfirmClosesMs), and
      // the auto-start sweep can take up to 15 minutes: say where things stand, never "tap" a button that isn't there.
      if (poster && !posterIn && now >= posterConfirmClosesMs(job.date_needed, job.start_time)) {
        return at(3, false, "Confirmed", helprIn ? t("jl.startTimeIn", { name: other }) : t("jl.startTimeNot", { name: other }), held);
      }
      // A3-9 (audit 11-01): every confirm line says by when ("Next: <what> · by <deadline>"). The poster's own confirm
      // stays open until the start (posterConfirmClosesMs, JobConfirmation's I'm still on), so both sides name that time.
      const posterBy = when(posterConfirmClosesMs(job.date_needed, job.start_time));
      // Lead 11-03: past the Helpr's deadline the line said "by Fri 8:00 AM" after 8:00. It says the window passed and
      // what happens next only where the repost sweep keeps it (confirmWindowPassedLine).
      const helprLate = !helprIn && !Number.isNaN(due) && now >= due;
      if (poster) {
        if (!posterIn) return atBy(3, mine, "Confirmed", t("jl.confirmStillOn"), t("jl.by", { when: posterBy }), held);
        return helprLate ? at(3, mine, "Confirmed", confirmWindowPassedLine(other, job), held) : atBy(3, mine, "Confirmed", t("jl.waitConfirm", { name: otherLow }), t("jl.by", { when: when(due) }), held);
      }
      if (!helprIn) return helprLate ? at(3, mine, "Confirmed", confirmWindowPassedLine(null, job), held) : atBy(3, mine, "Confirmed", t("jl.confirmYou"), t("jl.by", { when: when(due) }), held);
      // JOB-614: the poster's confirm gates nothing (JOB-LIFECYCLE answer 2: "a poster who never confirms: nothing is
      // blocked"), so a Helpr who confirmed reads the same line as when both have ("Tap I'm on my way when you
      // leave"), never "Waiting on Sam to confirm", which a first-timer reads as "don't go yet". The rail still lights
      // Confirmed only on both stamps (owner 2026-10-23).
      return at(3, false, "Confirmed", helprSetOutLine(job, status, now), held);
    }
  }
  // Both confirmed: setting out is the Helpr's move. AUD31-76: once the start has passed (or auto_start_due_jobs has
  // moved the job to in_progress), the Helpr's line is the card's "today" line, not "when you leave".
  const helprLine = helprSetOutLine(job, status, now);
  return at(4, !poster, "On the way", poster ? (lateBy ? t("jl.lateNotSet", { name: other, late: lateBy }) : t("jl.bothConfirmed", { name: other })) : helprLine, held);
}
