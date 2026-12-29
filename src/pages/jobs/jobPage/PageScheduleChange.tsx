/**
 * W-RESCHED (walk 12-29): a new date or time asked for on a booked job, ON THE JOB PAGE, both sides. The asked person
 * reads the new time with Accept, Decline and Suggest another time; the one who asked reads that it waits, with Withdraw
 * request. It was only on the Working and Posted cards, and the notice opens this page: a Helpr asked to move the date
 * found nothing to answer, and the request lapses at the original start.
 * The cards' own block (ScheduleChangeControl), its read shared by its query key. Nothing when no request is open.
 * Guard: JobPage.test.tsx ("a new date asked for").
 */
import { ScheduleChangeControl, usePendingScheduleChange } from "@/components/schedule/ScheduleChangeControl";
import { scheduleChangeAllowed } from "@/components/series/JobSeriesCardControls";
import type { NextStepValue } from "@/lib/nextStepWords";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { CARD } from "./blankCard";
import type { JobPageRow } from "./useJobPage";

type Side = "poster" | "helper";

export function usePageScheduleChange(job: JobPageRow | undefined, userId: string, side: Side | null): { step: NextStepValue | null; open: boolean } {
  const { t } = useLanguage();
  const allowed = !!job && !!side && scheduleChangeAllowed({ ...job, status: job.status ?? "" }, userId, side);
  const { data } = usePendingScheduleChange(job?.id ?? "", allowed);
  const open = allowed && !!data;
  // The one next step while it waits on this person, as the cards' own line says it (new_time_asked).
  return { open, step: open && data?.responder_id === userId ? { who: "you", text: t("jw.sc.answerNew") } : null };
}

export function PageScheduleChange({ job, userId, side, otherFirst }: { job: JobPageRow; userId: string; side: Side; otherFirst: string | null }) {
  return (
    <section data-job-schedule-change="" className={`${CARD} overflow-hidden [&>[data-schedule-change]]:border-t-0 [&>[data-schedule-change]]:py-4 lg:col-start-1`}>
      <ScheduleChangeControl jobId={job.id} jobTitle={job.title} userId={userId} dateNeeded={job.date_needed as string}
        startTime={job.start_time ?? null} hideAsk otherFirst={otherFirst} viewer={side} />
    </section>
  );
}
