import { ScheduleChangeAskDialog } from "@/components/schedule/ScheduleChangeControl";
import { HelperCancelBookingDialog } from "@/pages/jobs/appliedJobCard/HelperCancelBookingDialog";
import { HelperAbortJobDialog, type AbortableJob } from "@/pages/jobs/appliedJobCard/HelperAbortJobDialog";

/**
 * JOB-210: the hired Helpr's two exits on the job page, the Working card's own dialogs (ConfirmedSection): "Ask for a
 * new date or time" and "Cancel this job?". Loaded only once the Helpr opens one (useHelprPageExits).
 * JWO-27: once the start has come (`started`), Cancel is the card's after-start one (ActiveJobSection's), with a reason.
 */
export function HelprPageExitDialogs({ job, userId, askOpen, onAskOpenChange, cancelOpen, onCancelOpenChange, onCancelled, started = false }: {
  job: AbortableJob & { date_needed: string | null; start_time?: string | null };
  userId: string;
  askOpen: boolean;
  onAskOpenChange: (open: boolean) => void;
  cancelOpen: boolean;
  onCancelOpenChange: (open: boolean) => void;
  onCancelled: () => void;
  started?: boolean;
}) {
  return (
    <>
      {job.date_needed && (
        <ScheduleChangeAskDialog open={askOpen} onOpenChange={onAskOpenChange} jobId={job.id} jobTitle={job.title}
          userId={userId} dateNeeded={job.date_needed} startTime={job.start_time ?? null} viewer="helper" />
      )}
      {started
        ? <HelperAbortJobDialog job={job} open={cancelOpen} onOpenChange={onCancelOpenChange} onAborted={onCancelled} />
        : <HelperCancelBookingDialog open={cancelOpen} onOpenChange={onCancelOpenChange} job={job} onCancelled={onCancelled} />}
    </>
  );
}
