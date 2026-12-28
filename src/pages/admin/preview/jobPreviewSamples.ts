/**
 * Built-in sample data for the admin job-page preview (/admin/preview/job, owner 2026-11-01: "is there a way I can
 * just test clicking each section of the steps to see each stage of this").
 *
 * Every stage is one made-up job, seen by its poster or its Helpr. Nothing here is a real row: the ids are fixed
 * made-up UUIDs and the preview's backend (previewBackend.ts) answers the job page's reads from this, so the page
 * never reads or writes a real job.
 */
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { hireStage, type HireStagePart } from "./jobPreviewHireStages";
import { HELPR_FLAT_FEE_PERCENT } from "@/lib/helprFlatFee";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../../supabase/functions/_shared/escrowTiming";
import { JOB_PROGRESS_STEPS } from "@/components/tracker/jobProgressState";

/** The sample-table key for a series' visits (the jobs the page reads by parent_job_id). A key, not a request path. */
export const SERIES_VISITS_KEY = "series_visits";

export const PREVIEW_STAGES = [
  // The tracker's eight steps, named by the one step list (jobProgressState.ts JOB_PROGRESS_STEPS; oneJobTracker).
  { key: "posted", label: JOB_PROGRESS_STEPS[0] },
  // Q2616 (audit 1102b row 30): the Helpr has applied and waits on the poster. JOB-596: step 2, so it sits between
  // Posted and Offered in the pill row.
  { key: "applied", label: "Applied" },
  { key: "offered", label: JOB_PROGRESS_STEPS[1] },
  { key: "hired", label: JOB_PROGRESS_STEPS[2] },
  { key: "confirmed", label: JOB_PROGRESS_STEPS[3] },
  { key: "on_the_way", label: JOB_PROGRESS_STEPS[4] },
  { key: "arrived", label: JOB_PROGRESS_STEPS[5] },
  { key: "working", label: JOB_PROGRESS_STEPS[6] },
  { key: "done", label: JOB_PROGRESS_STEPS[7] },
  // The other states the code knows.
  { key: "cancelled", label: "Cancelled" },
  { key: "expired", label: "Listing ran out" },
  { key: "no_show", label: "No-show" },
  { key: "disputed", label: "Disputed" },
  { key: "crew", label: "Crew job" },
  { key: "instant_pending", label: "Instant booking pending" },
  // Audit 1102b: the stages it could not walk.
  { key: "approve", label: "Approve before payment" },
  { key: "revision", label: "Fix asked for" },
  { key: "tip", label: "Tip" },
  { key: "tip_sent", label: "Tip sent" },
  { key: "refund", label: "Refund asked" },
  { key: "recurring", label: "Recurring visits" },
  { key: "late_cancel_poster", label: "Late cancel by poster" },
  { key: "late_cancel_helpr", label: "Late cancel by Helpr" },
  { key: "cancel_sheet", label: "Cancel sheet" },
  { key: "continue_day", label: "Another day set" },
  // Jobs audit 11-08 #8: every continue-day stage, both sides (the viewer switch picks the side).
  { key: "continue_day_proposed", label: "Another day asked" },
  { key: "continue_day_today", label: "Another day: check-in open" },
  { key: "continue_day_photo_owed", label: "Another day: new photo owed" },
  { key: "continue_day_done_no_photo", label: "Another day: done, no new photo" },
  { key: "continue_day_evening", label: "Another day: evening, not done" },
  { key: "continue_day_lapsed", label: "Another day: day passed" },
  { key: "continue_day_declined", label: "Another day declined" },
  // JOB-578 (audit 12-21): the hire and pay stages (jobPreviewHireStages.ts).
  { key: "poster_id_before_offer", label: "Poster ID before an offer" },
  { key: "helpr_finish_accepting", label: "Finish accepting" },
  { key: "confirm_window_open", label: "Day-before confirm open" },
  { key: "reschedule_asked", label: "New date asked" },
  { key: "paid_payout_on_way", label: "Paid, money on its way" },
  { key: "crew_underway", label: "Crew job: one part done" },
] as const;

export type PreviewStage = (typeof PREVIEW_STAGES)[number]["key"];
export type PreviewViewer = "poster" | "helpr";

const PREVIEW_POSTER_ID = "00000000-0000-4000-a000-000000000001";
const PREVIEW_HELPR_ID = "00000000-0000-4000-a000-000000000002";
const PREVIEW_CREWMATE_ID = "00000000-0000-4000-a000-000000000003";

/** A made-up job id per stage, so each stage has its own page cache. */
function previewJobId(stage: PreviewStage): string {
  const n = PREVIEW_STAGES.findIndex((s) => s.key === stage) + 1;
  return `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;
}

export function isPreviewStage(v: string | null | undefined): v is PreviewStage {
  return PREVIEW_STAGES.some((s) => s.key === v);
}

/** What the preview's backend answers for one stage and one side. */
export interface PreviewSample {
  stage: PreviewStage;
  viewer: PreviewViewer;
  /** The signed-in member the page is drawn for. */
  userId: string;
  jobId: string;
  job: JobPageRow & { expires_at?: string | null; instant_decline_until?: string | null; cancellation_reason?: string | null };
  /** Whether the viewer is a party (the `jobs` read answers), else the job comes from the browse view. */
  party: boolean;
  /** Every application on the job (the poster's applicant count). */
  applications: Array<{ status: string; closed_reason: string | null; helper_id: string }>;
  trackingStatus: string | null;
  crew: string[];
  /** Each crew member's own stamps (group_job_helpers), by their id, over a member who only said yes. */
  crewStamps: Record<string, Record<string, unknown>>;
  /** The viewer's pending direct offer (instant booking), when there is one. */
  pendingOffer: { id: string; instant_decline_until: string | null } | null;
  offeredTo: string | null;
  /** get_safe_profiles rows. is_payout_ready + is_id_verified: the sample Helpr can take a tip (useHelprTakesTips). */
  profiles: Array<{ id: string; full_name: string; avatar_url: string | null; created_at: string; is_payout_ready: boolean; is_id_verified: boolean }>;
  candidates: Array<{ helper_id: string; display_name: string; avatar_url: string | null; jobs_done: number; rating: number | null; review_count: number }>;
  /** Every other read RPC the page makes, by name (an RPC not here is answered null and reported, never sent). */
  reads: Record<string, unknown>;
  /** Every other table the page reads, by name (a table not here is answered [] and reported, never sent). */
  tables: Record<string, unknown[]>;
  /** A control the preview presses once the page has drawn, to open its sheet (the Cancel sheet stage). */
  opens: string | null;
  /**
   * What is drawn: the job page, or (the Cancel sheet stage seen by the Helpr) the Helpr's own Working card, where
   * their cancel sheet lives (ConfirmedSection, helper_cancel_booking). A new date is asked on the cards, so that stage
   * draws the Helpr's Working card or the poster's booked card (ScheduledStep).
   */
  draws: "job_page" | "helpr_working_card" | "poster_booked_card";
  /** The poster's cancel quote (create-payment cancel_quote), answered silently: it is a read. */
  cancelQuote: { can_cancel: boolean; fee_cents: number; fee_percent: number; back_to_you_cents: number; charge_state: "hold" };
  /**
   * The final actions the preview answers with the success shape their screen expects (audit 1102e: "Cancelling…"
   * never finished), by RPC name. The page then draws the stage after it (JobPreviewPage AFTER_ACTION).
   */
  actions: Record<string, unknown>;
  /**
   * Feature switches the stage needs ON whatever the admin's own answer (Q2683: Refund asked is drawn by the
   * refund_requests switch). The backend sets them on in its
   * feature_switches_for_me answer; every write is still blocked.
   */
  switchesOn: string[];
  /** What the viewer's own profile reads as in this stage, over the admin's real row (JOB-578). null: as it is. */
  ownProfile: Record<string, unknown> | null;
  /** App-wide switch stores the stage needs on while it is drawn (put back after). */
  stores: Array<"identity_check">;
}

const DAY = 24 * 60 * 60 * 1000;

function isoDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** HH:MM in the preview clock's own day, `min` minutes from `now`. */
function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Jobs audit 11-08 #8: the continue-day row and tracker for each continue-day stage. */
function continueDayVariant(stage: PreviewStage, now: number): { status: string; date: string; time: string; tracking: string; doneAt: number | null } {
  const at = (ms: number) => ({ date: isoDate(ms), time: hhmm(ms) });
  switch (stage) {
    // Asked by the Helpr, not answered: the poster answers it (the Helpr waits).
    case "continue_day_proposed": return { status: "proposed", ...at(now + 2 * DAY), tracking: "done", doneAt: null };
    // The new day starts in an hour: the check-in window is open, the tracker runs again from On my way.
    case "continue_day_today": return { status: "set", ...at(now + 60 * 60_000), tracking: "job_confirmed", doneAt: null };
    // Back at the job and working; no after photo from today yet.
    case "continue_day_photo_owed": return { status: "set", ...at(now - 2 * 60 * 60_000), tracking: "working", doneAt: null };
    // Marked done on the new day with only day-1 photos: the poster's approve step (the notice warns first).
    case "continue_day_done_no_photo": return { status: "finished", ...at(now - 4 * 60 * 60_000), tracking: "done", doneAt: 30 };
    // The new day started 8 hours ago and is still not marked done (the evening check-in).
    case "continue_day_evening": return { status: "set", ...at(now - 8 * 60 * 60_000), tracking: "working", doneAt: null };
    // The new day passed two days ago with nothing since (Yusef's job): the stalled ladder's turn.
    case "continue_day_lapsed": return { status: "set", ...at(now - 2 * DAY), tracking: "job_confirmed", doneAt: null };
    // The Helpr's day was declined: no day is set; either side can ask again.
    case "continue_day_declined": return { status: "declined", ...at(now + 2 * DAY), tracking: "done", doneAt: null };
    // Agreed for the day after tomorrow.
    default: return { status: "set", ...at(now + 2 * DAY), tracking: "job_confirmed", doneAt: null };
  }
}

/** The made-up job at one stage. `now` is injectable so a test can pin the clock. */
export function previewSample(stage: PreviewStage, viewer: PreviewViewer, now: number = Date.now()): PreviewSample {
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const jobId = previewJobId(stage);
  const userId = viewer === "poster" ? PREVIEW_POSTER_ID : PREVIEW_HELPR_ID;
  const base: PreviewSample["job"] = {
    id: jobId,
    title: "Rake the front yard and bag the leaves",
    description: "Front and side yard, about a quarter acre. Bags and a rake are in the shed by the driveway. Please stack the full bags at the curb.",
    category: "yard_work",
    budget: 120,
    // Far enough out that the day-before confirm has not opened (the Hired step); stages past it move the date in.
    date_needed: isoDate(now + 3 * DAY),
    start_time: "09:00",
    is_flexible_schedule: false,
    location: "412 Oak Street, Lafayette, LA 70501",
    customer_id: PREVIEW_POSTER_ID,
    helper_id: null,
    status: "open",
    payment_status: "escrow",
    urgent_fee: null,
    helpers_needed: 1,
    is_group_job: false,
    photos: [],
    scope_video_url: null,
    helper_fee_flat_cents: 70,
    helper_fee_percent: HELPR_FLAT_FEE_PERCENT,
    poster_fee_flat_cents: null,
    require_photo_proof: false,
    proof_before_urls: [],
    proof_after_urls: [],
    direct_offer_status: null,
    expires_at: new Date(now + 7 * DAY).toISOString(),
  };
  const hired = { helper_id: PREVIEW_HELPR_ID, status: "accepted", helper_confirmed_at: ago(60 * 24) };
  const today = { date_needed: isoDate(now), start_time: null as string | null };
  const bothIn = { helper_dayof_confirmed_at: ago(180), poster_confirmed_at: ago(170) };

  let job = base;
  let applications: PreviewSample["applications"] = [];
  let trackingStatus: string | null = null;
  let crew: string[] = [];
  let crewStamps: PreviewSample["crewStamps"] = {};
  let pendingOffer: PreviewSample["pendingOffer"] = null;
  let offeredTo: string | null = null;
  let candidates: PreviewSample["candidates"] = [];
  /** This stage's own rows, over the empty defaults below. */
  let extraTables: Record<string, unknown[]> = {};
  const accepted = { status: "accepted", closed_reason: null, helper_id: PREVIEW_HELPR_ID };
  let hire: HireStagePart | null = null;

  switch (stage) {
    case "posted":
      // Two other Helprs applied; the Helpr viewing has not, so they see Apply.
      applications = [
        { status: "pending", closed_reason: null, helper_id: PREVIEW_CREWMATE_ID },
        { status: "pending", closed_reason: null, helper_id: "00000000-0000-4000-a000-000000000004" },
      ];
      candidates = [
        { helper_id: PREVIEW_HELPR_ID, display_name: "Eli R.", avatar_url: null, jobs_done: 14, rating: 4.9, review_count: 11 },
        { helper_id: PREVIEW_CREWMATE_ID, display_name: "Maya T.", avatar_url: null, jobs_done: 6, rating: 4.8, review_count: 5 },
      ];
      break;
    case "applied":
      // Q2616: the open listing after the Helpr viewing applied: their own application waits beside another one.
      applications = [
        { status: "pending", closed_reason: null, helper_id: PREVIEW_HELPR_ID },
        { status: "pending", closed_reason: null, helper_id: PREVIEW_CREWMATE_ID },
      ];
      candidates = [
        { helper_id: PREVIEW_HELPR_ID, display_name: "Eli R.", avatar_url: null, jobs_done: 14, rating: 4.9, review_count: 11 },
        { helper_id: PREVIEW_CREWMATE_ID, display_name: "Maya T.", avatar_url: null, jobs_done: 6, rating: 4.8, review_count: 5 },
      ];
      break;
    case "offered":
      job = { ...base, helper_id: PREVIEW_HELPR_ID, status: "accepted", direct_offer_status: "pending" };
      applications = [accepted];
      pendingOffer = { id: jobId, instant_decline_until: null };
      offeredTo = PREVIEW_HELPR_ID;
      break;
    case "hired":
      job = { ...base, ...hired };
      applications = [accepted];
      break;
    case "confirmed":
      job = { ...base, ...hired, date_needed: isoDate(now + DAY), helper_dayof_confirmed_at: ago(30) };
      applications = [accepted];
      break;
    case "on_the_way":
      job = { ...base, ...hired, ...today, ...bothIn, helper_on_the_way_at: ago(10) };
      applications = [accepted];
      trackingStatus = "on_the_way";
      break;
    case "arrived":
      job = { ...base, ...hired, ...today, ...bothIn, status: "in_progress", helper_on_the_way_at: ago(40), helper_arrived_at: ago(5) };
      applications = [accepted];
      trackingStatus = "arrived";
      break;
    case "working":
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "in_progress", helper_on_the_way_at: ago(90), helper_arrived_at: ago(60),
        poster_confirmed_arrival_at: ago(58), poster_confirmed_working_at: ago(55),
      };
      applications = [accepted];
      trackingStatus = "in_progress";
      break;
    case "done":
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "completed", payment_status: "payout_pending", helper_on_the_way_at: ago(240),
        helper_arrived_at: ago(210), poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205),
        helper_completed_at: ago(60), poster_completed_at: ago(30), completed_at: ago(30), payout_scheduled_at: ago(30 - STANDARD_PAYOUT_DAYS_AFTER_APPROVAL * 24 * 60),
      };
      applications = [accepted];
      trackingStatus = "completed";
      break;
    case "cancelled":
      job = { ...base, ...hired, status: "cancelled", payment_status: "refunded" };
      applications = [{ status: "closed", closed_reason: "job_cancelled", helper_id: PREVIEW_HELPR_ID }];
      break;
    case "expired":
      // How auto-expire-jobs closes a listing nobody took (src/lib/expiredListing.ts): cancelled, no Helpr, its fixed reason.
      job = { ...base, status: "cancelled", payment_status: "refunded", expires_at: ago(60 * 24), cancellation_reason: "Job listing expired with no Helpr hired" };
      // Prod closes an expired listing's applications (196 of 196 rejected, audit 1102b).
      applications = [{ status: "rejected", closed_reason: "job_expired", helper_id: PREVIEW_HELPR_ID }];
      break;
    case "no_show":
      // The Helpr never came: the poster reported a no-show and the job was cancelled and refunded.
      // Area 11 H3: as report_helper_no_show leaves it (helper_id and helper_confirmed_at cleared, the marker stamped),
      // then the poster's cancel, refunded in full (void-cancelled-payments F272).
      job = { ...base, ...hired, ...today, ...bothIn, status: "cancelled", payment_status: "refunded", helper_id: null, helper_confirmed_at: null, helper_dayof_confirmed_at: null, no_show_reported_at: ago(60 * 3) };
      applications = [{ status: "rejected", closed_reason: "no_show", helper_id: PREVIEW_HELPR_ID }];
      break;
    case "disputed":
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "in_progress", helper_on_the_way_at: ago(240), helper_arrived_at: ago(210),
        poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205), helper_completed_at: ago(60), has_active_dispute: true,
      };
      applications = [accepted];
      trackingStatus = "completed";
      break;
    case "crew_underway":
    case "crew":
      // Under way (docs/JOB-STAGES.md): one member finished their part, the other is on the way. The job row carries
      // nobody's stamps, so everything the page says comes from the roster.
      crewStamps = {
        [PREVIEW_HELPR_ID]: { helper_confirmed_at: ago(60 * 24), ...(stage === "crew_underway" ? { helper_on_the_way_at: ago(200), helper_arrived_at: ago(180), helper_arrival_verified_at: ago(180), helper_completed_at: ago(15) } : {}) },
        [PREVIEW_CREWMATE_ID]: { helper_confirmed_at: ago(60 * 24), ...(stage === "crew_underway" ? { helper_on_the_way_at: ago(10) } : {}) },
      };
      job = { ...base, ...today, title: "Move a couch and boxes upstairs", description: "A couch and about twenty boxes from the truck to the second floor. The stairs are narrow; a dolly is in the garage.", category: "moving", budget: 300, is_group_job: true, helpers_needed: stage === "crew" ? 3 : 2, status: stage === "crew" ? "accepted" : "in_progress" };
      applications = [accepted, { status: "accepted", closed_reason: null, helper_id: PREVIEW_CREWMATE_ID }];
      crew = [PREVIEW_HELPR_ID, PREVIEW_CREWMATE_ID];
      break;
    case "approve":
      // The Helpr marked it done; the poster has not approved, so the pay is still held.
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "in_progress", helper_on_the_way_at: ago(240), helper_arrived_at: ago(210),
        poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205), helper_completed_at: ago(20),
      };
      applications = [accepted];
      trackingStatus = "completed";
      break;
    case "revision":
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "revision_requested", helper_on_the_way_at: ago(240), helper_arrived_at: ago(210),
        poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205), helper_completed_at: ago(90),
        // Area 11 M2 (11-18): rpc_request_fix stamps revision_requested_at; without it the preview read
        // "Next: approve Eli's work" with Approve primary while the fix was still owed (the real page waits on the fix).
        revision_requested_at: ago(60),
        revision_note: "The side yard by the fence still has leaves, and two bags were left by the porch instead of the curb.",
        revision_deadline: new Date(now + 22 * 60 * 60_000).toISOString(),
      };
      applications = [accepted];
      trackingStatus = "completed";
      break;
    case "refund":
      // The Helpr marked it done and the poster asked for part of the money back instead of approving (refund_requests).
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "in_progress", helper_on_the_way_at: ago(240), helper_arrived_at: ago(210),
        poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205), helper_completed_at: ago(60),
      };
      applications = [accepted];
      trackingStatus = "completed";
      extraTables = {
        refund_requests: [{
          id: "00000000-0000-4000-d000-000000000001", job_id: jobId, requester_id: PREVIEW_POSTER_ID, responder_id: PREVIEW_HELPR_ID,
          refund_scope: "part", amount_cents: 4000, budget_cents: 12000, reason: "Only the front yard was done; the side yard was skipped.",
          status: "open", answer_by: new Date(now + 23 * 60 * 60_000).toISOString(), answered_at: null, dispute_id: null, created_at: ago(30),
        }],
      };
      break;
    case "continue_day":
    case "continue_day_proposed":
    case "continue_day_today":
    case "continue_day_photo_owed":
    case "continue_day_done_no_photo":
    case "continue_day_evening":
    case "continue_day_lapsed":
    case "continue_day_declined": {
      // The Helpr could not finish day 1 (on site, photos added); another day was asked or agreed (job_continue_days).
      // Jobs audit 11-08 #8: an agreed day resets the tracker to job_confirmed (20261108160000), so the new day runs
      // On my way -> I've arrived -> Start working -> Mark it done again; new_after_photo_at null = the new photo is owed.
      const cd = continueDayVariant(stage, now);
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "in_progress", require_photo_proof: true,
        date_needed: isoDate(now - 2 * DAY), helper_on_the_way_at: ago(3 * 1440 + 300), helper_arrived_at: ago(3 * 1440 + 280),
        poster_confirmed_arrival_at: ago(3 * 1440 + 278), poster_confirmed_working_at: ago(3 * 1440 + 275),
        proof_before_urls: ["preview/before-1.jpg"], proof_after_urls: ["preview/after-1.jpg"],
        helper_completed_at: cd.doneAt ? ago(cd.doneAt) : null,
      };
      applications = [accepted];
      trackingStatus = cd.tracking;
      extraTables = {
        job_continue_days: [{
          id: "00000000-0000-4000-d000-000000000002", job_id: jobId, proposed_by: PREVIEW_HELPR_ID, new_date: cd.date,
          new_start_time: cd.time, note: "Ran out of daylight; the side yard is left.", status: cd.status,
          helper_confirmed_at: cd.status === "set" ? ago(20) : null, new_after_photo_at: null,
          done_without_new_photo_at: cd.doneAt ? ago(cd.doneAt) : null,
        }],
      };
      break;
    }
    case "tip":
    case "tip_sent": {
      // Approved and paying out. Tip: no tip sent yet (the poster's Tip). Tip sent (Q2684, audit 1102e row 11): the
      // poster tipped $15 (a paid tips row), so the poster's Tip is gone and Review is what is left.
      job = {
        ...base, ...hired, ...today, ...bothIn, status: "completed", payment_status: "payout_pending", helper_on_the_way_at: ago(240),
        helper_arrived_at: ago(210), poster_confirmed_arrival_at: ago(208), poster_confirmed_working_at: ago(205),
        helper_completed_at: ago(60), poster_completed_at: ago(30), completed_at: ago(30), payout_scheduled_at: ago(30 - STANDARD_PAYOUT_DAYS_AFTER_APPROVAL * 24 * 60),
      };
      applications = [accepted];
      trackingStatus = "completed";
      if (stage === "tip_sent") {
        extraTables = {
          tips: [{
            id: "00000000-0000-4000-d000-000000000003", job_id: jobId, tipper_id: PREVIEW_POSTER_ID, helper_id: PREVIEW_HELPR_ID, amount: 15,
            payment_status: "paid", stripe_payment_intent_id: null, created_at: ago(10),
          }],
        };
      }
      break;
    }
    case "recurring":
      // A weekly series (Tuesdays and Thursdays, 4 weeks) with its standing Helpr; this is the next visit.
      job = {
        ...base, ...hired, title: "Mow and edge the lawn", parent_job_id: null, recurrence_days: [2, 4], recurrence_weeks: 4,
        recurrence_interval: "weekly", recurrence_end_date: isoDate(now + 28 * DAY), recurring_helper_id: PREVIEW_HELPR_ID,
      };
      applications = [accepted];
      // The series' visits (the jobs read by parent_job_id): this one, and the next three, all with the same Helpr.
      extraTables = {
        [SERIES_VISITS_KEY]: [3, 5, 10, 12].map((d) => ({ date_needed: isoDate(now + d * DAY), status: "accepted", helper_id: PREVIEW_HELPR_ID })),
      };
      break;
    case "late_cancel_poster":
      // The poster cancelled 3 hours before the start: the Helpr keeps the late-cancel fee, the rest is refunded.
      job = {
        ...base, ...hired, date_needed: isoDate(now + DAY), start_time: "09:00", status: "cancelled", payment_status: "refunded",
        cancelled_by: PREVIEW_POSTER_ID, cancelled_at: ago(30), cancellation_reason: "Plans changed", cancellation_fee: 30,
      };
      applications = [{ status: "closed", closed_reason: "job_cancelled", helper_id: PREVIEW_HELPR_ID }];
      break;
    case "late_cancel_helpr":
      // The Helpr cancelled the night before (helper_cancel_booking): the job is back up and they carry a strike.
      job = { ...base, date_needed: isoDate(now + DAY), status: "open" };
      applications = [{ status: "rejected", closed_reason: "helper_cancelled", helper_id: PREVIEW_HELPR_ID }];
      break;
    case "cancel_sheet": {
      // Hired, starting in about 3 hours (inside the 24-hour late-cancel window): the poster's Cancel job opens the fee quote.
      const soon = new Date(now + 3 * 60 * 60_000);
      job = { ...base, ...hired, date_needed: isoDate(soon.getTime()), start_time: `${String(soon.getHours()).padStart(2, "0")}:00` };
      applications = [accepted];
      break;
    }
    case "instant_pending": {
      const until = new Date(now + 95 * 60_000).toISOString();
      job = { ...base, helper_id: PREVIEW_HELPR_ID, status: "accepted", payment_status: "held", direct_offer_status: "pending", instant_decline_until: until };
      applications = [];
      pendingOffer = { id: jobId, instant_decline_until: until };
      offeredTo = PREVIEW_HELPR_ID;
      break;
    }
    case "poster_id_before_offer":
    case "helpr_finish_accepting":
    case "confirm_window_open":
    case "reschedule_asked":
    case "paid_payout_on_way":
      hire = hireStage({
        stage, viewer, jobId, posterId: PREVIEW_POSTER_ID, helprId: PREVIEW_HELPR_ID, crewmateId: PREVIEW_CREWMATE_ID,
        hired, today, bothIn, ago, dayFromNow: (days) => isoDate(now + days * DAY),
      });
      job = { ...base, ...hire.job };
      applications = hire.applications;
      candidates = hire.candidates ?? [];
      trackingStatus = hire.trackingStatus ?? null;
      pendingOffer = hire.pendingOffer ?? null;
      offeredTo = hire.offeredTo ?? null;
      extraTables = hire.tables ?? {};
      break;
  }

  // Q2691 (audit 1102e row 17): both day-of confirmations come before the Helpr sets off. bothIn's fixed times fell
  // after every on-the-way time older than 3 hours ("Confirmed 3:39 AM" under "On the way 1:29 AM").
  const setOff = Date.parse(job.helper_on_the_way_at ?? "");
  if (!Number.isNaN(setOff) && job.helper_dayof_confirmed_at && Date.parse(job.helper_dayof_confirmed_at) > setOff) {
    job = { ...job, helper_dayof_confirmed_at: new Date(setOff - 30 * 60_000).toISOString(), poster_confirmed_at: new Date(setOff - 20 * 60_000).toISOString() };
  }

  const lateFeeCents = stage === "cancel_sheet" && job.helper_id ? Math.round(job.budget * 25) : 0;
  // The poster always reads their own row; a Helpr is a party once offered or hired (or on the crew).
  const party = viewer === "poster" || job.helper_id === PREVIEW_HELPR_ID || crew.includes(PREVIEW_HELPR_ID);
  return {
    stage, viewer, userId, jobId, job, party, applications, trackingStatus, crew, crewStamps, pendingOffer: viewer === "helpr" ? pendingOffer : null,
    offeredTo, candidates,
    // Made-up answers for every other read the page makes (the inert test lists them: adminJobPreviewIsInert).
    reads: {
      // Every rating and count on the page; the backend hands back only the rows asked for (p_user_ids).
      get_public_profile_stats: [
        { user_id: PREVIEW_POSTER_ID, avg_rating: 4.8, review_count: 9, completed_jobs_as_helper: 0, completed_jobs_total: 12, posted_jobs_total: 12, jobs_total: 12, cancelled_jobs: 0, cancellation_rate: 0, on_time_rate: 1, on_time_sample: 0, poster_avg_rating: 4.8, has_pending_credentials: false, has_stripe_account: false, is_background_checked: false, is_id_verified: true },
        { user_id: PREVIEW_HELPR_ID, avg_rating: 4.9, review_count: 11, completed_jobs_as_helper: 14, completed_jobs_total: 14, posted_jobs_total: 0, jobs_total: 15, cancelled_jobs: 1, cancellation_rate: 0.07, on_time_rate: 0.93, on_time_sample: 14, poster_avg_rating: null, has_pending_credentials: false, has_stripe_account: true, is_background_checked: false, is_id_verified: true },
        { user_id: PREVIEW_CREWMATE_ID, avg_rating: 4.8, review_count: 5, completed_jobs_as_helper: 6, completed_jobs_total: 6, posted_jobs_total: 0, jobs_total: 6, cancelled_jobs: 0, cancellation_rate: 0, on_time_rate: 1, on_time_sample: 6, poster_avg_rating: null, has_pending_credentials: false, has_stripe_account: true, is_background_checked: false, is_id_verified: true },
      ],
      // The trust line: how fast each side usually replies (made up: none has a bucket yet, so no line is drawn).
      get_reply_speed: [],
      // JWO-18: when the chat closes, as the server says it: at once on a cancelled job, a day after a finished one.
      get_messaging_closes_at: job.status === "cancelled" || job.status === "completed"
        ? [{ job_id: jobId, closes_at: job.status === "cancelled" ? ago(30) : ago(30 - 24 * 60), server_now: ago(0) }]
        : [],
      // No card is held on the sample job.
      get_my_job_card_hold: [],
      // The fee settings (made up: no one-time setup fee, so no take-home line names one).
      get_public_platform_settings: [{ id: "preview", customer_fee_percent: 0, helper_fee_percent: HELPR_FLAT_FEE_PERCENT, feature_flags: {}, hybrid_idv_enabled: false, idv_auto_approve_threshold: 0, min_supported_build: 0, onboarding_fee_cents: 0 }],
      // null is the RPC's own "not deployed" answer: the caller then makes its older reads, answered from `tables`.
      get_my_activity_cores: null,
      // The Helpr's Working card asks for the job's pets (JobPetCareSheet); the sample job has none.
      get_job_pets: [],
      // Audit 1102e: a read some sheets make ("this would run declutter_my_refund_todos" showed as if an action).
      declutter_my_refund_todos: [],
      // JOB-008 (12-03): the job page counts a view as it opens (useRecordJobPageView). Answered here and never sent,
      // so the preview counts no view on any job; the page ignores the answer (fire-and-forget).
      record_job_view: null,
    },
    tables: {
      job_guarantee_claims: [],
      job_schedule_change_requests: [],
      job_continue_days: [],
      // Owner #4: the job page asks whether a continue day was missed (continueDayMissed.ts); none in the sample.
      job_missed_returns: [],
      reviews: [],
      tips: [],
      user_violations: [],
      series_visit_holds: [],
      series_date_offers: [],
      recurring_visit_releases: [],
      job_accept_pending: [],
      refund_requests: [],
      // Q2701: the refunded-amount line reads the ledger; no row keeps its words without a number.
      payment_refunds: [],
      // FTU-0359: an open job's page shows the sheet's Save bookmark, which reads the viewer's saved list; none saved.
      saved_jobs: [],
      // JOB-161: "Message <name>" for a waiting applicant shows only once the poster wrote; nobody has here.
      messages: [],
      // JOB-578: what was sent to the Helpr's bank (useHelprPaidOut); nothing has left until a stage says so.
      payout_transfers: [],
      ...extraTables,
    },
    // Both sides' cancel sheets: the poster's on the job page, the Helpr's on their Working card.
    opens: stage === "cancel_sheet" ? "Cancel job" : null,
    draws: stage === "cancel_sheet" && viewer === "helpr" ? "helpr_working_card" : hire?.draws ?? "job_page",
    // Inside 24 hours of the start (the Cancel sheet stage) a quarter of the job pays the Helpr for the time held, as
    // the Late cancel by poster stage records (cancellation_fee 30); otherwise nothing is kept.
    cancelQuote: { can_cancel: true, fee_cents: lateFeeCents, fee_percent: lateFeeCents ? 25 : 0, back_to_you_cents: job.budget * 100 - lateFeeCents, charge_state: "hold" },
    switchesOn: stage === "refund" ? ["refund_requests"] : hire?.switchesOn ?? [],
    ownProfile: hire?.ownProfile ?? null,
    stores: hire?.stores ?? [],
    actions: {
      poster_cancel_job: { action: lateFeeCents ? "warning" : "none", cancellation_fee: lateFeeCents / 100, had_helper: !!job.helper_id },
      // No action word: "Job cancelled. This counts as a reliability strike." (inside 24 hours); "none" outside them.
      helper_cancel_booking: stage === "cancel_sheet" ? {} : { action: "none" },
    },
    profiles: [
      // Audit 1102e: the Tip stage showed "Tips open once Eli finishes verifying": the sample Helprs are verified and
      // set up for payouts, so Tip shows the real button.
      { id: PREVIEW_POSTER_ID, full_name: "Lexi Landry", avatar_url: null, created_at: "2025-03-14T15:00:00Z", is_payout_ready: false, is_id_verified: true },
      { id: PREVIEW_HELPR_ID, full_name: "Eli Robichaux", avatar_url: null, created_at: "2025-06-02T15:00:00Z", is_payout_ready: true, is_id_verified: true },
      { id: PREVIEW_CREWMATE_ID, full_name: "Maya Thibodeaux", avatar_url: null, created_at: "2025-08-20T15:00:00Z", is_payout_ready: true, is_id_verified: true },
    ],
  };
}
