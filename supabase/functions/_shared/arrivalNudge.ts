/**
 * Which arrival-confirm nudge a job is due for (VN-33, owner 2026-09-14:
 * "Nudge, then escalate").
 *
 *   first     — FIRST_AFTER_HOURS after a check-in the phone could not prove. The check-in's own notice
 *               (notify_poster_on_status_change) asks the same thing at once, so a nudge in the same ten
 *               minutes was the same ask twice (JWO-24, 2026-12-28)
 *   second    — SECOND_AFTER_HOURS after that, if the poster still hasn't confirmed
 *   escalate  — ESCALATE_AFTER_HOURS after that: admin confirms or disputes
 *
 * Pure: no Deno or Supabase imports, so the vitest suite pins the schedule.
 */
const FIRST_AFTER_HOURS = 0.5;
export const SECOND_AFTER_HOURS = 2;
const ESCALATE_AFTER_HOURS = 24;
/**
 * VN-33(b) near miss (wrong map pin): the poster can confirm only within 12h
 * of the Helpr's last near-miss attempt, so admin is pulled in at 10h — while
 * that confirmation still works — not at 24h, when it no longer can.
 */
export const NEAR_MISS_ESCALATE_AFTER_HOURS = 10;

export type NudgeLedger = {
  first_sent_at: string | null;
  second_sent_at: string | null;
  escalated_at: string | null;
} | null;

export type NudgeStage = "first" | "second" | "escalate" | null;

export function arrivalNudgeStage(
  verifiedAt: string,
  ledger: NudgeLedger,
  now: Date,
  escalateAfterHours: number = ESCALATE_AFTER_HOURS,
): NudgeStage {
  const hours = (now.getTime() - new Date(verifiedAt).getTime()) / 3_600_000;
  if (!Number.isFinite(hours) || hours < 0) return null;
  if (!ledger?.first_sent_at) return hours >= FIRST_AFTER_HOURS ? "first" : null;
  if (ledger.escalated_at) return null;
  // Never escalate straight after the first nudge. An arrival that was already
  // old when the nudges shipped (or when a run was missed) still gives the
  // poster SECOND_AFTER_HOURS to answer before admin is pulled in.
  const sinceFirst = (now.getTime() - new Date(ledger.first_sent_at).getTime()) / 3_600_000;
  if (hours >= escalateAfterHours && sinceFirst >= SECOND_AFTER_HOURS) return "escalate";
  if (!ledger.second_sent_at && sinceFirst >= SECOND_AFTER_HOURS) return "second";
  return null;
}
