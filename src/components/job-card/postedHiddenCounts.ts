import { useMemo } from "react";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { appliedActivityBucket, jobIsUnfundedDraft, postedActivityBucket, postedCardCanHide, workingCardCanHide, workingChip } from "@/components/job-card/activityFilters";
import { useDismissedIds } from "@/pages/posts/useBulkDismiss";

/**
 * FTU-0247 (review 12-03): the posts header counted a cancelled post the poster had hidden, so "Cancelled 3" opened
 * on 1 card. A hidden post leaves its own bucket's count and All, the same way it leaves the list. Only a card
 * postedCardCanHide allows can be hidden (JOB-211), so a stale id on any other one changes nothing.
 */
export function countsLessHidden(
  counts: Record<string, number>,
  jobs: Job[],
  hidden: Set<string>,
  pendingApplicantCounts?: Record<string, number>,
): Record<string, number> {
  if (hidden.size === 0) return counts;
  let out: Record<string, number> | null = null;
  for (const j of jobs) {
    if (!hidden.has(j.id) || jobIsUnfundedDraft(j)) continue;
    const pending = pendingApplicantCounts?.[j.id] ?? 0;
    // JOB-201: a cancelled post still in Needs you can't be hidden, so it stays counted.
    if (!postedCardCanHide(j, pending)) continue;
    const bucket = postedActivityBucket(j, pending);
    out ??= { ...counts };
    out[bucket] = Math.max(0, (out[bucket] ?? 0) - 1);
    out.all = Math.max(0, (out.all ?? 0) - 1);
  }
  return out ?? counts;
}

/** JOB-211: the same for Jobs > Working, whose hidden set holds job ids. */
export function workingCountsLessHidden(counts: Record<string, number>, apps: AppliedApp[], hidden: Set<string>): Record<string, number> {
  if (hidden.size === 0) return counts;
  let out: Record<string, number> | null = null;
  for (const a of apps) {
    if (!hidden.has(a.job_id) || !workingCardCanHide(a)) continue;
    out ??= { ...counts };
    for (const key of ["all", appliedActivityBucket(a), workingChip(a)]) if (key) out[key] = Math.max(0, (out[key] ?? 0) - 1);
  }
  return out ?? counts;
}

/** JobListPage's Working counts with the hidden jobs taken out. */
export function useWorkingCountsLessHidden(counts: Record<string, number>, apps: AppliedApp[] | undefined): Record<string, number> {
  const hidden = useDismissedIds("applied");
  return useMemo(() => (apps ? workingCountsLessHidden(counts, apps, hidden) : counts), [counts, apps, hidden]);
}

/** JobListPage's posted counts with the hidden posts taken out. */
export function usePostedCountsLessHidden(counts: Record<string, number>, jobs: Job[], pendingApplicantCounts?: Record<string, number>): Record<string, number> {
  const hidden = useDismissedIds("posted");
  return useMemo(() => countsLessHidden(counts, jobs, hidden, pendingApplicantCounts), [counts, jobs, hidden, pendingApplicantCounts]);
}
