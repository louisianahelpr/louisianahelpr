import { lazy, Suspense, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { scheduleChangeAllowed } from "@/components/series/JobSeriesCardControls";
import { fetchPendingScheduleChange } from "@/lib/scheduleChange";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { hasJobStarted } from "@/lib/dateUtils";
import type { CrewSlot } from "@/lib/crewLifecycle";
import type { RowAction } from "./JobPageActionRow";
import type { JobPageRow } from "./useJobPage";

const CREW_SPOT_LIVE: ReadonlySet<string> = new Set(["open", "accepted", "in_progress"]);
const CrewLeaveDialog = lazy(() => import("@/pages/jobs/appliedJobCard/CrewLeaveDialog").then((m) => ({ default: m.CrewLeaveDialog })));
const HelprPageExitDialogs = lazy(() => import("./HelprPageExitDialogs").then((m) => ({ default: m.HelprPageExitDialogs })));

/**
 * JOB-210 (lifecycle contract step 4, Helpr More: Message, Directions, Ask for a new date or time, Cancel job): the
 * hired Helpr's page carries the Working card's two exits, so one who opens the job from a reminder and can't make it
 * never has to find "Open in Jobs" first. The same rules as ConfirmedSection: only a booked (accepted and confirmed)
 * single-Helpr job; Cancel until the Helpr sets off (helper_cancel_booking before the start, helper_abort_job after it);
 * the ask under scheduleChangeAllowed, never while the other person's ask waits on this Helpr.
 */
export function useHelprPageExits({ job, userId, hired, crewSlot, onCancelled }: {
  /** This member's own roster row on a crew job (useCrewSlot). */
  crewSlot?: Pick<CrewSlot, "helper_confirmed_at"> | null;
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
  // JWO-27: auto_start_due_jobs moves the job to in_progress at its start. A Helpr who has not set off can still back out
  // (owner 12-22, FTU-0555), and the page their reminders open had no way to: the card's own rule (showExit) and dialog.
  const started = !!job && hired && !job.is_group_job && job.status === "in_progress" && job.helper_id === userId
    && !!job.helper_confirmed_at && !job.helper_on_the_way_at && !job.helper_arrived_at && !job.helper_completed_at && !job.has_active_dispute;
  // W-CREWOFFERPAGE (walk 12-29): a crew spot offered and not answered had "Accept my spot" here and no way to say no;
  // the card's own rule (CrewMemberSection canCancel): until the start.
  if (job && hired && job.is_group_job && crewSlot && !crewSlot.helper_confirmed_at && CREW_SPOT_LIVE.has(job.status ?? "") && !hasJobStarted(job.date_needed, job.start_time ?? null)) {
    return {
      actions: [{ key: "crew-decline", label: t("jw.crewTurnDown"), go: () => setCancelOpen(true) }],
      dialogs: cancelOpen ? (
        <Suspense fallback={null}>
          <CrewLeaveDialog job={{ id: job.id, title: job.title, status: job.status ?? "" }} turningDown open={cancelOpen} onOpenChange={setCancelOpen} onLeft={onCancelled} />
        </Suspense>
      ) : null,
    };
  }
  if (!job || (!booked && !started)) return { actions: [], dialogs: null };
  const change = canAsk ? pending.data ?? null : null;
  const askedOfMe = !!change && change.responder_id === userId;
  const askedByMe = !!change && change.requested_by === userId;
  const canCancel = !job.helper_on_the_way_at;
  const actions: RowAction[] = [];
  if (canAsk && !askedOfMe) {
    actions.push({ key: "reschedule", label: askedByMe ? t("jw.askDifferentTime") : t("jw.askNewTime"), go: () => setAskOpen(true), inMenu: true });
  }
  if (canCancel) actions.push({ key: "helpr-cancel", label: t("jw.cancelJob"), go: () => setCancelOpen(true), danger: true, inMenu: true });
  const dialogs = askOpen || cancelOpen ? (
    <Suspense fallback={null}>
      <HelprPageExitDialogs job={job} userId={userId} askOpen={askOpen} onAskOpenChange={setAskOpen}
        cancelOpen={cancelOpen} onCancelOpenChange={setCancelOpen} onCancelled={onCancelled} started={started} />
    </Suspense>
  ) : null;
  return { actions, dialogs };
}
