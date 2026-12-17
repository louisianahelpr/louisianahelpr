import { ErrorState } from "@/components/ui/ErrorState";
import { AdminViewShell } from "./AdminViewShell";

/**
 * JOB-570: an admin queue whose read failed. "Unknown", never the queue's empty all-clear: the Jobs and Disputes
 * screens drew "No active jobs" / a check-mark "No active disputes" over an outage.
 */
export function AdminLoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <AdminViewShell>
      <ErrorState
        variant="inline"
        title={`We couldn't load the ${what}.`}
        body="An error here means unknown, not clear. Tap Try again."
        onRetry={onRetry}
      />
    </AdminViewShell>
  );
}
