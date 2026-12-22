/**
 * FTU-1663: every dispute outcome notice ends with this sentence and opens the case itself
 * (JobPage reads `?case=1` and opens DisputeTimelineDialog, which shows the decision and its reason).
 */
export const READ_OUR_DECISION = " Tap to read our decision.";

/** The longest reason the quick dispute buttons save. The admin dialog's input has the same limit. */
export const DECISION_NOTE_MAX = 300;

/** The job page with the case open. `refundRef` rides along because a refund notice's link is what proves it was sent. */
export function disputeDecisionLink(jobId: string, refundRef?: string | null): string {
  return `/jobs/${jobId}?case=1${refundRef ? `&refund=${encodeURIComponent(refundRef)}` : ""}`;
}

/** The admin's one-line reason, on one line and capped, or the fallback when none came (an older admin screen). */
export function decisionTextFrom(note: unknown, fallback: string): string {
  const line = typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, DECISION_NOTE_MAX).trim() : "";
  return line || fallback;
}
