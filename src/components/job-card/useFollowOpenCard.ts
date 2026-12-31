import { useEffect, useMemo, useRef } from "react";
import type { AppliedApp, Job } from "./activityConstants";
import { jobIsUnfundedDraft, postedActivityBucket, workingChip } from "./activityFilters";

/**
 * AN OPEN CARD FOLLOWS ITS JOB INTO ITS NEW BUCKET (e2e-journeys 41728838626, 11-03).
 *
 * The Helpr opened the revision job from `/jobs?tab=working&job=<id>&open=1`. The first list read was a beat
 * behind, so the link resolved it to Waiting and the card opened there. Seconds later the list refreshed, the
 * job (now revision_requested) moved to Needs you, and the open card vanished from under the Helpr: the Waiting
 * filter stayed selected and the screen showed only other jobs. The same thing happens whenever a job changes
 * bucket while its card is open (the other side acts, a realtime refresh lands).
 *
 * Rule: when a card that is OPEN, and was showing in the selected bucket, moves to a different bucket, the
 * selected bucket follows it. Cards that were not showing (open under another bucket earlier) never move the
 * filter, and "all" shows every bucket, so it never needs to move.
 *
 * A LINKED CARD FOLLOWS TOO, ONCE (e2e-journeys 52564987270, 12-29). A `?job=` link resolves against the list as it is
 * on the device, which can be older than the job: a poster reported a no-show, and the link back to that job still read
 * it as "in progress, on the way" (Waiting). The fresh list put the reopened job in Needs you and the card the link
 * named was gone, though nobody had opened it. So the linked card counts as open until its first move; after that only
 * an open card moves the filter.
 */
export function followedBucket(
  prev: ReadonlyMap<string, string>,
  open: ReadonlySet<string>,
  now: ReadonlyMap<string, string>,
  filter: string,
): string | null {
  if (filter === "all") return null;
  for (const id of open) {
    const was = prev.get(id);
    const is = now.get(id);
    if (was === filter && is && is !== filter) return is;
  }
  return null;
}

export function useFollowOpenCard(opts: {
  tab: "posted" | "applied";
  postedJobs: ReadonlyArray<Job>;
  appliedApps: ReadonlyArray<AppliedApp>;
  pendingApplicantCounts?: Record<string, number> | null;
  expandedJobIds: ReadonlySet<string>;
  statusFilter: string;
  setStatusFilter: (bucket: string) => void;
  /** The card a link opened: a JOB id on Posted, an APPLICATION id on Working (JobListPage's two highlight ids). */
  linkedId?: string | null;
}): void {
  const { tab, postedJobs, appliedApps, pendingApplicantCounts, expandedJobIds, statusFilter, setStatusFilter, linkedId = null } = opts;
  const linkedJobId = tab === "posted" ? linkedId : appliedApps.find((a) => a.id === linkedId)?.job_id ?? null;
  // Job id -> the bucket it is in right now, on this tab (Working cards open by JOB id too).
  const buckets = useMemo(() => {
    const m = new Map<string, string>();
    if (tab === "posted") {
      for (const j of postedJobs) {
        if (!jobIsUnfundedDraft(j)) m.set(j.id, postedActivityBucket(j, pendingApplicantCounts?.[j.id] ?? 0));
      }
    } else {
      // F107: Working follows its chips (not picked: All).
      for (const a of appliedApps) m.set(a.job_id, workingChip(a) ?? "all");
    }
    return m;
  }, [tab, postedJobs, appliedApps, pendingApplicantCounts]);
  const last = useRef<ReadonlyMap<string, string>>(new Map());
  /** The linked job whose one move was already followed. */
  const followedLink = useRef<string | null>(null);
  useEffect(() => {
    const linked = linkedJobId && followedLink.current !== linkedJobId ? new Set([linkedJobId]) : null;
    const byLink = linked && followedBucket(last.current, linked, buckets, statusFilter);
    const to = byLink ?? followedBucket(last.current, expandedJobIds, buckets, statusFilter);
    last.current = buckets;
    if (byLink) followedLink.current = linkedJobId;
    if (to) setStatusFilter(to);
  }, [buckets, expandedJobIds, statusFilter, setStatusFilter, linkedJobId]);
}
