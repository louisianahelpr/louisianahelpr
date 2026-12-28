/**
 * The job status moves the DATABASE lets the server make (enforce_job_status_transition; an edge function has no
 * auth.uid(), so it never takes the admin bypass). The edge double refuses every other move the way Postgres does.
 *
 * Without it a double says yes to any write: create-payment's full admin refund wrote completed -> cancelled for
 * months with green tests, and on the real database that write fails after the money went back.
 *
 * Held equal to the newest migration, both ways, by src/test/edge/jobStatusMoves.test.ts.
 */
export const SERVER_JOB_STATUS_MOVES: ReadonlyArray<readonly [from: string, to: string]> = [
  ["open", "accepted"], ["open", "cancelled"], ["pending_approval", "cancelled"],
  ["accepted", "open"], ["accepted", "in_progress"], ["accepted", "completed"], ["accepted", "cancelled"],
  ["accepted", "disputed"],
  ["in_progress", "completed"], ["in_progress", "revision_requested"], ["in_progress", "cancelled"],
  ["in_progress", "disputed"], ["in_progress", "open"],
  ["revision_requested", "in_progress"], ["revision_requested", "completed"], ["revision_requested", "cancelled"],
  ["revision_requested", "disputed"],
  ["disputed", "completed"], ["disputed", "cancelled"], ["disputed", "in_progress"],
  ["disputed", "revision_requested"],
  ["completed", "disputed"],
];

/** The error Postgres answers a refused move with, or null when the move is allowed (or not a move). */
export function refusedJobStatusMove(from: unknown, to: unknown): { message: string; code: string } | null {
  if (typeof from !== "string" || typeof to !== "string" || from === to) return null;
  if (SERVER_JOB_STATUS_MOVES.some(([f, t]) => f === from && t === to)) return null;
  return { code: "23514", message: `Invalid job status transition: ${from} -> ${to}` };
}
