import { lazy, Suspense, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { useContinueDay } from "@/hooks/useContinueDays";
import { CONTINUE_DAY_LABEL } from "@/lib/continueDay";
import { wordInLang } from "@/lib/i18n/inLang";
import type { TrackingData } from "@/components/JobTracking";
import type { Job } from "@/components/job-card/activityConstants";
import { helperProgress } from "./helperProgress";

// Off the card's first paint: the day strip and time wheel load on the first tap.
const ContinueDaySheet = lazy(() => import("@/components/jobs/ContinueDaySheet").then((m) => ({ default: m.ContinueDaySheet })));

/**
 * FTU-0533 (fix queue 12-03 Q3-22): "Not finished? Set a day" was only in the job page's "..." menu
 * (useContinueDayActions), so a Helpr running the day from the Working card had no way to say "I couldn't finish today"
 * and the next move was "Mark it done" on unfinished work. The card's More now carries the same button, on the same
 * rule as the job page's Helpr side: a solo job under way, no open dispute, work started on day 1 (or a day already
 * asked for), and not once the Helpr marked it done. It opens the same ContinueDaySheet (side "helpr").
 */
export function useHelprSetDay({
  job,
  posterName,
  initialTracking,
}: {
  job: Job;
  posterName?: string | null;
  initialTracking?: TrackingData | null;
}): { chip: ReactNode; sheet: ReactNode; hint: ReactNode } {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const arrived = !!(job.helper_arrived_at || job.helper_arrival_verified_at || job.poster_confirmed_arrival_at);
  const live = job.status === "in_progress" && !job.has_active_dispute && !job.is_group_job && arrived && !job.helper_completed_at;
  // The job page's own read (same key), so the card adds no second fetch.
  const row = useContinueDay(job.id, live);
  const workStarted = helperProgress(job, initialTracking?.status).workUnderway;
  if (!live || !(workStarted || row)) return { chip: null, sheet: null, hint: null };
  const label = row ? wordInLang("jw.setDayAskDifferent", "Ask for a different day") : wordInLang("jw.setDayChip", CONTINUE_DAY_LABEL);
  const otherFirst = posterName?.trim().split(/\s+/)[0] || null;
  return {
    chip: <JobActionChip key="continue-set-day" icon={CalendarClock} label={label} tone="neutral" onClick={() => setOpen(true)} />,
    sheet: open ? (
      <Suspense fallback={null}>
        <ContinueDaySheet
          open={open}
          onOpenChange={setOpen}
          jobId={job.id}
          side="helpr"
          otherFirst={otherFirst}
          onSaved={() => void queryClient.invalidateQueries({ queryKey: ["job-continue-day", job.id] })}
          title={row ? "Ask for a different day" : undefined}
        />
      </Suspense>
    ) : null,
    // Only before any day is asked for: once one is, the tracker's own line says where it stands.
    hint: row ? null : (
      <p className="font-sans text-center text-ds-13 text-muted-foreground" data-testid="set-day-hint">
        {wordInLang("jw.setDayHint", "Couldn't finish today? More → Not finished? Set a day.")}
      </p>
    ),
  };
}
