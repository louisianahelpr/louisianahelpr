/**
 * JOB VISITS (owner 2026-12-09: "Yes, build it"): a Helpr asks to see a job before quoting or applying. The client
 * half of migrations 20261209235000_job_visits.sql and 20261209235001_job_visits_open_messaging.sql:
 *   - the visits on a job the member may see (get_job_visits: the poster sees every visit on their job, a Helpr only
 *     their own; the street address comes back ONLY for an accepted visit, to that Helpr and the poster),
 *   - the four calls (request: the Helpr; answer: the poster accepts / suggests / declines, or the Helpr answers a
 *     suggested time; cancel: either side).
 * The server does every check (party, ban, block, open and paid, 1 hour to 30 days out, 1 to 3 times, 10 a day);
 * the words here only explain a refusal.
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";

interface JobVisitSlot {
  /** ISO timestamp. */
  at: string;
  /** "Thu 12/10 at 3 PM" (Central, the server's own words). */
  label: string;
  /** "2026-12-10 15:00" (Central): what the poster sends back to accept this time. */
  local: string;
}

export type JobVisitStatus = "requested" | "suggested" | "accepted" | "declined" | "cancelled" | "closed";

export interface JobVisit {
  id: string;
  job_id: string;
  helper_id: string;
  helper_first: string;
  poster_id: string | null;
  poster_first: string;
  slots: JobVisitSlot[];
  note: string | null;
  status: JobVisitStatus;
  suggested_at: string | null;
  suggested_label: string | null;
  visit_at: string | null;
  visit_label: string | null;
  cancelled_by: string | null;
  created_at: string;
  /** The street, only on an accepted visit of an open job (the owner's address rule). */
  address: string | null;
}

export const ACTIVE_VISIT: ReadonlySet<JobVisitStatus> = new Set(["requested", "suggested", "accepted"]);

/** The button's words, one place (job page, tests). */
export const ASK_TO_SEE_LABEL = "Ask to see the job first";

/** Every refusal the RPCs raise, in plain words (never a raw code). */
const VISIT_ERROR_COPY: Record<string, string> = {
  visit_own_job: "This is your own job.",
  visit_job_not_open: "This job isn't taking visits anymore.",
  visit_already_asked: "You already asked to see this job.",
  visit_too_many: "You've asked to see 10 jobs today. Try again tomorrow.",
  visit_asked_twice: "You already asked to see this job twice. You can still apply or quote.",
  visit_early_access: "This job is in its Early Access window. Pro and Elite members can ask first.",
  visit_unavailable: "This visit can't go ahead.",
  visit_slots_invalid: "Pick 1 to 3 different times.",
  visit_time_invalid: "Pick a day and a time.",
  visit_time_too_soon: "Pick a time at least an hour from now.",
  visit_time_too_far: "Pick a day within the next 30 days.",
  visit_time_not_offered: "Pick one of the times they offered, or suggest another.",
  visit_time_passed: "That time has passed. Pick a new one.",
  visit_note_too_long: "Keep the note under 300 characters.",
  visit_not_your_turn: "This visit was already answered.",
  visit_not_found: "This visit isn't available anymore.",
  visit_action_invalid: "Couldn't save that. Try again.",
  users_blocked: "You can't do that with this member.",
  account_restricted: "Your account can't do that right now.",
};

export const VISIT_GENERIC_ERROR = "Couldn't save that. Check your connection and try again.";

/** The plain-words refusal for a failed visit call. */
function jobVisitError(error: unknown): string {
  const msg = String((error as { message?: string } | null)?.message ?? "");
  const code = Object.keys(VISIT_ERROR_COPY).find((c) => msg.includes(c));
  return code ? VISIT_ERROR_COPY[code] : VISIT_GENERIC_ERROR;
}

function fail(error: unknown): never {
  throw new Error(jobVisitError(error));
}

/** The visits on a job the member may see. Not deployed yet (PGRST202): none, so the page still works. */
export async function fetchJobVisits(jobId: string): Promise<JobVisit[]> {
  const { data, error } = await supabase.rpc("get_job_visits", { p_job_id: jobId });
  if (error) {
    if (isMissingRpcNamed(error, "get_job_visits")) return [];
    throw error;
  }
  return Array.isArray(data) ? (data as unknown as JobVisit[]) : [];
}

/** "2026-12-10" + "15:00" -> "2026-12-10 15:00", the Central wall time the server reads. */
export const visitLocal = (date: string, time: string): string => `${date} ${time.slice(0, 5)}`;

export async function requestJobVisit(jobId: string, slots: string[], note: string): Promise<void> {
  const { error } = await supabase.rpc("request_job_visit", {
    p_job_id: jobId,
    p_slots: slots,
    p_note: note.trim() || undefined,
  });
  if (error) fail(error);
}

export async function answerJobVisit(visitId: string, action: "accept" | "suggest" | "decline", time?: string): Promise<void> {
  const { error } = await supabase.rpc("answer_job_visit", { p_visit_id: visitId, p_action: action, p_time: time });
  if (error) fail(error);
}

export async function cancelJobVisit(visitId: string): Promise<void> {
  const { error } = await supabase.rpc("cancel_job_visit", { p_visit_id: visitId });
  if (error) fail(error);
}

/** The Helpr's own visit to show: the live one, else the newest ended one (so a decline or cancel is explained). */
export function myVisit(visits: JobVisit[], userId: string): JobVisit | null {
  const mine = visits.filter((v) => v.helper_id === userId);
  return mine.find((v) => ACTIVE_VISIT.has(v.status)) ?? mine[0] ?? null;
}
