/**
 * JOB-578 (audit 12-21): the hire and pay stages the job preview left out, kept beside jobPreviewSamples.ts (which
 * was near its size cap). Each builder returns what its stage changes; previewSample lays it over the open job.
 *
 * The ID and payout moments are drawn from the VIEWER'S OWN profile and two switches, neither of which is sample
 * data on the live app. So a stage can say what that profile reads as (`ownProfile`, laid over the admin's real row
 * in the preview's answer only) and which of the two stores must be on (`stores`, put back when the stage is left).
 */
import type { PreviewSample } from "./jobPreviewSamples";

export type HireStage = "poster_id_before_offer" | "helpr_finish_accepting" | "confirm_window_open" | "reschedule_asked" | "paid_payout_on_way";

type Job = PreviewSample["job"];

interface HireStageCtx {
  stage: HireStage;
  viewer: PreviewSample["viewer"];
  jobId: string;
  posterId: string;
  helprId: string;
  crewmateId: string;
  /** Hired and accepted (status, helper_id, helper_confirmed_at). */
  hired: Partial<Job>;
  today: Partial<Job>;
  bothIn: Partial<Job>;
  ago: (min: number) => string;
  /** YYYY-MM-DD, `days` from the preview's today. */
  dayFromNow: (days: number) => string;
}

export interface HireStagePart {
  job: Partial<Job>;
  applications: PreviewSample["applications"];
  candidates?: PreviewSample["candidates"];
  trackingStatus?: string;
  pendingOffer?: PreviewSample["pendingOffer"];
  offeredTo?: string;
  tables?: Record<string, unknown[]>;
  switchesOn?: string[];
  ownProfile?: PreviewSample["ownProfile"];
  stores?: PreviewSample["stores"];
  draws?: PreviewSample["draws"];
}

export function hireStage(c: HireStageCtx): HireStagePart {
  const accepted = { status: "accepted", closed_reason: null, helper_id: c.helprId };
  switch (c.stage) {
    case "poster_id_before_offer":
      // Owner 11-20: the poster's one ID check is at the offer. An open job with applicants, seen by a poster who has
      // not done it: "Book now" says so first (posterIdAtOffer.ts).
      return {
        job: {},
        applications: [
          { status: "pending", closed_reason: null, helper_id: c.crewmateId },
          { status: "pending", closed_reason: null, helper_id: "00000000-0000-4000-a000-000000000004" },
        ],
        candidates: [
          { helper_id: c.helprId, display_name: "Eli R.", avatar_url: null, jobs_done: 14, rating: 4.9, review_count: 11 },
          { helper_id: c.crewmateId, display_name: "Maya T.", avatar_url: null, jobs_done: 6, rating: 4.8, review_count: 5 },
        ],
        switchesOn: ["instant_book", "identity_check"],
        ownProfile: c.viewer === "poster" ? { idv_status: null, is_seed: false } : null,
        stores: ["identity_check"],
      };
    case "helpr_finish_accepting":
      // The Helpr tapped Accept with no ID check or bank yet: the offer is kept (job_accept_pending) while they finish.
      return {
        job: { helper_id: c.helprId, status: "accepted", direct_offer_status: "pending" },
        applications: [accepted],
        pendingOffer: { id: c.jobId, instant_decline_until: null },
        offeredTo: c.helprId,
        tables: { job_accept_pending: [{ job_id: c.jobId }] },
        switchesOn: ["identity_check"],
        ownProfile: c.viewer === "helpr"
          ? { idv_status: null, is_seed: false, stripe_account_id: null, stripe_onboarding_complete: false, stripe_payouts_enabled: false }
          : null,
        stores: ["identity_check"],
      };
    case "confirm_window_open":
      // Tomorrow's job, hired days ago, neither side has tapped its day-before confirm.
      return {
        job: { ...c.hired, helper_confirmed_at: c.ago(3 * 1440), date_needed: c.dayFromNow(1) },
        applications: [accepted],
      };
    case "reschedule_asked": {
      // The other side asked for a new day; this side answers. The ask is drawn on the card, on both sides.
      const asker = c.viewer === "poster" ? c.helprId : c.posterId;
      return {
        job: { ...c.hired, schedule_change_asked_of_me: true } as Partial<Job>,
        applications: [accepted],
        tables: {
          job_schedule_change_requests: [{
            id: "00000000-0000-4000-d000-000000000004", job_id: c.jobId, requested_by: asker,
            responder_id: c.viewer === "poster" ? c.posterId : c.helprId,
            old_date: c.dayFromNow(3), old_start_time: "09:00", new_date: c.dayFromNow(4), new_start_time: "13:00",
            status: "pending", expires_at: c.ago(-24 * 60), created_at: c.ago(20),
          }],
        },
        draws: c.viewer === "helpr" ? "helpr_working_card" : "poster_booked_card",
      };
    }
    case "paid_payout_on_way":
      // Approved, and the pay has left for the Helpr's bank (a payout_transfers row): "$X on its way".
      return {
        job: {
          ...c.hired, ...c.today, ...c.bothIn, status: "completed", payment_status: "released",
          helper_on_the_way_at: c.ago(3 * 1440 + 240), helper_arrived_at: c.ago(3 * 1440 + 210), poster_confirmed_arrival_at: c.ago(3 * 1440 + 208),
          poster_confirmed_working_at: c.ago(3 * 1440 + 205), date_needed: c.dayFromNow(-3), helper_completed_at: c.ago(3 * 1440 + 60),
          poster_completed_at: c.ago(3 * 1440), completed_at: c.ago(3 * 1440), payout_scheduled_at: c.ago(2 * 1440),
        },
        applications: [accepted],
        trackingStatus: "completed",
        tables: { payout_transfers: [{ job_id: c.jobId, helper_id: c.helprId, amount_cents: 10730, paid_at: c.ago(60), created_at: c.ago(60) }] },
        ownProfile: c.viewer === "helpr" ? { idv_status: "verified", stripe_account_id: "acct_preview", stripe_onboarding_complete: true, stripe_payouts_enabled: true } : null,
      };
  }
}
