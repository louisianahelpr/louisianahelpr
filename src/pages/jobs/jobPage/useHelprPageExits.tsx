import { lazy, Suspense, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { scheduleChangeAllowed } from "@/components/series/JobSeriesCardControls";
import { fetchPendingScheduleChange } from "@/lib/scheduleChange";
import { hasJobStarted } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import type { RowAction } from "./JobPageActionRow";
import type { JobPageRow } from "./useJobPage";

const HelprPageExitDialogs = lazy(() => import("./HelprPageExitDialogs").then((m) => ({ default: m.HelprPageExitDialogs })));

/**
 * JOB-210 (lifecycle contract step 4, Helpr More: Message, Directions, Ask for a new date or time, Cancel job): the
 * hired Helpr's page carries the Working card's two exits, so one who opens the job from a reminder and can't make it
 * never has to find "Open in Jobs" first. The same rules as ConfirmedSection: only a booked (accepted and confirmed)
 * single-Helpr job; Cancel until the Helpr sets off or the start comes (helper_cancel_booking refuses after it);
 * the ask under scheduleChangeAllowed, never while the other person's ask waits on this Helpr.
 */
export function useHelprPageExits({ job, userId, hired, onCancelled }: {
  job: JobPageRow | undefined;
  userId: string;
  hired: boolean;
  onCancelled: () => void;
}): { actions: RowAction[]; dialogs: ReactNode } {
  const { t } = useLanguage();
  const [askOpen, setAskOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const booked = !!job && hired && !job.is_group_job && job.status === "accepted" && job.helper_id === userId && !!job.helper_confirmed_at;
  const canAsk = booked && scheduleChangeAllowed({ ...job, status: job.status ?? "" }, userId, "helper");
  // The Working card's read of the open ask (usePendingScheduleChange's key), shared by its query key.
  const pending = useQuery({
    queryKey: ["schedule-change", job?.id ?? ""],
    enabled: canAsk,
    staleTime: 30_000,
    queryFn: () => fetchPendingScheduleChange(job?.id ?? ""),
  });
  if (!booked || !job) return { actions: [], dialogs: null };
  const change = canAsk ? pending.data ?? null : null;
  const askedOfMe = !!change && change.responder_id === userId;
  const askedByMe = !!change && change.requested_by === userId;
  const canCancel = !job.helper_on_the_way_at && !hasJobStarted(job.date_needed, job.start_time);
  const actions: RowAction[] = [];
  if (canAsk && !askedOfMe) {
    actions.push({ key: "reschedule", label: askedByMe ? t("jw.askDifferentTime") : t("jw.askNewTime"), go: () => setAskOpen(true), inMenu: true });
  }
  if (canCancel) actions.push({ key: "helpr-cancel", label: t("jw.cancelJob"), go: () => setCancelOpen(true), danger: true, inMenu: true });
  const dialogs = askOpen || cancelOpen ? (
    <Suspense fallback={null}>
      <HelprPageExitDialogs job={job} userId={userId} askOpen={askOpen} onAskOpenChange={setAskOpen}
        cancelOpen={cancelOpen} onCancelOpenChange={setCancelOpen} onCancelled={onCancelled} />
    </Suspense>
  ) : null;
  return { actions, dialogs };
}
