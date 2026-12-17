import { useEffect, useRef, useState } from "react";
import { PosterFinishSheet } from "@/components/jobs/PosterFinishSheet";
import { continueDayMissedOpen } from "@/lib/continueDayMissed";
import { posterFinishOpen, type PosterFinishDay, type PosterFinishJob } from "../../../../supabase/functions/_shared/posterFinish";
import { completionStalled } from "../../../../supabase/functions/_shared/stalledCompletion";
import type { PagePrimary } from "./posterPageActions";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import type { PosterPageFlows } from "./usePosterPageFlows";

/**
 * THE POSTER'S "MARK DONE AND RELEASE" ON THE JOB PAGE (owner 11-10, her job "Mow and Weed Eat" 7b1da54b showed only
 * "Change day" and "Message" after its continue day passed with no done from the Helpr).
 *
 * Offered while posterFinishOpen says so (the job page's mirror of the server's poster_finish_job_refusal): in
 * progress, one Helpr, money held, no done from the Helpr, no case open, and the day it was set for (its open continue
 * day's, else the job's own) has started. It leads the row; its confirm (PosterFinishSheet) names the amount, and the
 * release is the Posted card's own completeJob with `posterFinishes` (usePosterPageFlows.finish). Never while a refund
 * request waits (that panel is the next step, Q2694).
 * Guard: src/pages/jobs/jobPage/JobPage.test.tsx ("Yusef's job: the set day passed").
 *
 * FTU-0381 (fix queue 1203): offered is not the same as stuck. From the start time on, while the Helpr is driving
 * over or working, the release sits in More options; it leads the row only once the job is really stuck
 * (posterFinishStuck: the stalled sweep's own rule, completionStalled, on the open continue day's date if there is
 * one, else the job's), so a first-time poster never reads it as the next step mid-job.
 */
function posterFinishStuck(job: PosterFinishJob | null | undefined, day: PosterFinishDay, now: Date = new Date()): boolean {
  if (!job) return false;
  const openDay = day && (day.status === "proposed" || day.status === "set") && day.new_date ? day : null;
  return completionStalled({
    status: job.status ?? null,
    helper_completed_at: job.helper_completed_at ?? null,
    poster_completed_at: job.poster_completed_at ?? null,
    date_needed: openDay ? openDay.new_date : job.date_needed ?? null,
    start_time: openDay ? openDay.new_start_time : job.start_time ?? null,
    estimated_hours: job.estimated_hours ?? null,
  }, now);
}

export function usePosterFinish({
  job,
  enabled,
  day,
  helperFirst,
  flows,
  refundOpen,
  notArrived = false,
}: {
  job: (PosterFinishJob & { title: string; budget?: number | null; urgent_fee?: number | null }) | null | undefined;
  /** The poster only. */
  enabled: boolean;
  /** The job's open continue day (useContinueDayActions' row). */
  day: PosterFinishDay;
  helperFirst: string | null;
  flows: PosterPageFlows;
  refundOpen: boolean;
  /** The Helpr never checked in (no-show waits): the confirm warns before releasing (audit 11-21, G15). */
  notArrived?: boolean;
}): { lead: PagePrimary | null; inMenu: PagePrimary | null; sheet: React.ReactNode } {
  const [open, setOpen] = useState(false);
  // JOB-301: the sheet stays open reading "Releasing…" and closes when the release finishes (busy true, then false).
  const wasCompleting = useRef(false);
  useEffect(() => {
    if (wasCompleting.current && !flows.completing) setOpen(false);
    wasCompleting.current = flows.completing;
  }, [flows.completing]);
  if (!enabled || !job || refundOpen || !posterFinishOpen(job, day)) return { lead: null, inMenu: null, sheet: null };
  // The approve sheet's rule (InProgressStep): the job price is the whole release only with no rush fee.
  const jobPrice = !(job.urgent_fee && job.urgent_fee > 0) && job.budget ? Number(job.budget) : null;
  const onContinueDay = !!day && (day.status === "set" || day.status === "proposed");
  const finish: PagePrimary = { label: t("jp.markDoneRelease"), go: () => setOpen(true), disabled: !flows.ready || flows.completing };
  // FTU-0381: the lead only once the job is stuck; a no-show wait (Area 03 H1) or a job still under way: More options.
  const leads = !notArrived && posterFinishStuck(job, day);
  return {
    lead: leads ? finish : null,
    inMenu: leads ? null : finish,
    sheet: (
      <PosterFinishSheet
        open={open}
        onOpenChange={setOpen}
        jobTitle={job.title}
        helperFirst={helperFirst}
        jobPrice={jobPrice}
        onContinueDay={onContinueDay}
        missedOffered={!!day && day.status === "set" && continueDayMissedOpen({ status: day.status, new_date: day.new_date ?? "", new_start_time: day.new_start_time }, job.helper_completed_at)}
        busy={flows.completing}
        notArrived={notArrived}
        onConfirm={() => { flows.finish(); }}
      />
    ),
  };
}
