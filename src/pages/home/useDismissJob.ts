import { useCallback, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { writeDismissedJobIds } from "@/lib/dismissedJobsStorage";

/**
 * Moved out of src/pages/home/Dashboard.tsx unchanged (Q806, the god-component ratchet).
 *
 * Immediate optimistic dismiss + toast/Undo (owner: the "Not Interested?"
 * confirm dialog was a whole modal for a reversible, purely-local action —
 * same mismatch as the attachment-remove undo in AppliedJobsTab). The job
 * drops off the feed right away; Undo puts the id back in storage + state.
 */
export function useDismissJob(setDismissedJobIds: Dispatch<SetStateAction<Set<string>>>, userId: string | null | undefined) {
  return useCallback((jobId: string) => {
    setDismissedJobIds(prev => {
      const next = new Set(prev);
      next.add(jobId);
      writeDismissedJobIds(userId, next);
      return next;
    });
    toast.success("Job removed from your feed", {
      action: {
        label: "Undo",
        onClick: () => {
          setDismissedJobIds(prev => {
            const next = new Set(prev);
            next.delete(jobId);
            writeDismissedJobIds(userId, next);
            return next;
          });
        },
      },
    });
  }, [setDismissedJobIds, userId]);
}

/** FTU-0373: a reported job leaves the reporter's feed quietly (no Undo toast over the report's receipt). */
export function useHideReportedJob(setDismissedJobIds: Dispatch<SetStateAction<Set<string>>>, userId: string | null | undefined) {
  return useCallback((jobId: string) => {
    setDismissedJobIds((prev) => {
      if (prev.has(jobId)) return prev;
      const next = new Set(prev);
      next.add(jobId);
      writeDismissedJobIds(userId, next);
      return next;
    });
  }, [setDismissedJobIds, userId]);
}
