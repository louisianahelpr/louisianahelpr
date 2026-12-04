import { useMemo } from "react";
import type { Job } from "@/components/job-card/activityConstants";
import { jobIsUnfundedDraft, postedActivityBucket } from "@/components/job-card/activityFilters";
import { useDismissedIds } from "@/pages/posts/useBulkDismiss";

/**
 * FTU-0247 (review 12-03): the posts header counted a cancelled post the poster had hidden, so "Cancelled 3" opened
 * on 1 card. A hidden post leaves its own bucket's count and All, the same way it leaves the list. Only a settled cancelled
 * post can be hidden (PostedJobsTab), so a stale id on any other status changes nothing.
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
    if (j.status !== "cancelled" || !hidden.has(j.id) || jobIsUnfundedDraft(j)) continue;
    const bucket = postedActivityBucket(j, pendingApplicantCounts?.[j.id] ?? 0);
    // JOB-201: a cancelled post still in Needs you can't be hidden (PostedJobsTab), so it stays counted.
    if (bucket === "needs_you") continue;
    out ??= { ...counts };
    out[bucket] = Math.max(0, (out[bucket] ?? 0) - 1);
    out.all = Math.max(0, (out.all ?? 0) - 1);
  }
  return out ?? counts;
}

/** JobListPage's posted counts with the hidden posts taken out. */
export function usePostedCountsLessHidden(counts: Record<string, number>, jobs: Job[], pendingApplicantCounts?: Record<string, number>): Record<string, number> {
  const hidden = useDismissedIds("posted");
  return useMemo(() => countsLessHidden(counts, jobs, hidden, pendingApplicantCounts), [counts, jobs, hidden, pendingApplicantCounts]);
}
