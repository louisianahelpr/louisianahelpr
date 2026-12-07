/**
 * Which write, if any, adds follow-up evidence to a dispute for this viewer.
 *
 *   opener        the party who filed it.
 *   reopened      a dispute an admin re-opened with rpc_supersede_dispute_decision (no opener); either party.
 *   party         the other side of a party-filed dispute, or either side when the filer's account is gone
 *                 (deletion anonymises opener_id). JOB-456 (audit 12-03): the side that did not file can add photos.
 *   closed        the dispute is no longer open.
 *   legacy        no formal disputes row: jobs.dispute_evidence_urls, job-party policy.
 *
 * Every open-dispute channel writes through rpc_add_dispute_evidence, which checks job membership (poster, hired
 * Helpr, crew roster), the upload path and the caps server-side, and appends (20261207105243).
 */
export type DisputeEvidenceChannel = "opener" | "reopened" | "party" | "closed" | "legacy";

/**
 * The reason prefix rpc_supersede_dispute_decision writes on the dispute it
 * opens; the dialog keys its "re-opened by Helpr support" label on it. A NULL opener
 * alone does not mark an admin re-open (round-5 review, LOW-2). Byte-identical
 * to the migration — disputeEvidenceChannel.test.ts reads it.
 */
export const REOPENED_REASON_PREFIX = "Re-opened by an admin after the earlier decision could not be carried out:";

export function isAdminReopened(dispute: { opener_id: string | null; reason?: string | null } | null): boolean {
  return !!dispute && dispute.opener_id === null && (dispute.reason ?? "").startsWith(REOPENED_REASON_PREFIX);
}

export function disputeEvidenceChannel(
  dispute: { status: string; opener_id: string | null; reason?: string | null } | null,
  userId: string | null,
): DisputeEvidenceChannel {
  if (!dispute) return "legacy";
  if (dispute.status !== "open") return "closed";
  if (dispute.opener_id !== null && dispute.opener_id === userId) return "opener";
  return isAdminReopened(dispute) ? "reopened" : "party";
}
