import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { queryKeys } from "@/lib/queryKeys";
import { readDismissedJobIds, writeDismissedJobIds } from "@/lib/dismissedJobsStorage";
import type { EnrichedJob } from "@/components/dashboard/types";

type UseDashboardSideQueriesArgs = {
  userId: string | undefined;
  allJobs: EnrichedJob[];
  /** True while the feed still has unread pages. The prune waits until the
   *  whole feed is loaded (JOB-004): allJobs holds only the loaded pages, so
   *  a job dismissed on page 2 would otherwise be dropped once page 1 loads. */
  hasNextPage?: boolean;
};

// Secondary dashboard data — the assorted read-only queries and the
// saved/dismissed job-id state that hang off the dashboard but aren't part of
// the primary feed pipeline (useDashboardData) or the apply flow.
export function useDashboardSideQueries({ userId, allJobs, hasNextPage = true }: UseDashboardSideQueriesArgs) {
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());

  // Inactive subscriber nudge — if a paid helper hasn't applied to
  // anything in 7+ days, surface a gentle "your sub is paying for
  // itself when you apply" banner. Caps the cost-justification at the
  // moment the user is checking the feed.
  //
  // Only paid, non-expired subscribers should trigger the lookup — that
  // gate becomes the query's `enabled` flag so free/expired users never
  // pay for the `applications` fetch.
  // FTU-0374: per account (dismissedJobsStorage), re-read when the signed-in account changes.
  const [dismissedJobIds, setDismissedJobIds] = useState<Set<string>>(() => new Set(readDismissedJobIds(userId)));
  const [dismissedFor, setDismissedFor] = useState(userId);
  if (dismissedFor !== userId) {
    setDismissedFor(userId);
    setDismissedJobIds(new Set(readDismissedJobIds(userId)));
  }

  // Prune stale dismissed IDs that no longer correspond to any live job.
  // Stops the "I dismissed this 6 months ago and now it's silently hiding
  // a new feed" failure mode AND keeps localStorage from growing forever.
  // Runs once `allJobs` is populated AND every page is loaded (JOB-004):
  // pruning against a partial feed deleted dismissals from later pages.
  useEffect(() => {
    if (hasNextPage || allJobs.length === 0 || dismissedJobIds.size === 0) return;
    const liveIds = new Set(allJobs.map((j) => j.id));
    const pruned = new Set<string>();
    let didPrune = false;
    for (const id of dismissedJobIds) {
      if (liveIds.has(id)) {
        pruned.add(id);
      } else {
        didPrune = true;
      }
    }
    if (didPrune) {
      setDismissedJobIds(pruned);
      writeDismissedJobIds(userId, pruned);
    }

  }, [allJobs.length, hasNextPage]);

  // Load saved job IDs — cached via React Query so the lookup isn't
  // re-run on every Dashboard mount. The result seeds the local
  // `savedJobIds` state (below), which handleToggleSave mutates
  // optimistically as the user saves/unsaves jobs.
  // `isError` is kept, not just `data` (Q1701): a failed read left
  // savedJobIds an empty Set, and the saved-only feed then said "Nothing saved
  // yet" over a list it never managed to read. The error itself still reaches
  // report() through QueryCache.onError.
  const {
    data: savedJobsData,
    isError: savedJobsError,
    isFetching: savedJobsFetching,
    refetch: refetchSavedJobs,
  } = useQuery({
    queryKey: queryKeys.dashboard.savedJobs(userId),
    queryFn: async () => {
      const data = unwrap(await supabase
        .from("saved_jobs")
        .select("job_id")
        .eq("user_id", userId!));
      return (data ?? []).map((d: { job_id: string }) => d.job_id);
    },
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
  useEffect(() => {
    if (savedJobsData) setSavedJobIds(new Set(savedJobsData));
  }, [savedJobsData]);

  // Upcoming booked job — nearest accepted or in-progress job where the
  // current user is the helper. Surfaced as a reminder card on the dashboard
  // so helpers don't forget their active commitments.
  const { data: upcomingJob = null } = useQuery({
    queryKey: ["helper_upcoming_job", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("jobs")
        .select("id, title, date_needed, start_time, status")
        .eq("helper_id", userId!)
        .in("status", ["accepted", "in_progress"])
        .order("date_needed", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) {
        // Null (no reminder card) is the safe degrade, but warn-report it —
        // silently dropping the error hid a broken query behind "no
        // upcoming jobs".
        report(error, { severity: "warning", tags: { source: "useDashboardSideQueries.upcomingJob" } });
        return null;
      }
      return data;
    },
    enabled: !!userId,
    staleTime: 2 * 60 * 1000,
  });

  return {
    upcomingJob,
    savedJobIds,
    savedRead: {
      // Failed with nothing read yet. After one good read a later failed
      // refetch keeps that data, which is still the viewer's real saved list.
      failed: savedJobsError && savedJobsData === undefined,
      onRetry: () => { void refetchSavedJobs(); },
      retrying: savedJobsFetching === true,
      total: savedJobIds.size,
    },
    setSavedJobIds,
    dismissedJobIds,
    setDismissedJobIds,
  };
}
