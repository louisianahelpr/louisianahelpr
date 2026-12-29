/**
 * EVERY COLLAPSED CARD SAYS WHAT IT IS WAITING ON, ON BOTH TABS, AND IT FITS.
 *
 * Owner, 2026-09-19, looking at the collapsed cards on /posts:
 *   "in the box to the left of the dots should show what we are waiting on,
 *    like if the person is on their way or confirmed but now you need to
 *    confirm etc, remove the dots"
 *
 * ── WHAT THIS FILE REPLACES, AND WHY IT IS NOT A DELETION ─────────────────
 * `src/test/compactRailFits.test.tsx` asserted three things about the 16px-dot
 * rail that stood here for a few hours: that its geometry fitted a 212px card,
 * that its three states were distinguishable without colour, and that its dots
 * were not controls. The DOTS are gone, so assertions about dot geometry are
 * assertions about a thing that no longer exists — but the CLAIMS they carried
 * are not:
 *
 *   "it fits the card"        → every sentence fits, measured here, with the
 *                               same 212/262 prod row widths and the same
 *                               glyph model the row-width guard uses.
 *   "three states, no colour" → every tone carries an ICON and a WORD as well
 *                               as a hue, asserted on the rendered DOM.
 *   "not a control"           → the strip has no button and no link.
 *   "one sentence for AT"     → it announces as one sentence, not two loose
 *                               halves and not a duplicated sr-only copy.
 *
 * And it adds the claim the dots could never make: EVERY STATE HAS A SENTENCE,
 * and the sentence names whose move it is.
 *
 * ── WHERE THE INVENTORY COMES FROM ────────────────────────────────────────
 * Not a hand-written list. `POSTER_WAIT` / `HELPER_WAIT` are `Record<>`s keyed
 * by a closed union, so the module's own key set IS the inventory (a missing
 * sentence is a compile error, never a blank strip). The matrix below is built
 * from the `job_status` enum crossed with the stamps that move a job through
 * its life, driven through the real derivations, and the two sets are diffed.
 * An id no fixture reaches is a state nobody has proved reachable; an id the
 * matrix produces that the table lacks cannot exist (the compiler forbids it).
 *
 * PROOF THIS GUARD CAN FAIL (npm run vacuity). Each mutation restores a state
 * the app has actually been in or was one edit away from, and none is
 * satisfiable by a comment:
 *   1. Collapsing the poster's four eyebrow overrides back onto the bucket is
 *      exactly the dishonesty the owner's brief forbids — "Needs you · Your
 *      Helpr is on the way", asking a poster for something they cannot give.
 *   2. A longer sentence is the width class that shipped the 12px primary: a
 *      string nobody measured against the row it lives in.
 *   3. Dropping `flex-wrap` is the difference between two lines and a clipped
 *      one at 320 on the escalated dispute.
 *   4. Un-gating the strip on an expanded card puts it directly above the full
 *      tracker saying the same thing twice.
 *
 * @mutate src/components/job-card/jobStatusLine.ts | on_the_way: { detail: "Your Helpr is on the way", eyebrow: BUCKET_LABEL.waiting, tone: "them" }, | on_the_way: { detail: "Your Helpr is on the way" },
 * @mutate src/components/job-card/jobStatusLine.ts | confirm_arrival: { detail: "Confirm they arrived so they can start", eyebrow: BUCKET_LABEL.needs_you, tone: "you" }, | confirm_arrival: { detail: "Confirm they have arrived at the job so they can start the work", eyebrow: BUCKET_LABEL.needs_you, tone: "you" },
 * @mutate src/components/job-card/JobStatusStrip.tsx | className={variant === "line" ? "flex items-center gap-1.5 flex-wrap" : "px-4 py-2 flex items-center gap-1.5 flex-wrap"} | className={variant === "line" ? "flex items-center gap-1.5 flex-nowrap" : "px-4 py-2 flex items-center gap-1.5 flex-nowrap"}
 * @mutate src/pages/posts/PostedJobCard.tsx | status={isExpanded ? null : (\n                <PosterStatusStrip | status={false ? null : (\n                <PosterStatusStrip
 * @mutate src/components/job-card/jobStatusLine.ts | return "done_both_open";\n      }\n      return payoutNotSettled(job) ? "done_payout_pending" : "done_paid"; | return "done_both_open";\n      }\n      return "done_paid";
 * @mutate src/pages/jobs/AppliedJobCard.tsx | reviewed={isFullyDone} tracking={initialTracking} progress={faceProgress} | reviewed={isFullyDone} progress={faceProgress}
 * @mutate src/lib/completedAndRefunded.ts | return job.status === "completed" && job.payment_status === "refunded"; | return false;
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(),
  hapticImpactForce: vi.fn(),
}));
vi.mock("@/components/PhotoProof", () => ({
  PhotoProofGroup: () => null,
  PhotoProofDialog: () => null,
  PhotoProofRequirementNote: () => null,
  PhotoProofCaptureChip: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
/* PARTIAL: only the COMPONENT is stubbed (it opens a realtime channel and
   queries). Its pure exports stay real — `ActiveJobSection` picks its step rung
   with `deriveCurrentStatusIdx`, and a constant there would decide the very
   thing these cases exercise. */
vi.mock("@/components/JobTracking", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/JobTracking")>()),
  JobTracking: () => <div data-testid="tracker" />,
}));
vi.mock("@/components/JobConfirmation", () => ({
  JobConfirmation: () => null,
  helperDayOfConfirmation: () => true,
}));
vi.mock("@/components/GroupJobHelpers", () => ({ GroupJobHelpers: () => null }));
vi.mock("@/pages/posts/SeriesStrip", () => ({ SeriesStrip: () => null }));
vi.mock("@/components/job-card/JobCountdown", () => ({ JobCountdown: () => null }));
vi.mock("@/pages/jobs/JobPetCareSheet", () => ({ JobPetCareSheet: () => null }));
vi.mock("@/components/job-card/useHighlightPulse", () => ({ useHighlightPulse: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));

function makeSupabase() {
  const result = { data: null, error: null };
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "neq", "in", "order", "limit", "insert", "update", "upsert", "delete", "gte", "lte", "is", "not", "filter"]) {
    chain[m] = vi.fn(() => chain);
  }
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.maybeSingle = vi.fn(() => Promise.resolve(result));
  chain.then = (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res);
  return {
    supabase: {
      ...chain,
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() })),
      removeChannel: vi.fn(),
      rpc: vi.fn(() => Promise.resolve(result)),
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })) },
    },
  };
}
vi.mock("@/integrations/supabase/client", () => makeSupabase());

import {
  HELPER_WAIT,
  HELPER_WAIT_IDS,
  POSTER_WAIT,
  POSTER_WAIT_IDS,
  deriveHelperWait,
  derivePosterWait,
  helperStatusLine,
  posterStatusLine,
  type HelperWait,
  type PosterWait,
} from "@/components/job-card/jobStatusLine";
import { appliedActivityBucket, postedActivityBucket } from "@/components/job-card/activityFilters";
import { JobStatusStrip } from "@/components/job-card/JobStatusStrip";
import { AppliedJobCard } from "@/pages/jobs/AppliedJobCard";
import { deriveAppliedJobCardState } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";
import { helperProgress } from "@/pages/jobs/appliedJobCard/steps/helperProgress";
import type { TrackingData } from "@/components/JobTracking";
import { PostedJobCard } from "@/pages/posts/PostedJobCard";
import { glyphPx } from "./jobStepRowCases";
import { Constants } from "@/integrations/supabase/types";
import { pinJobClock } from "@/test/helpers/pinJobClock";

pinJobClock();

beforeAll(() => {
  Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

/* ═════════════════════════════ THE ARITHMETIC ════════════════════════════
 *
 * The strip's content box is the card's `px-4` box — the SAME box
 * `[data-job-step-row]` occupies, measured on prod on both engines
 * (src/test/jobStepRowWidthFloor.test.tsx): 212px at a 320 viewport, 262px at
 * 375. Laid out by JobStatusStrip as
 *
 *     icon(12) + gap(6) + EYEBROW + gap(6) + detail
 *
 * so one line has 212 − 12 − 6 = 194px at 320 and 262 − 12 − 6 = 244px at 375.
 *
 * TWO CONTRACTS, and the second is the one the owner's brief states:
 *   A. NEVER A THIRD LINE — each half alone is ≤194px, so the worst the strip
 *      can do at 320 is eyebrow on one line, detail on the next.
 *   B. ONE LINE AT 375 — eyebrow + 6 + detail ≤ 244px, on every state.
 *
 * jsdom lays nothing out and resolves no font, so widths come from the same
 * coarse glyph model `jobStepRowCases` already states for 11px label type,
 * imported rather than re-transcribed. The eyebrow is 10px uppercase with
 * 0.18em tracking, so its per-glyph advance is the 11px model scaled by 10/11
 * plus 1.8px of letter-spacing.
 */
const CARD_INNER_PX: Record<string, number> = { "320": 212, "375": 262 };
const ICON_PX = 12;
const GAP_PX = 6;
const lineBudget = (viewport: string) => CARD_INNER_PX[viewport] - ICON_PX - GAP_PX;

const detailPx = (s: string) => [...s].reduce((a, ch) => a + glyphPx(ch), 0);
const eyebrowPx = (s: string) =>
  [...s.toUpperCase()].reduce((a, ch) => a + (glyphPx(ch) * 10) / 11 + 1.8, 0);

/* ═══════════════════════════════ FIXTURES ═══════════════════════════════ */

const HELPER = "helper-1";
const POSTER = "poster-1";
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
/* CENTRAL, never UTC — `toISOString().slice(0,10)` names the next Central day
   after 19:00 Pacific and produced seven false reds on 2026-09-19.
   src/test/jobDayFixtureTimezone.test.ts guards the whole class. */
const TOMORROW = jobLocalDateISO(1);
const TODAY = jobLocalDateISO(0);
const YESTERDAY = jobLocalDateISO(-1);

const baseJob = {
  id: "job-1",
  title: "Pressure wash the driveway",
  description: "Front driveway and the walk to the porch.",
  category: "cleaning",
  budget: 120,
  status: "open",
  customer_id: POSTER,
  helper_id: null,
  location: "1103 Center St, New Iberia, LA 70560",
  date_needed: TOMORROW,
  start_time: "09:00",
  payment_status: "escrow",
} as unknown as Job;

const job = (over: Record<string, unknown>) => ({ ...baseJob, ...over }) as unknown as Job;

/**
 * ONE FIXTURE PER STATE, keyed by the id it must produce.
 *
 * Typed `Record<PosterWait, …>`, so the day a state is added to the union and
 * nothing here reaches it, this object stops compiling — the inventory and its
 * coverage cannot drift apart by one being edited without the other.
 */
const POSTER_FIXTURES: Record<
  PosterWait,
  { job: Job; pending?: number; completion?: { tipped: boolean; reviewed: boolean } }
> = {
  in_review: { job: job({ status: "pending_approval" }) },
  applicants: { job: job({}), pending: 3 },
  listing_expired: { job: job({ expires_at: ago(2) }) },
  no_applicants: { job: job({ expires_at: ahead(48) }) },
  offer_out: { job: job({ direct_offer_status: "pending", offered_to_helper_id: HELPER }) },
  unconfirmed: { job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: null }) },
  confirmed: { job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(4), poster_confirmed_at: ago(1) }) },
  confirm_still_on: { job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(4) }) },
  on_the_way: {
    job: job({
      status: "in_progress", helper_id: HELPER, date_needed: TODAY,
      helper_confirmed_at: ago(20), helper_on_the_way_at: ago(1),
      poster_confirmed_arrival_at: ago(1), poster_confirmed_working_at: ago(1),
    }),
  },
  confirm_arrival: {
    job: job({
      status: "in_progress", helper_id: HELPER, date_needed: TODAY,
      helper_confirmed_at: ago(20), helper_on_the_way_at: ago(2), helper_arrived_at: ago(1),
    }),
  },
  working: {
    job: job({
      status: "in_progress", helper_id: HELPER, date_needed: TODAY,
      helper_confirmed_at: ago(20), helper_arrived_at: ago(2),
      poster_confirmed_arrival_at: ago(2), poster_confirmed_working_at: ago(1),
    }),
  },
  /* auto-start-due-jobs turned it in_progress at the start; nobody set out or arrived (A2-B12). */
  started_no_checkin: {
    job: job({ status: "in_progress", helper_id: HELPER, date_needed: TODAY, helper_confirmed_at: ago(20) }),
  },
  /* JWO-09 / JWO-10: the crew's own roster, once the surface read it (crewProgress.ts); crew_hired is a roster not read. */
  crew_hired: { job: job({ status: "accepted", helper_id: null, is_group_job: true }) },
  crew_unanswered: {
    job: job({ status: "accepted", helper_id: null, is_group_job: true, crew_progress: { hired: 2, accepted: 1, setOut: 0, arrived: 0 } }),
  },
  crew_not_out: {
    job: job({ status: "in_progress", helper_id: null, is_group_job: true, date_needed: TODAY, crew_progress: { hired: 2, accepted: 2, setOut: 0, arrived: 0 } }),
  },
  crew_on_the_way: {
    job: job({ status: "in_progress", helper_id: null, is_group_job: true, date_needed: TODAY, crew_progress: { hired: 2, accepted: 2, setOut: 1, arrived: 0 } }),
  },
  /* A crew's job row: helper_id null, the members live in group_job_helpers (JOBS-4). */
  crew_underway: {
    job: job({ status: "in_progress", helper_id: null, is_group_job: true, date_needed: TODAY }),
  },
  crew_overdue: {
    job: job({ status: "in_progress", helper_id: null, is_group_job: true, date_needed: YESTERDAY }),
  },
  /* JOB-502: a member waits on the poster's Confirm arrived / Confirm work (the server's crew_poster_move_due). */
  crew_confirm: {
    job: job({ status: "in_progress", helper_id: null, is_group_job: true, date_needed: TODAY, crew_poster_move_due: true }),
  },
  approve: {
    job: job({
      status: "in_progress", helper_id: HELPER, date_needed: TODAY,
      helper_confirmed_at: ago(20), helper_completed_at: ago(1), poster_completed_at: null,
    }),
  },
  revision_out: {
    job: job({
      status: "revision_requested", helper_id: HELPER, date_needed: TODAY,
      helper_completed_at: ago(6), revision_requested_at: ago(3),
    }),
  },
  revision_fixed: {
    job: job({
      status: "revision_requested", helper_id: HELPER, date_needed: TODAY,
      revision_requested_at: ago(6), helper_completed_at: ago(1), poster_completed_at: ago(9),
      revision_completed_at: ago(1),
    }),
  },
  stalled: {
    // in_progress, both vouches in, nobody ever marked it done, and the job's
    // day is long gone — `completionStalled`'s own window.
    job: job({
      status: "in_progress", helper_id: HELPER, date_needed: jobLocalDateISO(-4),
      start_time: "09:00", helper_confirmed_at: ago(120), helper_arrived_at: ago(100),
      poster_confirmed_arrival_at: ago(100), poster_confirmed_working_at: ago(99),
    }),
  },
  /* The day passed: one fixture per step the job is stuck before. */
  overdue_unhired: { job: job({ status: "open", date_needed: YESTERDAY }) },
  overdue_unconfirmed: {
    job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: null, date_needed: YESTERDAY }),
  },
  overdue_not_started: {
    job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(48), date_needed: YESTERDAY }),
  },
  overdue_not_arrived: {
    job: job({
      status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(48),
      helper_on_the_way_at: ago(30), date_needed: YESTERDAY,
    }),
  },
  overdue_no_show: {
    job: job({ status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), date_needed: YESTERDAY }),
  },
  /* A multi-day job: its day has passed but its scheduled end has not, so it
     is not yet `stalled` (which is the same situation 2h after the end). */
  overdue_unfinished: {
    job: job({
      status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), date_needed: YESTERDAY,
      estimated_hours: 72,
      helper_arrived_at: ago(30), poster_confirmed_arrival_at: ago(30), poster_confirmed_working_at: ago(29),
    }),
  },
  dispute: { job: job({ status: "disputed", helper_id: HELPER, dispute_status: "open" }) },
  dispute_escalated: { job: job({ status: "disputed", helper_id: HELPER, dispute_status: "escalated" }) },
  /* Q360: the bank took the money back from a job that finished and paid out;
     jobs.status still says 'completed'. */
  bank_dispute: { job: job({ status: "completed", helper_id: HELPER, payment_status: "chargeback" }) },
  /* Q360: a declined card on a job still open (the webhook's only precondition). */
  payment_failed: { job: job({ payment_status: "failed", stripe_session_id: "cs_1" }) },
  /* Q344: decided (job completed, dispute_status 'resolved') but the split has
     not moved the money. The flag is what the card attaches from the dispute row. */
  dispute_settling: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "escrow", dispute_status: "resolved", dispute_settling: true }),
    completion: { tipped: true, reviewed: true },
  },
  /* Q451: approved but the transfer hasn't settled yet — still `payout_pending`,
     not `released`. Same completion meta as done_paid; only payment_status
     differs, which is exactly the column the fix reads. */
  done_payout_pending: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "payout_pending" }),
    completion: { tipped: true, reviewed: true },
  },
  /* JOB-457: the Helpr says a Helpr Guarantee fix is done; the poster's answer-by is still ahead. */
  guarantee_check: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "payout_pending",
      open_guarantee: { job_id: "job-1", status: "fixed", helpr_answer_by: ago(30), poster_answer_by: ago(-30), fix_date: YESTERDAY } }),
  },
  /* JOB-468: the poster asked for money back and the Helpr has not answered yet. */
  refund_waiting: {
    job: job({ status: "in_progress", helper_id: HELPER, payment_status: "escrow", helper_arrived_at: ago(3),
      open_refund_request: { job_id: "job-1", amount_cents: 2000, refund_scope: "part", answer_by: ago(-20) } }),
  },
  /* W-RESCHED: the Helpr asked to move the job; the poster has not answered. */
  new_time_asked: { job: job({ status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(2), date_needed: TOMORROW, schedule_change_asked_of_me: true }) },
  /* Q757(2): a full refund closed the payout to 'refunded'. Loose ends open
     on purpose: the refund line wins over them. */
  done_refunded: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "refunded" }),
    completion: { tipped: false, reviewed: false },
  },
  done_paid: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "released" }),
    completion: { tipped: true, reviewed: true },
  },
  /* The three loose-end finishes. Same JOB as done_paid — what separates them is
     the completion meta the card passes in, not anything on the row, so these
     fixtures are deliberately identical and the `completion` argument is what
     the cases below vary. */
  done_tip_open: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "released", poster_completed_at: ago(4) }),
    completion: { tipped: false, reviewed: true },
  },
  done_review_open: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "released", poster_completed_at: ago(4) }),
    completion: { tipped: true, reviewed: false },
  },
  done_both_open: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "released", poster_completed_at: ago(4) }),
    completion: { tipped: false, reviewed: false },
  },
  /* Not reviewed, finished 31 days ago: the review window (DH-003) has closed, only the tip is left. */
  done_tip_open_review_closed: {
    job: job({ status: "completed", helper_id: HELPER, payment_status: "released", poster_completed_at: ago(31 * 24) }),
    completion: { tipped: false, reviewed: false },
  },
  /* Owner 2026-10-25: a cancelled, refunded job marked into the poster's Done list. */
  done_marked: { job: job({ status: "cancelled", payment_status: "refunded", poster_marked_done_at: "2026-10-25T21:00:00Z" }) },
  cancelled: { job: job({ status: "cancelled" }) },
};

const makeApp = (over: Record<string, unknown>, jobOver: Record<string, unknown>) =>
  ({
    id: "app-1", job_id: "job-1", helper_id: HELPER, status: "accepted",
    posterName: "Pierre B.", created_at: ago(72),
    job: job(jobOver), ...over,
  }) as unknown as AppliedApp;

const HELPER_FIXTURES: Record<HelperWait, AppliedApp> = {
  job_gone: { id: "app-1", job_id: "job-1", helper_id: HELPER, status: "pending", job: null } as unknown as AppliedApp,
  not_selected: makeApp({ status: "rejected" }, { status: "accepted", helper_id: "someone-else" }),
  helper_cancelled: makeApp({ status: "rejected", closed_reason: "helper_cancelled" }, { status: "open", helper_id: null }),
  // Q2604: the poster withdrew the offer; the job reopened.
  offer_withdrawn: makeApp({ status: "rejected", closed_reason: "offer_withdrawn" }, { status: "open", helper_id: null }),
  reported_no_show: makeApp({ status: "rejected", closed_reason: "no_show" }, { status: "open", helper_id: null }),
  cancelled: makeApp({ status: "pending" }, { status: "cancelled" }),
  applied: makeApp({ status: "pending" }, { status: "open", expires_at: ahead(48) }),
  offer: makeApp({ status: "pending" }, { status: "open", direct_offer_status: "pending", offered_to_helper_id: HELPER }),
  offer_expired: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: null, response_deadline: ago(1) }),
  confirm_booking: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: null }),
  confirm_spot: makeApp({}, { status: "accepted", is_group_job: true, helper_confirmed_at: null }),
  confirmed: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(4), helper_dayof_confirmed_at: ago(1) }),
  confirm_day: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(4) }),
  today: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(4), date_needed: TODAY }),
  on_the_way: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_on_the_way_at: ago(1),
  }),
  /* Arrived, no before photo yet: the card's primary is "Take before photo". */
  before_photo: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_arrived_at: ago(1), proof_before_urls: [],
  }),
  working: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_arrived_at: ago(1), proof_before_urls: ["before.jpg"], proof_after_urls: ["after.jpg"],
  }),
  submitted: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_completed_at: ago(1), poster_completed_at: null,
  }),
  revision: makeApp({}, {
    status: "revision_requested", helper_id: HELPER, date_needed: TODAY,
    helper_completed_at: ago(6), revision_requested_at: ago(3),
  }),
  revision_sent: makeApp({}, {
    status: "revision_requested", helper_id: HELPER, date_needed: TODAY,
    revision_requested_at: ago(6), helper_completed_at: ago(1), revision_completed_at: ago(1),
  }),
  // Past the day, confirmed for the day, never set out: On my way is the face's button.
  overdue_not_started: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(48), helper_dayof_confirmed_at: ago(30), date_needed: YESTERDAY }),
  // Past the day without the day-before confirm: no button to name (owner 2026-10-23), the line says what happened.
  overdue_unconfirmed_day: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(48), date_needed: YESTERDAY }),
  overdue_not_arrived: makeApp({}, {
    status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(48), helper_on_the_way_at: ago(30), date_needed: YESTERDAY,
  }),
  overdue_unfinished: makeApp({}, {
    status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), helper_arrived_at: ago(30), date_needed: YESTERDAY,
    proof_before_urls: ["before.jpg"], proof_after_urls: ["after.jpg"],
  }),
  overdue_before_photo: makeApp({}, {
    status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), helper_arrived_at: ago(30), date_needed: YESTERDAY,
    proof_before_urls: [],
  }),
  /* The six states only the card's tracking row reaches (HELPER_TRACKING below). */
  start_working: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_arrived_at: ago(1), helper_arrival_verified_at: ago(1), proof_before_urls: ["before.jpg"],
  }),
  arrival_unconfirmed: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_arrived_at: ago(1), proof_before_urls: ["before.jpg"],
  }),
  after_photo: makeApp({}, {
    status: "in_progress", helper_id: HELPER, date_needed: TODAY,
    helper_confirmed_at: ago(20), helper_arrived_at: ago(1), helper_arrival_verified_at: ago(1),
    proof_before_urls: ["before.jpg"], proof_after_urls: [],
  }),
  overdue_start_working: makeApp({}, {
    status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), helper_arrived_at: ago(30), date_needed: YESTERDAY,
    helper_arrival_verified_at: ago(30), proof_before_urls: ["before.jpg"],
  }),
  overdue_arrival_unconfirmed: makeApp({}, {
    status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), helper_arrived_at: ago(30), date_needed: YESTERDAY,
    proof_before_urls: ["before.jpg"],
  }),
  overdue_after_photo: makeApp({}, {
    status: "in_progress", helper_id: HELPER, helper_confirmed_at: ago(48), helper_arrived_at: ago(30), date_needed: YESTERDAY,
    helper_arrival_verified_at: ago(30), proof_before_urls: ["before.jpg"], proof_after_urls: [],
  }),
  dispute: makeApp({}, { status: "disputed", helper_id: HELPER, dispute_status: "open" }),
  dispute_escalated: makeApp({}, { status: "disputed", helper_id: HELPER, dispute_status: "escalated" }),
  bank_dispute: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "chargeback" }),
  payment_failed: makeApp({ status: "pending" }, {
    status: "open", payment_status: "failed", direct_offer_status: "pending", offered_to_helper_id: HELPER,
  }),
  dispute_settling: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "escrow", dispute_status: "resolved", dispute_settling: true }),
  /* Q451: the helper's half of done_payout_pending. */
  done_payout_pending: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "payout_pending" }),
  /* Q757(2): the helper's half of done_refunded. */
  done_refunded: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "refunded" }),
  done_paid: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "released" }),
  /* JOB-457: a Helpr Guarantee request waits on the Helpr's answer, then on the fix they picked a day for. */
  guarantee_answer: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "payout_pending",
    open_guarantee: { job_id: "job-1", status: "awaiting_helpr", helpr_answer_by: ago(-20), poster_answer_by: null, fix_date: null } }),
  guarantee_fix: makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "payout_pending",
    open_guarantee: { job_id: "job-1", status: "fix_scheduled", helpr_answer_by: ago(10), poster_answer_by: null, fix_date: "2026-12-30" } }),
  /* JOB-468: a refund request waits on the Helpr's answer. */
  refund_answer: makeApp({}, { status: "in_progress", helper_id: HELPER, payment_status: "escrow", helper_arrived_at: ago(3),
    open_refund_request: { job_id: "job-1", amount_cents: 2000, refund_scope: "part", answer_by: ago(-20) } }),
  /* W-RESCHED: the poster asked to move the job; the Helpr has not answered. */
  new_time_asked: makeApp({}, { status: "accepted", helper_id: HELPER, helper_confirmed_at: ago(2), date_needed: TOMORROW, schedule_change_asked_of_me: true }),
};

/* The `job_tracking.status` each tracking-dependent fixture's card holds.
   (Mount wiring: "every collapsed state draws exactly one strip" renders the
   real AppliedJobCard with it, so a card that stops passing it to the strip
   reads after_photo's job as start_working and fails.) The
   jobs row alone cannot say whether work began; AppliedJobCard passes the
   list's tracking row to HelperCollapsedStrip (helperProgress). A fixture
   not listed here has no tracking row, as on a list that holds none. */
const HELPER_TRACKING: Partial<Record<HelperWait, string>> = {
  working: "working",
  overdue_unfinished: "working",
  start_working: "arrived",
  arrival_unconfirmed: "arrived",
  after_photo: "working",
  overdue_start_working: "arrived",
  overdue_arrival_unconfirmed: "arrived",
  overdue_after_photo: "working",
};
const trackingOf = (id: HelperWait): TrackingData | null => {
  const status = HELPER_TRACKING[id];
  return status ? { id: "t-1", status, latitude: null, longitude: null, eta_minutes: null, updated_at: ago(1) } : null;
};
/** The progress the collapsed strip derives from that row (null row = job-row evidence only). */
const progressOf = (id: HelperWait) => {
  const j = HELPER_FIXTURES[id].job;
  return j ? { workUnderway: helperProgress(j, trackingOf(id)?.status).workUnderway } : undefined;
};

/* ═══════════════════════════ 1 — THE INVENTORY ══════════════════════════ */

describe("every state a collapsed card can be in has a sentence", () => {
  it("there ARE states to cover — inventory floor", () => {
    // Without this, every assertion below is trivially true of an empty table.
    expect(POSTER_WAIT_IDS.length, "the poster's table is empty").toBeGreaterThanOrEqual(20);
    expect(HELPER_WAIT_IDS.length, "the helper's table is empty").toBeGreaterThanOrEqual(16);
  });

  it("Posts: the fixtures REACH every id in the table — nothing unproven", () => {
    const reached = new Set(
      POSTER_WAIT_IDS.map((id) =>
        derivePosterWait(
          POSTER_FIXTURES[id].job,
          POSTER_FIXTURES[id].pending ?? 0,
          undefined,
          POSTER_FIXTURES[id].completion,
        ),
      ),
    );
    const missing = POSTER_WAIT_IDS.filter((id) => !reached.has(id));
    expect(
      missing,
      `no fixture produces these poster states, so their sentences are unproven: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("Posts: each fixture produces the id it is filed under", () => {
    for (const id of POSTER_WAIT_IDS) {
      const f = POSTER_FIXTURES[id];
      expect(
        derivePosterWait(f.job, f.pending ?? 0, undefined, f.completion),
        `the ${id} fixture no longer derives ${id}`,
      ).toBe(id);
    }
  });

  it("Jobs: the fixtures REACH every id in the table", () => {
    const reached = new Set(HELPER_WAIT_IDS.map((id) => deriveHelperWait(HELPER_FIXTURES[id], progressOf(id))));
    const missing = HELPER_WAIT_IDS.filter((id) => !reached.has(id));
    expect(missing, `unproven helper states: ${missing.join(", ")}`).toEqual([]);
  });

  it("Jobs: each fixture produces the id it is filed under", () => {
    for (const id of HELPER_WAIT_IDS) {
      expect(deriveHelperWait(HELPER_FIXTURES[id], progressOf(id)), `the ${id} fixture no longer derives ${id}`).toBe(id);
    }
  });

  it("no sentence is blank, on either side", () => {
    for (const [id, copy] of Object.entries({ ...POSTER_WAIT, ...HELPER_WAIT })) {
      expect(copy.detail.trim().length, `${id} has no sentence`).toBeGreaterThan(3);
    }
  });

  it("every job_status the DB can hold is exercised by the matrix", () => {
    // DERIVED, not transcribed. This used to be an eight-entry array with a
    // comment above it claiming the states "come from the enum" — they did
    // not, and `literalRegistryGuard` / `jobStatusExhaustive` both caught the
    // lie the moment this file landed. A hand-kept copy of a database-owned
    // set cannot fail when the database gains a ninth status: the list and
    // the oracle would be the same object.
    const STATUSES: readonly string[] = Constants.public.Enums.job_status;
    const posterStatuses = new Set(POSTER_WAIT_IDS.map((id) => POSTER_FIXTURES[id].job.status as string));
    const helperStatuses = new Set(
      HELPER_WAIT_IDS.map((id) => HELPER_FIXTURES[id].job?.status as string).filter(Boolean),
    );
    for (const s of STATUSES) {
      expect(posterStatuses.has(s), `no poster fixture is in status ${s}`).toBe(true);
    }
    // The helper never sees `pending_approval` (an unapproved post is not in
    // anyone's feed), so its fixture is the poster's alone; every other status
    // must be on both sides.
    for (const s of STATUSES.filter((x) => x !== "pending_approval")) {
      expect(helperStatuses.has(s), `no helper fixture is in status ${s}`).toBe(true);
    }
  });
});

/* ═══════════ 1B — PAYOUT PENDING IS NEVER CALLED PAID (Q451) ════════════
 *
 * Owner, 2026-09-27: "a completed job whose payout has not been sent yet
 * must read 'Done · payout pending' instead of 'Done · paid and closed' /
 * 'Paid out'. Once the payout is actually sent it keeps the existing paid
 * wording."
 *
 * `jobs.payment_status` reaching a `completed`, non-disputed job is one of
 * the values in the `jobs_payment_status_check` constraint
 * (supabase/migrations/20260824210000_r19_r20_latent_leaks_and_cancelling_status.sql):
 * unpaid, escrow, payout_pending, released, refunded, cancelled, abandoned,
 * failed, chargeback, cancelling. `released` is the only one of those that
 * means the transfer actually settled —
 * supabase/migrations/20260825053000_reviews_allow_payout_pending.sql's own
 * comment states approval sets `payout_pending` first and the row "only
 * becomes released when the payout actually settles, hours later". This
 * guard drives every OTHER value through the real derivations and asserts
 * neither side ever reports the paid state for it — the whole class Q451
 * named, not just the one `payout_pending` example.
 *
 * `chargeback` AND `failed` are excluded from the loop below: both are
 * intercepted earlier, by `problemWait(job)` (Q360's `bank_dispute` /
 * `payment_failed` states), before `case "completed":` is ever reached — a
 * `completed` job with either status never derives `done_paid` today, and
 * never could, so looping them here would assert a code path this guard
 * cannot exercise rather than a gap in the Q451 fix itself. */
describe("a completed job whose payout has not settled is never called paid (Q451)", () => {
  /* 'refunded' is not here: its money went back to the card, so it has its
     own line (Q757(2), the case below). */
  const NOT_YET_SETTLED = [
    "unpaid", "escrow", "payout_pending",
    "cancelled", "abandoned", "cancelling",
  ] as const;

  it("Posts: no not-yet-settled status derives done_paid", () => {
    for (const payment_status of NOT_YET_SETTLED) {
      const id = derivePosterWait(
        job({ status: "completed", helper_id: HELPER, payment_status }),
        0,
        undefined,
        { tipped: true, reviewed: true },
      );
      expect(id, `payment_status "${payment_status}" derived "${id}"`).toBe("done_payout_pending");
    }
  });

  it("Jobs: no not-yet-settled status derives done_paid", () => {
    for (const payment_status of NOT_YET_SETTLED) {
      const id = deriveHelperWait(makeApp({}, { status: "completed", helper_id: HELPER, payment_status }));
      expect(id, `payment_status "${payment_status}" derived "${id}"`).toBe("done_payout_pending");
    }
  });

  it("a completed job whose payment was refunded says so, never 'payout pending' (Q757(2))", () => {
    const posterId = derivePosterWait(
      job({ status: "completed", helper_id: HELPER, payment_status: "refunded" }),
      0,
      undefined,
      { tipped: true, reviewed: true },
    );
    const helperId = deriveHelperWait(makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "refunded" }));
    expect(posterId).toBe("done_refunded");
    expect(helperId).toBe("done_refunded");
    expect(POSTER_WAIT[posterId].detail).toBe("Done · payment refunded");
    expect(HELPER_WAIT[helperId].detail).toBe("Done · payment refunded");
  });

  it("a settled payout keeps the existing paid wording, on both sides", () => {
    expect(
      derivePosterWait(
        job({ status: "completed", helper_id: HELPER, payment_status: "released" }),
        0,
        undefined,
        { tipped: true, reviewed: true },
      ),
    ).toBe("done_paid");
    expect(
      deriveHelperWait(makeApp({}, { status: "completed", helper_id: HELPER, payment_status: "released" })),
    ).toBe("done_paid");
  });
});

/* ═══════════════════ 2 — IT NAMES WHOSE MOVE IT IS ══════════════════════ */

describe("the sentence says whose move it is, and does not lie about it", () => {
  const OWED_BY_READER = new Set(["Needs You"]);

  it("Posts: no line claims the poster must act while the ball is elsewhere", () => {
    /* The four honesty cases — the ones where `postedActivityBucket` says
       Needs You and nothing is actually owed by the reader. Each is a reported
       disagreement with the bucket, not a copy preference. */
    for (const id of ["on_the_way", "working", "revision_out", "overdue_unfinished"] as PosterWait[]) {
      const f = POSTER_FIXTURES[id];
      const line = posterStatusLine(f.job, f.pending ?? 0, undefined, f.completion);
      expect(
        OWED_BY_READER.has(line.eyebrow),
        `${id} reads "${line.eyebrow} · ${line.detail}" — it is asking the poster for something ` +
          `only the Helpr can give`,
      ).toBe(false);
    }
  });

  it("Posts: the states that ARE the poster's move say so", () => {
    for (const id of ["confirm_arrival", "approve", "revision_fixed", "applicants"] as PosterWait[]) {
      const f = POSTER_FIXTURES[id];
      const line = posterStatusLine(f.job, f.pending ?? 0, undefined, f.completion);
      expect(line.eyebrow, `${id} does not tell the poster it is their move`).toBe("Needs You");
    }
  });

  it("Jobs: a Helpr who has already resubmitted is not told they still owe one", () => {
    const line = helperStatusLine(HELPER_FIXTURES.revision_sent);
    expect(OWED_BY_READER.has(line.eyebrow), `revision_sent reads "${line.eyebrow}"`).toBe(false);
  });

  it("the two sides say DIFFERENT things about the same job", () => {
    // One job, two readers. If these ever matched, the line would be about the
    // job's status rather than about whose move it is — which is the thing the
    // dots already did and the owner asked to replace.
    const submitted = posterStatusLine(POSTER_FIXTURES.approve.job);
    const theirs = helperStatusLine(HELPER_FIXTURES.submitted);
    expect(submitted.detail).not.toBe(theirs.detail);
    expect(submitted.eyebrow).toBe("Needs You");
    expect(theirs.eyebrow).toBe("Waiting");
  });

  it("a calendar word never sits over an owed tap — the future-dated in_progress job", () => {
    /* FINDING #5, pinned. Both bucketers lift only TODAY's work into Needs You
       (`jobIsLive`), so an `in_progress` job dated tomorrow — a Helpr who
       started early — buckets to Scheduled. Without the eyebrow overrides on
       `confirm_arrival` / `confirm_working` / the Helpr's `on_the_way` and
       `working`, the strip read "Scheduled · Confirm they arrived": a calm
       word over a tap the reader owes right now. */
    const early = job({
      status: "in_progress", helper_id: HELPER, date_needed: jobLocalDateISO(2),
      helper_confirmed_at: ago(20), helper_arrived_at: ago(1),
    });
    const line = posterStatusLine(early);
    expect(line.id).toBe("confirm_arrival");
    expect(
      line.eyebrow,
      `a job whose Helpr arrived early reads "${line.eyebrow} · ${line.detail}"`,
    ).toBe("Needs You");

    const theirs = helperStatusLine(makeApp({}, {
      status: "in_progress", helper_id: HELPER, date_needed: jobLocalDateISO(2),
      helper_confirmed_at: ago(20), helper_arrived_at: ago(1), proof_before_urls: ["before.jpg"],
    }));
    expect(theirs.id).toBe("working");
    expect(theirs.eyebrow, `the Helpr mid-job reads "${theirs.eyebrow} · ${theirs.detail}"`).toBe("Needs You");
    // Arrived early with the before photo still owed: the same Needs You over the photo step.
    const photo = helperStatusLine(makeApp({}, {
      status: "in_progress", helper_id: HELPER, date_needed: jobLocalDateISO(2),
      helper_confirmed_at: ago(20), helper_arrived_at: ago(1), proof_before_urls: [],
    }));
    expect(photo.id).toBe("before_photo");
    expect(photo.eyebrow).toBe("Needs You");
  });

  it("the owed CONFIRMATION is flagged, on both sides", () => {
    expect(posterStatusLine(POSTER_FIXTURES.confirm_arrival.job).owesConfirmation).toBe(true);
    expect(posterStatusLine(POSTER_FIXTURES.working.job).owesConfirmation).toBe(false);
    expect(helperStatusLine(HELPER_FIXTURES.confirm_booking).owesConfirmation).toBe(true);
  });
});

/* ═══════════════════════════ 3 — IT FITS ════════════════════════════════ */

describe("every sentence fits the collapsed card it sits in", () => {
  const lines = [
    ...POSTER_WAIT_IDS.map((id) => {
      const f = POSTER_FIXTURES[id];
      return { side: "Posts", ...posterStatusLine(f.job, f.pending ?? 0) };
    }),
    ...HELPER_WAIT_IDS.map((id) => ({ side: "Jobs", ...helperStatusLine(HELPER_FIXTURES[id], false, progressOf(id)) })),
  ];

  it("there are lines to measure — inventory floor", () => {
    expect(lines.length, "nothing was measured").toBeGreaterThanOrEqual(36);
  });

  it("NEVER A THIRD LINE at 320: each half alone fits the 194px line", () => {
    const budget = lineBudget("320");
    for (const l of lines) {
      expect(
        eyebrowPx(l.eyebrow),
        `${l.side}/${l.id}: the eyebrow "${l.eyebrow}" needs ${eyebrowPx(l.eyebrow).toFixed(1)}px ` +
          `of a ${budget}px line — it wraps on its own, so the strip is three lines deep`,
      ).toBeLessThanOrEqual(budget);
      expect(
        detailPx(l.detail),
        `${l.side}/${l.id}: "${l.detail}" needs ${detailPx(l.detail).toFixed(1)}px of a ${budget}px ` +
          `line. Shorten the sentence — do not shrink the type and do not clip it.`,
      ).toBeLessThanOrEqual(budget);
    }
  });

  /*
   * MEASURES WHAT IS RENDERED. The strip stopped drawing the eyebrow on
   * 2026-09-21 (owner: the left should carry the reason, not the tab's own
   * word), so a budget spending eyebrow + gap + detail was charging the line
   * for text that is not on screen — and it would have rejected honest copy for
   * the width of an invisible label. Icon(12) + gap(6) + detail is the layout.
   *
   * The eyebrow is still in the DATA and still asserted elsewhere in this file;
   * it is only no longer part of the geometry.
   */
  it("ONE LINE at 375: the detail fits the row left after the icon", () => {
    const budget = lineBudget("375");
    for (const l of lines) {
      // `lineBudget` has already taken the icon and the gap off the row.
      const need = detailPx(l.detail);
      expect(
        need,
        `${l.side}/${l.id}: "${l.detail}" needs ${need.toFixed(1)}px of a ${budget}px row at 375`,
      ).toBeLessThanOrEqual(budget);
    }
  });

  it("EVERY line now fits ONE line at 320 — nothing is allowed to wrap", () => {
    // It used to be 36 of 38, the two exceptions being "ADMIN REVIEWING ·
    // Payment on hold" at 210.3px against a 194px budget. Dropping the eyebrow
    // from the rendering took the uppercase label and its 0.18em tracking off
    // every line, and the allow-list emptied itself — so it is empty here
    // rather than carrying two entries nothing reaches. A NEW line that wraps
    // now fails outright, which is stricter than what this replaced.
    const budget = lineBudget("320");
    const twoLine = lines.filter((l) => detailPx(l.detail) > budget);
    expect(
      twoLine.map((l) => `${l.side}/${l.id}`).sort(),
      "a new sentence has been allowed to wrap at 320 without anyone deciding to let it",
    ).toEqual([]);
  });

  it("the strip is allowed to wrap — otherwise the two-line case is a clipped one", () => {
    render(<JobStatusStrip line={posterStatusLine(POSTER_FIXTURES.dispute_escalated.job)} />);
    const strip = document.querySelector("[data-job-status-strip]")!;
    expect(
      strip.classList.contains("flex-wrap"),
      "the strip is flex-nowrap: at 320 the escalated dispute cannot drop its detail to a " +
        "second line, so it squeezes or overflows instead",
    ).toBe(true);
  });
});

/* ══════════════════ 4 — THE STRIP ITSELF, RENDERED ══════════════════════ */

describe("the strip reads without colour, announces as one sentence, and is not a control", () => {
  function renderStrip(id: PosterWait) {
    document.body.innerHTML = "";
    const f = POSTER_FIXTURES[id];
    render(<JobStatusStrip line={posterStatusLine(f.job, f.pending ?? 0)} />);
    return document.querySelector<HTMLElement>("[data-job-status-strip]")!;
  }

  it("every tone carries an ICON and a WORD, not just a hue (WCAG 1.4.1)", () => {
    const seen = new Set<string>();
    for (const id of POSTER_WAIT_IDS) {
      const strip = renderStrip(id);
      seen.add(strip.dataset.jobStatusTone!);
      expect(strip.querySelector("svg"), `${id} draws no icon`).not.toBeNull();
      // At least one word: "Done" alone is the shortest since F106 dropped its repeated spoken eyebrow ("Done — Done").
      expect(strip.textContent?.trim().length, `${id} renders no words`).toBeGreaterThanOrEqual(4);
    }
    // More than one tone is actually in play, so "every tone" is not one tone.
    expect(seen.size, `only ${seen.size} tone(s) across the whole poster table`).toBeGreaterThanOrEqual(4);
  });

  // F106 (owner UI audit 11-09): Done cards read "Done — Done". A line that opens with its own eyebrow says it once.
  // @mutate src/components/job-card/JobStatusStrip.tsx |  && !saysEyebrow(line) && <span className="sr-only"> |  && <span className="sr-only">
  it("a Done card says Done once: no spoken eyebrow in front of a line that starts with it (F106)", () => {
    for (const id of ["done_marked", "done_paid", "done_payout_pending"] as const) {
      const strip = renderStrip(id as PosterWait);
      const text = (strip.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(text, id).toMatch(/^Done\b/);
      expect(text, id).not.toMatch(/Done\s*—\s*Done/);
      expect((text.match(/\bDone\b/g) ?? []).length, id).toBe(1);
    }
    // A line that does not open with its eyebrow still speaks it (Needs You — Confirm they arrived).
    expect(renderStrip("confirm_arrival").textContent).toContain("Needs You");
  });

  it("it announces as ONE sentence, with no duplicated sr-only copy", () => {
    const strip = renderStrip("confirm_arrival");
    expect(strip.textContent).toContain("Needs You");
    expect(strip.textContent).toContain("Confirm they arrived");
    // The old rail said "Job progress: step 5 of 8, Working". That aria-label
    // went with the dots, and nothing may have brought it back.
    expect(document.body.textContent).not.toMatch(/Job progress: step/);
    // One rendering of each half — a duplicated sr-only copy makes a screen
    // reader say the line twice.
    expect(strip.textContent!.match(/Confirm they arrived/g)).toHaveLength(1);
  });

  it("it is not a control — the card's own expand gesture is underneath", () => {
    const strip = renderStrip("confirm_arrival");
    expect(strip.querySelectorAll("button, a[href]")).toHaveLength(0);
  });

  it("the dispute keeps its own words, its own tone and its own hook", () => {
    const open = renderStrip("dispute");
    expect(open.textContent).toContain("Dispute open");
    expect(open.textContent).toContain("Payment on hold");
    expect(open.dataset.jobStatusTone).toBe("alarm");
    expect(open.hasAttribute("data-dispute-open-badge")).toBe(true);
    const esc = renderStrip("dispute_escalated");
    expect(esc.textContent).toContain("In review");
  });
});

/* ════════════════ 5 — THE CARDS ACTUALLY MOUNT IT ══════════════════════ */

function wrap(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const noop = () => {};

function renderPosted(
  j: Job,
  expanded: boolean,
  pending = 0,
  /* The loose-end states are only distinguishable with this, so the render
     test has to hand the card what the real page hands it. */
  completion?: { tipped: boolean; reviewed: boolean },
) {
  document.body.innerHTML = "";
  return wrap(
    <PostedJobCard
      job={j}
      applicantCounts={{}}
      pendingApplicantCounts={{ [j.id]: pending }}
      expandedJobIds={new Set(expanded ? [j.id] : [])}
      toggleExpandedJobId={noop}
      helperNames={{ [HELPER]: "Hallie H." }}
      helperAvatars={{ [HELPER]: null }}
      completedJobMeta={completion ? { [j.id]: completion } : {}}
      userId={POSTER}
      onBoost={noop} onEdit={noop} onCancel={noop} onComplete={noop} completingJobId={null}
      onNoShow={noop} onTip={noop} onReview={noop} onDispute={noop} onReport={noop}
      onViewDispute={noop} onConfirmArrival={noop} confirmingArrivalJobId={null}
      onConfirmWorking={noop} confirmingWorkingJobId={null}
      onLoadApplications={noop} onLoadInlineApplicants={noop}
      inlineApplicants={{}} loadingApplicants={{}} applicantErrors={{}}
      onActionComplete={noop}
    />,
  );
}

function renderApplied(app: AppliedApp, expanded: boolean, initialTracking?: TrackingData | null) {
  document.body.innerHTML = "";
  return wrap(
    <AppliedJobCard
      app={app}
      expandedJobIds={new Set(expanded ? [app.job_id] : [])}
      toggleExpandedJobId={noop}
      helperReviewedJobIds={new Set()}
      userId={HELPER}
      initialTracking={initialTracking}
      onHelperResponse={noop} respondingHelperAppId={null}
      onComplete={noop} completingJobId={null}
      onResolveRevision={noop} onHelperReview={noop}
      onDispute={noop} onViewDispute={noop} onRefresh={noop}
      disputeResponse="" setDisputeResponse={noop}
      respondingJobId={null} setRespondingJobId={noop}
      submittingResponse={false} setSubmittingResponse={noop}
      withdrawingAppId={null} setWithdrawTarget={noop}
      uploadingAttachment={null} editingMessageAppId={null}
      setEditingMessageAppId={noop} editMessageText="" setEditMessageText={noop}
      savingMessage={false} handleSaveMessage={noop}
      handleAddAttachment={noop} handleRemoveAttachment={noop}
    />,
  );
}

const strip = () => document.querySelector<HTMLElement>("[data-job-status-strip]");

describe("BOTH cards mount it, collapsed only", () => {
  it("Posts: every collapsed state draws exactly one strip, saying its own line", () => {
    for (const id of POSTER_WAIT_IDS) {
      const f = POSTER_FIXTURES[id];
      renderPosted(f.job, false, f.pending ?? 0, f.completion);
      const els = document.querySelectorAll("[data-job-status-strip]");
      expect(els, `Posts/${id}: ${els.length} strips on one collapsed card`).toHaveLength(1);
      expect((els[0] as HTMLElement).dataset.jobStatusStrip, `Posts/${id}`).toBe(id);
    }
  });

  it("Posts: expanded, the strip is gone — the body says all of it below", () => {
    renderPosted(POSTER_FIXTURES.confirm_arrival.job, true);
    expect(strip(), "the strip is on an expanded card, directly above a tracker saying the same thing").toBeNull();
  });

  it("Jobs: every collapsed state draws exactly one strip", () => {
    for (const id of HELPER_WAIT_IDS) {
      // The three terminal states render the MINIMAL card, which states the
      // same outcome in prose (`describeCancellation`, which also says WHO) —
      // a recorded decision, not a gap. Everything else wears a strip.
      //
      // An OFFER card draws no strip either (owner, 2026-10-05: the strip
      // repeated the answer-by clock and "Confirm you'll be there" under
      // OfferedActions, which is on the collapsed card and says both).
      const minimal = id === "not_selected" || id === "helper_cancelled" || id === "offer_withdrawn" || id === "reported_no_show" || id === "cancelled" || id === "job_gone";
      const app = HELPER_FIXTURES[id];
      const offerCard = !minimal && !!app.job && deriveAppliedJobCardState(app, app.job, new Set(), new Set()).isOffered;
      renderApplied(app, false, trackingOf(id));
      const els = document.querySelectorAll("[data-job-status-strip]");
      expect(els, `Jobs/${id}: ${els.length} strips`).toHaveLength(minimal || offerCard ? 0 : 1);
      if (!minimal && !offerCard) expect((els[0] as HTMLElement).dataset.jobStatusStrip, `Jobs/${id}`).toBe(id);
    }
  });

  it("Jobs: expanded, the strip is gone", () => {
    renderApplied(HELPER_FIXTURES.working, true);
    expect(strip()).toBeNull();
  });

  it("NO TRACKER ON ANY COLLAPSED CARD — contested included (owner's reversal)", () => {
    // "the live tracker should also be collapsed for disputes unless its
    // clicked to expand it" (owner, 2026-09-19), superseding that same
    // morning's un-gate for `disputed` / `revision_requested`.
    for (const id of ["dispute", "dispute_escalated", "revision_out", "revision_fixed"] as PosterWait[]) {
      renderPosted(POSTER_FIXTURES[id].job, false);
      expect(
        screen.queryByTestId("tracker"),
        `Posts/${id}: a collapsed card still mounts the tracker — and with it a realtime ` +
          `channel per row of the list`,
      ).toBeNull();
      expect(strip(), `Posts/${id}: no strip either, so the card says nothing at all`).not.toBeNull();
    }
    renderApplied(HELPER_FIXTURES.dispute, false);
    expect(screen.queryByTestId("tracker"), "Jobs/dispute: tracker on a collapsed card").toBeNull();
  });

  it("no compact dot rail survives anywhere", () => {
    renderPosted(POSTER_FIXTURES.working.job, false);
    expect(document.querySelector("[data-job-rail-compact]"), "the dots are back").toBeNull();
    renderApplied(HELPER_FIXTURES.working, false);
    expect(document.querySelector("[data-job-rail-compact]"), "the dots are back on My Jobs").toBeNull();
  });
});

/**
 * W-NEEDS / W-FIXNEEDS (walk 12-29): "You sent the fix. Waiting on E2E to check it" and a crew member's "With E2E for
 * approval" sat under NEEDS YOU and in its badge; a crew spot with 24 hours to answer sat under Active with no badge.
 * Every state both tables know: a line that waits on the OTHER person is never filed under Needs you, and a line that
 * asks THIS person is.
 * @mutate src/components/job-card/activityFilters.ts | if (jobStatus === "revision_requested") return workIsBackWithHelper(app.job) ? "needs_you" : "waiting"; | if (jobStatus === "revision_requested") return "needs_you";
 * @mutate src/components/job-card/activityFilters.ts | if (j.status === "revision_requested") return workIsBackWithHelper(j) ? "waiting" : "needs_you"; | if (j.status === "revision_requested") return "needs_you";
 * @mutate src/components/job-card/activityFilters.ts |   const app = asCrewMember(card); |   const app = card;
 */
describe("the group a card sits in says the same as its line", () => {
  // Exact both ways: a state that comes to agree leaves the list.
  // The day passed: the poster's to chase or close, whoever finishes it (jobIsOverdue). crew_not_out: the roster is read
  // by the card, after the list is grouped.
  // @two-way src/test/collapsedStatusSentence.test.tsx:expect(wrong).toEqual(POSTER_KNOWN);
  const POSTER_KNOWN = ["crew_not_out: you in waiting", "crew_overdue: them in needs_you", "overdue_unfinished: them in needs_you"];
  // Arrived, not confirmed: the line is the card's guess without its tracking row; the group is the arrival rule (item 10).
  // @two-way src/test/collapsedStatusSentence.test.tsx:expect(wrong).toEqual(HELPR_KNOWN);
  const HELPR_KNOWN = ["working: you in waiting", "arrival_unconfirmed: you in waiting"];
  it("poster: waiting on them is never Needs you, waiting on me always is", () => {
    const wrong = Object.entries(POSTER_FIXTURES).flatMap(([id, f]) => {
      const line = posterStatusLine(f.job, f.pending ?? 0, undefined, f.completion);
      const box = postedActivityBucket(f.job, f.pending ?? 0);
      return (line.tone === "them" && box === "needs_you") || (line.tone === "you" && box !== "needs_you") ? [`${id}: ${line.tone} in ${box}`] : [];
    });
    expect(wrong).toEqual(POSTER_KNOWN);
  });
  it("Helpr: the same", () => {
    const wrong = Object.entries(HELPER_FIXTURES).flatMap(([id, app]) => {
      const line = helperStatusLine(app);
      const box = appliedActivityBucket(app);
      return (line.tone === "them" && box === "needs_you") || (line.tone === "you" && box !== "needs_you") ? [`${id}: ${line.tone} in ${box}`] : [];
    });
    expect(wrong).toEqual(HELPR_KNOWN);
  });
  it("a crew member's card is filed by their own part (crew_slot)", () => {
    const none = { helper_confirmed_at: null, helper_on_the_way_at: null, helper_arrived_at: null, helper_arrival_verified_at: null, poster_confirmed_arrival_at: null, helper_completed_at: null };
    const on = (jobOver: Record<string, unknown>, slot: Record<string, unknown>) => makeApp({}, { is_group_job: true, helper_id: null, ...jobOver, crew_slot: { ...none, ...slot } });
    const done = on({ status: "in_progress" }, { helper_confirmed_at: ago(30), helper_on_the_way_at: ago(3), helper_arrived_at: ago(2), poster_confirmed_arrival_at: ago(2), helper_completed_at: ago(1) });
    expect(helperStatusLine(done).id).toBe("submitted");
    expect(appliedActivityBucket(done)).toBe("waiting");
    // @mutate src/components/job-card/activityFilters.ts | crew_report_about_me === false ? "waiting" : "needs_you" | crew_report_about_me === undefined ? "waiting" : "needs_you"
    const reported = (about: boolean | undefined) => appliedActivityBucket(on({ status: "disputed", crew_report_about_me: about }, { helper_confirmed_at: ago(30) }));
    expect([reported(false), reported(true), reported(undefined)]).toEqual(["waiting", "needs_you", "needs_you"]);
    const offered = on({ status: "accepted", date_needed: TOMORROW }, { response_deadline: ago(-20) });
    expect(helperStatusLine(offered).id).toBe("confirm_spot");
    expect(appliedActivityBucket(offered)).toBe("needs_you");
    expect(appliedActivityBucket(on({ status: "accepted", date_needed: jobLocalDateISO(5) }, { helper_confirmed_at: ago(1) }))).toBe("scheduled");
    expect(appliedActivityBucket(on({ status: "in_progress" }, { helper_confirmed_at: ago(30), helper_on_the_way_at: ago(1) }))).toBe("needs_you");
  });
});

