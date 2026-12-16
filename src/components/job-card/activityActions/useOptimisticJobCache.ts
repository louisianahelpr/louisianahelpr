import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { queryKeys } from "@/lib/queryKeys";
import type { PostedActivity, AppliedActivity } from "@/hooks/useActivityData";
import type { Job } from "@/components/job-card/activityConstants";
import type { ActivitySnapshot, OptimisticJobCache } from "./types";

/**
 * Optimistic cache helpers for the Activity page.
 *
 * Money-path handlers patch the cached activity data *before* the Supabase
 * write lands so the card moves to its new state instantly. The helper patches
 * every place a job appears in the cache — the poster's `postedJobs` row in the
 * "posted" core AND any `appliedApps[].job` referencing it in the "applied"
 * core — returns a snapshot of the job's patched fields in each for rollback (JOB-225), and skips a cache that isn't
 * there (the write still runs, it just isn't optimistic). On error the caller
 * restores those fields; on success refresh()/realtime reconciles the truth.
 *
 * Both cores are patched even though only one tab is on screen: the other tab's
 * core is warmed on idle, and a stale job row there would be shown the moment
 * the user switched.
 */
export function useOptimisticJobCache(user: SupaUser | null): OptimisticJobCache {
  const queryClient = useQueryClient();

  const optimisticallyPatchJob = useCallback(
    (jobId: string, patch: Partial<Job>): ActivitySnapshot | undefined => {
      if (!user) return undefined;
      const postedKey = queryKeys.activity.posted(user.id);
      const appliedKey = queryKeys.activity.applied(user.id);
      // Q2812: Home and the nav badge read the LEAN posted core under its own key; patch it too, or a to-do the
      // poster just answered on the job page stays on Home until the refetch.
      const postedLeanKey = queryKeys.activity.postedLean(user.id);
      const posted = queryClient.getQueryData<PostedActivity>(postedKey);
      const postedLean = queryClient.getQueryData<PostedActivity>(postedLeanKey);
      const applied = queryClient.getQueryData<AppliedActivity>(appliedKey);
      if (!posted && !postedLean && !applied) return undefined;

      // JOB-225: stop a refetch already in flight (the realtime-debounced one) from landing on top of the patch and
      // flipping the card back. Only caches that hold data: cancelling a first load would leave it with nothing.
      // Not awaited: the callers use the snapshot at once, and cancel() aborts synchronously enough for the write.
      for (const [key, had] of [[postedKey, posted], [postedLeanKey, postedLean], [appliedKey, applied]] as const) {
        if (had) void queryClient.cancelQueries({ queryKey: key, exact: true });
      }

      // The snapshot is THIS job's own fields that the patch overwrites, per core, so a rollback puts back only those
      // and keeps anything fresher a refetch brought in for other jobs or other fields meanwhile.
      const pick = (j: Partial<Job> | null | undefined): Partial<Job> | undefined => {
        if (!j) return undefined;
        const out: Partial<Job> = {};
        for (const k of Object.keys(patch) as (keyof Job)[]) (out as Record<string, unknown>)[k] = j[k];
        return out;
      };
      const before = {
        posted: pick(posted?.postedJobs.find((j) => j.id === jobId)),
        postedLean: pick(postedLean?.postedJobs.find((j) => j.id === jobId)),
        applied: pick(applied?.appliedApps.find((a) => a.job_id === jobId && a.job)?.job as Partial<Job> | undefined),
      };

      for (const [key, had] of [[postedKey, posted], [postedLeanKey, postedLean]] as const) {
        if (!had) continue;
        queryClient.setQueryData<PostedActivity>(key, (prev) =>
          prev
            ? { ...prev, postedJobs: prev.postedJobs.map((j) => (j.id === jobId ? { ...j, ...patch } : j)) }
            : prev,
        );
      }
      if (applied) {
        queryClient.setQueryData<AppliedActivity>(appliedKey, (prev) =>
          prev
            ? {
                ...prev,
                appliedApps: prev.appliedApps.map((a) =>
                  a.job_id === jobId && a.job ? { ...a, job: { ...a.job, ...patch } } : a,
                ),
              }
            : prev,
        );
      }
      return { jobId, before };
    },
    [user, queryClient],
  );

  // Rollback on error: put back this job's own patched fields in each core, then refetch the truth.
  const rollbackActivity = useCallback(
    (snapshot: ActivitySnapshot | undefined) => {
      if (!user || !snapshot) return;
      const { jobId, before } = snapshot;
      for (const [key, old] of [
        [queryKeys.activity.posted(user.id), before.posted],
        [queryKeys.activity.postedLean(user.id), before.postedLean],
      ] as const) {
        if (!old) continue;
        queryClient.setQueryData<PostedActivity>(key, (prev) =>
          prev ? { ...prev, postedJobs: prev.postedJobs.map((j) => (j.id === jobId ? { ...j, ...old } : j)) } : prev,
        );
      }
      if (before.applied) {
        const old = before.applied;
        queryClient.setQueryData<AppliedActivity>(queryKeys.activity.applied(user.id), (prev) =>
          prev
            ? { ...prev, appliedApps: prev.appliedApps.map((a) => (a.job_id === jobId && a.job ? { ...a, job: { ...a.job, ...old } } : a)) }
            : prev,
        );
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.activity.all });
    },
    [user, queryClient],
  );

  return { optimisticallyPatchJob, rollbackActivity };
}
