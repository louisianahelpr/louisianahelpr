/**
 * THE FACE ASKS, THE TRACKER ACTS (boards 62 and 64; lead 2026-10-20).
 *
 * The Working card's face button names the Helpr's real next step ("I'm on my way", "Mark
 * done"). Tapping it opens the card and leaves a one-shot request here; the tracker
 * (JobTracking) takes it the first time it draws that SAME step and presses its own button,
 * so every gate (day-before confirm, arrival, photos, the 30-minute floor, Done's
 * confirmation) still decides.
 *
 * W-STEPDROP (walk 12-29): the first tap on the job page often did nothing. The Jobs list draws its saved copy first,
 * so the tracker's first draw could still be on an EARLIER step, and any draw used the request up. Now a draw on an
 * earlier step leaves it waiting for the fresh read; a tracker already past the step drops it. A press of the tracker's
 * own button drops it too, and an old one expires, so nothing fires later by surprise.
 */
import { STATUS_IDX } from "@/lib/jobProgressIndex";

/** Long enough for a cold Jobs list on a slow phone. */
const REQUEST_TTL_MS = 30_000;
const pending = new Map<string, { step: string; at: number }>();

export function requestHelperStep(jobId: string, step: string): void {
  pending.set(jobId, { step, at: Date.now() });
}

/** Where a step sits on the tracker; a step it does not know is never "still ahead". */
const at = (step: string): number => (STATUS_IDX as Record<string, number>)[step] ?? -1;

/** True once, when the tracker draws the step the face asked for. */
export function takeHelperStepRequest(jobId: string, step: string): boolean {
  const req = pending.get(jobId);
  if (!req) return false;
  const fresh = Date.now() - req.at < REQUEST_TTL_MS;
  if (fresh && at(step) < at(req.step)) return false;
  pending.delete(jobId);
  return fresh && req.step === step;
}

/** The Helpr pressed the tracker's own button: whatever the face asked for is over. */
export function dropHelperStepRequest(jobId: string): void {
  pending.delete(jobId);
}
