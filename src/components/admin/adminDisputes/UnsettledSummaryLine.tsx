import { isUnsettled, unsettledSummary } from "./unsettled";
import type { DisputedJob, DisputeRecord } from "./types";

/**
 * JOB-597: the one line at the top of Disputes naming decided disputes whose money never moved (the alarm card sat on
 * the ID Exception queue). Nothing when there are none.
 */
export function UnsettledSummaryLine({ disputes, disputeRecords }: { disputes: DisputedJob[]; disputeRecords: Record<string, DisputeRecord> }) {
  const line = unsettledSummary(disputes.filter((j) => isUnsettled(disputeRecords[j.id])).length);
  if (!line) return null;
  return (
    <p role="status" data-testid="disputes-unsettled-summary" className="rounded-ds-sm border border-destructive/30 bg-destructive/10 p-3 text-ds-13 text-destructive-ink">
      {line}
    </p>
  );
}
