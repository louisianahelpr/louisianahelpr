import { supabase } from "@/integrations/supabase/client";
import { withCardHoldCapture } from "@/lib/cardHoldCapture";
import { identityRefusal, openIdentityCheck } from "@/lib/identityCheck";
import { arrivalVerdictFromRpc, type ArrivalVerdict } from "@/lib/arrivalGate";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { doneFloorStart } from "@/lib/doneFloor";
import type { AcceptMissing } from "@/lib/awardGate";
import { applicationStatusLabel } from "@/lib/statusLabels";
import { jobStartDateTime } from "@/lib/dateUtils";
import { JOB_TIMEZONE } from "@/lib/jobDate";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { ON_MY_WAY_LEAD_MS } from "@/lib/onMyWayWindow";
import { APPROVAL_WINDOW_HOURS } from "../../supabase/functions/_shared/escrowTiming";

/**
 * A CREW MEMBER'S OWN LIFECYCLE (Q1382, owner 2026-10-05: group jobs ON at
 * launch).
 *
 * A crew has no lead (Q407). Each member's confirm / on-the-way / arrival /
 * done lives on their OWN roster row (`group_job_helpers`, 20260919192559),
 * stamped only by these definer RPCs (the row's lifecycle columns are
 * server-owned: `enforce_group_member_lifecycle_server_owned`). The job's own
 * scalar stamps belong to nobody on a crew, so a member's card must read its
 * step from the roster row, never from `jobs.helper_*`.
 *
 * Before this module no client called any of the five lifecycle RPCs below, so
 * a crew could be hired and then never worked or completed (Q1382). Guard:
 * src/test/crewLifecycleRpcsHaveCallers.test.ts.
 *
 * Every wrapper THROWS a CrewActionError on a refusal and on a body that does
 * not show the write landed: a null `error` from an RPC that answers with a
 * jsonb stamp is not proof of a write (CLAUDE.md, "a null error is not a
 * write").
 */

/** The roster columns a member's card and the poster's roster both read. */
export const CREW_SLOT_COLUMNS =
  "id, job_id, helper_id, status, helper_confirmed_at, helper_on_the_way_at, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, poster_confirmed_working_at, helper_completed_at, proof_before_urls, proof_after_urls, poster_confirmed_completion_at, response_deadline";

export interface CrewSlot {
  id: string;
  job_id: string;
  helper_id: string | null;
  status: string;
  helper_confirmed_at: string | null;
  helper_on_the_way_at: string | null;
  helper_arrived_at: string | null;
  helper_arrival_verified_at: string | null;
  poster_confirmed_arrival_at: string | null;
  poster_confirmed_working_at: string | null;
  helper_completed_at: string | null;
  proof_before_urls: string[] | null;
  proof_after_urls: string[] | null;
  /** JOBS-3: the poster confirmed this member's work (A3-33: the member's page says so). Optional for older fixtures. */
  poster_confirmed_completion_at?: string | null;
  /** JOB-504 (audit 12-03): when this member's spot offer runs out (accept_group_application stamps it here, never on
   *  jobs.response_deadline; expire_unanswered_offers closes the spot at it). Optional for older fixtures. */
  response_deadline?: string | null;
}

type StepStamps = Pick<
  CrewSlot,
  "helper_confirmed_at" | "helper_on_the_way_at" | "helper_arrived_at" | "poster_confirmed_arrival_at" | "helper_completed_at"
> & {
  /** JOB-494: the server measured this member at the job (GPS skips the poster's tap, owner 2026-10-08). Optional so a
   *  reader that did not select it falls back to the poster's tap, never past it. */
  helper_arrival_verified_at?: string | null;
};

/** JOB-494: this member's arrival counts (the poster confirmed it, or GPS verified it), the same rule as
 *  enforce_group_member_completion_gates: either one lets them finish their part. */
export function crewArrivalEstablished(slot: Pick<StepStamps, "helper_arrived_at" | "poster_confirmed_arrival_at" | "helper_arrival_verified_at">): boolean {
  return !!slot.helper_arrived_at && (!!slot.poster_confirmed_arrival_at || !!slot.helper_arrival_verified_at);
}

/**
 * Where ONE member is, read off their own row.
 *
 *   confirm          spot not confirmed yet (rpc_group_member_confirm)
 *   waiting_for_crew confirmed, but the crew is not full: the job is still
 *                    'open' and on-the-way / arrival refuse `job_not_active`
 *   set_out          confirmed, crew booked, not on the way yet
 *   arrive           on the way, not arrived
 *   awaiting_poster  arrived as a claim; the poster's per-member "Confirm they've arrived"
 *                    is the gate the server enforces before Done
 *   finish           arrival confirmed by the poster or verified by GPS (JOB-494):
 *                    photos, the 30-minute floor, then Done
 *   done             this member's part is marked done
 */
export type CrewMemberStep =
  | "confirm"
  | "waiting_for_crew"
  | "set_out"
  | "arrive"
  | "awaiting_poster"
  | "finish"
  | "done";

export function crewMemberStep(slot: StepStamps, jobStatus: string | null | undefined): CrewMemberStep {
  if (slot.helper_completed_at) return "done";
  if (!slot.helper_confirmed_at) return "confirm";
  if (slot.helper_arrived_at) return crewArrivalEstablished(slot) ? "finish" : "awaiting_poster";
  if (jobStatus === "open") return "waiting_for_crew";
  if (slot.helper_on_the_way_at) return "arrive";
  return "set_out";
}

/** The 30-minute floor the completion trigger measures from this member's own
 *  clock (`enforce_group_member_completion_gates`): minutes still to wait, 0 when open. */
export function crewMinutesUntilDone(
  slot: Pick<CrewSlot, "poster_confirmed_working_at" | "helper_arrived_at">,
  nowMs = Date.now(),
): number {
  const from = doneFloorStart(slot.poster_confirmed_working_at, slot.helper_arrived_at);
  if (!from) return 0;
  const left = Date.parse(from) + 30 * 60_000 - nowMs;
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

/**
 * The job AS THIS MEMBER LIVES IT: the job row with their own roster stamps in
 * place of the job's scalar ones (which belong to nobody on a crew). Lets the
 * shared single-Helpr readers (the collapsed card's status line) describe a
 * crew member's own step without a crew copy of each of them.
 */
export function withCrewSlotStamps<J extends object>(job: J, slot: CrewSlot | null | undefined): J {
  if (!slot) return job;
  return {
    ...job,
    // Walk 3 (12-01): says these stamps are THIS member's own, so a reader can tell "has not set out" from "a crew's
    // job row carries no stamps" (helperOverdue in jobStatusLine.ts).
    crew_member_stamps: true,
    helper_confirmed_at: slot.helper_confirmed_at,
    helper_on_the_way_at: slot.helper_on_the_way_at,
    helper_arrived_at: slot.helper_arrived_at,
    helper_arrival_verified_at: slot.helper_arrival_verified_at,
    poster_confirmed_arrival_at: slot.poster_confirmed_arrival_at,
    helper_completed_at: slot.helper_completed_at,
    // JOB-504: the member's own answer-by, so the collapsed strip's "Accept your spot" carries its clock.
    ...(slot.response_deadline ? { response_deadline: slot.response_deadline } : {}),
  };
}

/** The poster's roster pill for one member: work confirmed, their step (when the row carries stamps), else the hire status. */
export function crewRosterPill(h: Partial<StepStamps> & { status: string; poster_confirmed_completion_at?: string | null }): string {
  if (h.status === "accepted" && h.poster_confirmed_completion_at) return "Work confirmed";
  if (h.status === "accepted" && h.helper_confirmed_at !== undefined) {
    return crewMemberStatusLabel({
      helper_confirmed_at: h.helper_confirmed_at ?? null,
      helper_on_the_way_at: h.helper_on_the_way_at ?? null,
      helper_arrived_at: h.helper_arrived_at ?? null,
      poster_confirmed_arrival_at: h.poster_confirmed_arrival_at ?? null,
      helper_completed_at: h.helper_completed_at ?? null,
      helper_arrival_verified_at: h.helper_arrival_verified_at ?? null,
    });
  }
  return applicationStatusLabel(h.status);
}

/** What one roster member is doing, for the poster's roster. */
export function crewMemberStatusLabel(slot: StepStamps): string {
  if (slot.helper_completed_at) return "Done";
  // JOB-494: a GPS-verified arrival is working too; "Arrived" is left for a claim still waiting on the poster.
  if (slot.poster_confirmed_arrival_at || (slot.helper_arrived_at && slot.helper_arrival_verified_at)) return "Working";
  if (slot.helper_arrived_at) return "Arrived";
  if (slot.helper_on_the_way_at) return "On the way";
  // JOB-510: the member's step is "Accept my spot" (CREW_ACCEPT_COPY), so the poster reads accepted, and an
  // unanswered seat reads as the member's move, not something the poster must confirm.
  if (slot.helper_confirmed_at) return "Accepted";
  return "Hasn't accepted yet";
}

/**
 * A refusal or a silent no-op from one of the crew RPCs. `copy` is the
 * sentence from RPC_ERROR_COPY when the server named a reason we have words
 * for (shown as is, not reported: it is the rule working); null means an
 * unexpected failure the caller reports and words generically.
 */
export class CrewActionError extends Error {
  readonly copy: string | null;
  readonly original: unknown;
  constructor(copy: string | null, original: unknown, fallback: string) {
    super(copy ?? fallback);
    this.name = "CrewActionError";
    this.copy = copy;
    this.original = original;
  }
}

function stampOrThrow(data: unknown, key: string, rpc: string): string {
  const v = (data as Record<string, unknown> | null)?.[key];
  if (typeof v !== "string" || !v) {
    throw new CrewActionError(null, data, `${rpc} answered without ${key}: the write may not have landed`);
  }
  return v;
}

/**
 * A member's Confirm. Payouts or ID not done yet: the server RECORDS the Confirm
 * and completes it when Stripe reports payouts ready (20261007011530, owner
 * 2026-10-06: anyone can be hired, they set payouts up after accepting), and
 * answers `pending_setup` with what is missing, like a single job's Accept.
 */
export type CrewConfirmResult = { confirmedAt: string } | { pendingMissing: AcceptMissing[] };

export async function confirmCrewSpot(jobId: string): Promise<CrewConfirmResult> {
  // Q2399: the first confirmed spot on a held card is the hire, so the card is charged first.
  const { data, error, holdMessage } = await withCardHoldCapture(jobId, () => supabase.rpc("rpc_group_member_confirm", { _job_id: jobId }));
  if (error) throw new CrewActionError(holdMessage ?? rpcErrorMessage("rpc_group_member_confirm", error), error, error.message);
  const answer = (data ?? {}) as { action?: string; missing?: AcceptMissing[] };
  if (answer.action === "pending_setup") {
    return { pendingMissing: answer.missing?.length ? answer.missing : ["payout_setup"] };
  }
  return { confirmedAt: stampOrThrow(data, "helper_confirmed_at", "rpc_group_member_confirm") };
}

export async function crewMemberOnTheWay(
  jobId: string,
  loc: { lat: number; lng: number } | null,
): Promise<string> {
  const { data, error } = await supabase.rpc("rpc_group_member_on_the_way", {
    _job_id: jobId,
    p_lat: loc?.lat ?? undefined,
    p_lng: loc?.lng ?? undefined,
  });
  if (error) {
    if (identityRefusal(error)) openIdentityCheck("start");
    throw new CrewActionError(rpcErrorMessage("rpc_group_member_on_the_way", error), error, error.message);
  }
  return stampOrThrow(data, "helper_on_the_way_at", "rpc_group_member_on_the_way");
}

export async function crewMemberMarkArrival(
  jobId: string,
  loc: { lat: number; lng: number } | null,
): Promise<ArrivalVerdict> {
  const { data, error } = await supabase.rpc("rpc_group_member_mark_arrival", {
    _job_id: jobId,
    p_lat: loc?.lat ?? undefined,
    p_lng: loc?.lng ?? undefined,
  });
  if (error) {
    if (identityRefusal(error)) openIdentityCheck("start");
    throw new CrewActionError(rpcErrorMessage("rpc_group_member_mark_arrival", error), error, error.message);
  }
  // Same jsonb verdict shape as the single-Helpr mark_helper_arrival.
  const verdict = arrivalVerdictFromRpc(data);
  if (!verdict || !verdict.arrivalRecorded) {
    throw new CrewActionError(null, data, "rpc_group_member_mark_arrival answered without a recorded arrival");
  }
  return verdict;
}

export interface CrewDoneResult {
  alreadyDone: boolean;
  /** Members still to finish (null on an already-done repeat). */
  crewRemaining: number | null;
  /** This was the last part: the job itself is now marked done. */
  jobComplete: boolean;
}

/**
 * The per-member completion gates. They are raised by the roster TRIGGER
 * `enforce_group_member_completion_gates` on the UPDATE inside
 * rpc_group_member_mark_done, not by the RPC body, so the RPC copy inventory
 * (rpcErrorCopyCoverage.test.ts) cannot see them; their words live here.
 */
const CREW_DONE_GATE_COPY: Record<string, string> = {
  job_not_completable: "This job isn't active any more, so your part can't be marked done. Refresh the page.",
  completion_requires_confirmed_arrival:
    `The person who posted this job has to tap "Confirm they've arrived" for you before you can mark your part done.`,
  completion_requires_proof_photos: "Add before and after photos of your part before marking it done.",
  completion_min_work_time: "You can mark your part done 30 minutes after you arrived.",
};

function crewDoneGateCopy(error: { message?: string } | null): string | null {
  const raw = error?.message ?? "";
  for (const [code, copy] of Object.entries(CREW_DONE_GATE_COPY)) {
    if (new RegExp(`(^|[^a-z0-9_])${code}($|[^a-z0-9_])`).test(raw)) return copy;
  }
  return null;
}

export async function crewMemberMarkDone(jobId: string): Promise<CrewDoneResult> {
  const { data, error } = await supabase.rpc("rpc_group_member_mark_done", { _job_id: jobId });
  if (error) {
    throw new CrewActionError(
      crewDoneGateCopy(error) ?? rpcErrorMessage("rpc_group_member_mark_done", error),
      error,
      error.message,
    );
  }
  stampOrThrow(data, "helper_completed_at", "rpc_group_member_mark_done");
  const d = data as Record<string, unknown>;
  const remaining = Number(d.crew_remaining);
  return {
    alreadyDone: d.already_done === true,
    crewRemaining: d.crew_remaining == null || !Number.isFinite(remaining) ? null : remaining,
    jobComplete: d.job_complete === true,
  };
}

export async function posterConfirmMemberArrival(jobId: string, helperId: string): Promise<string> {
  const { data, error } = await supabase.rpc("rpc_poster_confirm_member_arrival", {
    _job_id: jobId,
    _helper_id: helperId,
  });
  if (error) {
    throw new CrewActionError(rpcErrorMessage("rpc_poster_confirm_member_arrival", error), error, error.message);
  }
  return stampOrThrow(data, "poster_confirmed_arrival_at", "rpc_poster_confirm_member_arrival");
}

/**
 * THE POSTER'S PER-MEMBER NO-SHOW (JOBS-3, owner 2026-10-31: "a no-show member
 * gets nothing + a strike; others are never held up"). After the start, on a
 * member who confirmed but never checked in: rpc_poster_report_member_no_show
 * (20261101031804) closes their spot, records the one no-show strike, tells
 * them, and completes the crew at once if everyone else is already done. Their
 * share goes back to the poster with the unfilled spots' refund at payout.
 */
/**
 * JOBS-3 (owner 2026-10-31: crew members are paid individually once the poster confirms they worked): the poster
 * confirms ONE member's work. rpc_poster_approve_member (20261101044659) stamps their roster row and the payout cron
 * pays them crew_member_payout_delay() (3 days) later, on their own. Returns when they are paid.
 */
export const CREW_APPROVE_NOT_READY = "Confirming one Helpr's work isn't available yet. Please try again in a few minutes.";
export async function posterApproveMember(jobId: string, memberId: string): Promise<{ approvedAt: string; payoutDueAt: string }> {
  const { data, error } = await supabase.rpc("rpc_poster_approve_member", { _job_id: jobId, _member_id: memberId });
  if (error) {
    if (isMissingRpcNamed(error, "rpc_poster_approve_member")) {
      throw new CrewActionError(CREW_APPROVE_NOT_READY, error, error.message);
    }
    throw new CrewActionError(rpcErrorMessage("rpc_poster_approve_member", error), error, error.message);
  }
  const d = (data ?? null) as Record<string, unknown> | null;
  // The body names the member it confirmed; anything else is not proof the stamp landed.
  if (!d || d.helper_id !== memberId || typeof d.payout_due_at !== "string" || typeof d.approved_at !== "string") {
    throw new CrewActionError(null, data, "rpc_poster_approve_member returned no approval");
  }
  return { approvedAt: d.approved_at, payoutDueAt: d.payout_due_at };
}

export const CREW_NO_SHOW_NOT_READY = "Reporting a crew no-show isn't available yet. Please try again in a few minutes.";

export async function posterReportMemberNoShow(jobId: string, memberId: string): Promise<{ jobComplete: boolean }> {
  const { data, error } = await supabase.rpc("rpc_poster_report_member_no_show", {
    _job_id: jobId,
    _member_id: memberId,
  });
  if (error) {
    // PGRST202: the app is newer than the database (the migration has not deployed yet). Expected for a few
    // minutes after a release, so it is said plainly and not reported as a fault.
    if (isMissingRpcNamed(error, "rpc_poster_report_member_no_show")) {
      throw new CrewActionError(CREW_NO_SHOW_NOT_READY, error, error.message);
    }
    throw new CrewActionError(rpcErrorMessage("rpc_poster_report_member_no_show", error), error, error.message);
  }
  const d = (data ?? null) as Record<string, unknown> | null;
  // The body names the member it struck; anything else is not proof the report landed.
  if (!d || d.helper_id !== memberId) {
    throw new CrewActionError(null, data, "rpc_poster_report_member_no_show returned no report");
  }
  return { jobComplete: d.job_complete === true };
}

/**
 * JOB-498: WHEN A CREW MEMBER'S "I'M ON MY WAY" TURNS ON, the single job's window (helper_mark_on_the_way, Q1570),
 * which rpc_group_member_on_the_way now enforces too (20261206175918): 2 hours before the start, or the job's day
 * when it has no start time. Null when the job has no date (nothing to measure, the server lets it through).
 */
export function crewOnTheWayOpensAt(job: { date_needed?: string | null; start_time?: string | null }): Date | null {
  const start = jobStartDateTime(job.date_needed, job.start_time ?? null);
  if (!start) return null;
  return job.start_time ? new Date(start.getTime() - ON_MY_WAY_LEAD_MS) : start;
}

/** The greyed button's note, "This button turns on at 1:00 PM" (in Louisiana time, with the day when it is not
 *  today), or null once it is on. The same words as the single job's tracker (JobTrackingView). */
export function crewOnTheWayLockNote(job: { date_needed?: string | null; start_time?: string | null }, nowMs = Date.now()): string | null {
  const opens = crewOnTheWayOpensAt(job);
  if (!opens || nowMs >= opens.getTime()) return null;
  const zoned = { timeZone: JOB_TIMEZONE } as const;
  const day = opens.toLocaleDateString("en-US", { month: "short", day: "numeric", ...zoned });
  if (!job.start_time) return wordInLang("jw.crewTurnsOnDay", `This button turns on ${day}`, { day });
  const time = opens.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...zoned });
  const today = new Date(nowMs).toLocaleDateString("en-CA", zoned) === opens.toLocaleDateString("en-CA", zoned);
  return today
    ? wordInLang("jw.crewTurnsOnAt", `This button turns on at ${time}`, { time })
    : wordInLang("jw.crewTurnsOnAtDay", `This button turns on at ${time} on ${day}`, { time, day });
}

/**
 * JOB-505 (owner 2026-12-22): a crew member who took their spot can leave until 2 hours before the start, the moment
 * the crew books and "I'm on my way" turns on. The same instant as crew_backout_closes_at (20261222200201), which
 * reads a missing start time as midnight.
 */
export function crewBackoutClosesAt(job: { date_needed?: string | null; start_time?: string | null }): Date | null {
  const start = jobStartDateTime(job.date_needed, job.start_time || "00:00");
  return start ? new Date(start.getTime() - ON_MY_WAY_LEAD_MS) : null;
}

/** Until when the member can leave, or that it is too late to. Null when the job has no date. */
export function crewBackoutNote(job: { date_needed?: string | null; start_time?: string | null }, nowMs = Date.now()): string | null {
  const closes = crewBackoutClosesAt(job);
  if (!closes) return null;
  if (nowMs >= closes.getTime()) {
    return wordInLang(
      "jw.crewLeaveClosed",
      "Less than 2 hours to the start, so you can't leave the crew here. Message the person who posted this job if something comes up.",
    );
  }
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const day = closes.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", timeZone: JOB_TIMEZONE });
  const time = closes.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone: JOB_TIMEZONE });
  return wordInLang("jw.crewLeaveUntil", `You can leave this crew until ${day} at ${time}.`, { day, time });
}

/**
 * JOB-495: the poster takes a member off a crew that is still staffing. rpc_poster_remove_crew_member
 * (20261206175919) deletes the slot and tells the member in one transaction; the poster's browser could never write
 * that notice (notifications INSERT is admin-only), so the member used to be dropped in silence.
 * JOB-503 (20261222200207): within 24 hours of the start it is a late cancel. `expectedFeeCents` is the amount the
 * confirm step showed; the server refuses with quote_changed when it moved since.
 */
const CREW_REMOVE_NOT_READY = "Taking a Helpr off a crew isn't available yet. Please try again in a few minutes.";
export async function posterRemoveCrewMember(jobId: string, slotId: string, expectedFeeCents?: number | null): Promise<void> {
  const { data, error } = await supabase.rpc("rpc_poster_remove_crew_member", {
    _job_id: jobId,
    _slot_id: slotId,
    // Sent only when an amount was shown, so a database without the third argument still answers.
    ...(typeof expectedFeeCents === "number" ? { _expected_fee_cents: expectedFeeCents } : {}),
  });
  if (error) {
    if (isMissingRpcNamed(error, "rpc_poster_remove_crew_member")) {
      throw new CrewActionError(CREW_REMOVE_NOT_READY, error, error.message);
    }
    throw new CrewActionError(rpcErrorMessage("rpc_poster_remove_crew_member", error), error, error.message);
  }
  // The body names the slot it removed; anything else is not proof the removal landed.
  const d = (data ?? null) as Record<string, unknown> | null;
  if (!d || d.removed !== true || d.slot_id !== slotId) {
    throw new CrewActionError(null, data, "rpc_poster_remove_crew_member returned no removal");
  }
}

// crewNobodyLeft lives in its own module so the first-screen card hooks (useLifecycleHandlers) can read it
// without pulling this module into signed-in-shared (bootReach signedInSplit).
export { crewNobodyLeft } from "@/lib/crewNobodyLeft";

/**
 * FTU-0512: when a crew member is offered "Report a problem", the single-Helpr rule read off their own row: from
 * their "I'm on my way" (arrive, awaiting_poster, finish, and done until the poster confirms their work), never on a
 * job already disputed, completed or approved.
 */
export function showCrewReport(
  step: CrewMemberStep,
  slot: { poster_confirmed_completion_at?: string | null },
  job: { status?: string | null; poster_completed_at?: string | null },
): boolean {
  // JWO-23: an OPEN report hides it, never disputed_at, which says only that there was one (JOB-463, the one-Helpr card).
  if (job.status === "disputed" || job.status === "completed" || job.poster_completed_at) return false;
  if (step === "done") return !slot.poster_confirmed_completion_at;
  return step === "arrive" || step === "awaiting_poster" || step === "finish";
}

/**
 * JOB-508 (owner 2026-12-22): a member who finished before the rest of the crew is approved on their own 24 hours after
 * their Done, when the poster neither confirmed nor reported a problem (approve_early_crew_members, 20261222200206).
 * The deadline as "Fri, Dec 25 at 3:00 PM" (Louisiana time), or null when none is running for this member.
 */
export function crewApprovedAloneBy(
  slot: Pick<CrewSlot, "helper_completed_at" | "poster_confirmed_completion_at">,
  job: { status?: string | null; helper_completed_at?: string | null },
): string | null {
  if (!slot.helper_completed_at || slot.poster_confirmed_completion_at || job.status !== "in_progress") return null;
  // The Helpr whose Done finished the crew waits for the whole job's approval, as a job with one Helpr does.
  if (job.helper_completed_at && Date.parse(slot.helper_completed_at) >= Date.parse(job.helper_completed_at)) return null;
  const by = new Date(Date.parse(slot.helper_completed_at) + APPROVAL_WINDOW_HOURS * 3_600_000);
  const locale = getLang() === "es" ? "es-US" : "en-US";
  const day = by.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", timeZone: JOB_TIMEZONE });
  const time = by.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone: JOB_TIMEZONE });
  return wordInLang("jw.dayAtTime", `${day} at ${time}`, { day, time });
}

/** The poster's line under a member whose part waits for them. */
export function crewConfirmByNote(when: string): string {
  return wordInLang("jw.crewConfirmBy", `Confirm their work by ${when}, or their part is approved on its own. If it isn't right, tap Something's not right before then.`, { when });
}
