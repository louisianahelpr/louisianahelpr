import { useCallback, useEffect, useState } from "react";

/**
 * JOB-418 (fix queue 1203, Q4-60): the server now refuses a Helpr's tracker writes once the job is cancelled, handed
 * to someone else, or the two are blocked (migration 20261209212000). The en-route watch kept running anyway, so a
 * phone in a pocket went on sending refused position writes. The job's realtime row is the signal to stop: a status
 * that is no longer a working one, or a helper_id that is not this Helpr.
 *
 * The same three statuses the server's job_tracking policies treat as live (completed allows only the 'done' step,
 * never a position ping).
 */
export const EN_ROUTE_LIVE_STATUSES: readonly string[] = ["accepted", "in_progress", "revision_requested"];

/** True when this realtime jobs row says the job is no longer this Helpr's to drive to. Missing fields say nothing. */
export function jobRowEndsEnRouteWatch(
  row: { status?: unknown; helper_id?: unknown },
  helperId: string | null,
): boolean {
  if (typeof row.status === "string" && !EN_ROUTE_LIVE_STATUSES.includes(row.status)) return true;
  if ("helper_id" in row && row.helper_id !== undefined && row.helper_id !== helperId) return true;
  return false;
}

/** Latches once the job leaves this Helpr; a different job or Helpr on the same card starts fresh. */
export function useEnRouteJobGate(jobId: string, helperId: string | null) {
  const [jobLeftHelper, setJobLeftHelper] = useState(false);
  useEffect(() => { setJobLeftHelper(false); }, [jobId, helperId]);
  const onJobRow = useCallback(
    (row: { status?: unknown; helper_id?: unknown }) => {
      if (jobRowEndsEnRouteWatch(row, helperId)) setJobLeftHelper(true);
    },
    [helperId],
  );
  return { jobLeftHelper, onJobRow };
}
