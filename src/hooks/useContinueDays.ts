import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { fetchContinueDay, fetchContinueDays } from "@/lib/continueDayReads";
import type { ContinueDay } from "@/lib/continueDayWords";
import { continueDaysFromCores } from "@/lib/activityCoreContinueDays";

const NONE: Readonly<Record<string, ContinueDay>> = Object.freeze({});

/**
 * JOB-278: how often an OPEN card or job page re-reads its job's continue day while it is live (in progress), so a
 * day the other side just proposed or answered shows without a remount. Only while the screen is visible (react-query
 * pauses intervals in a background tab); one small read per open job. job_continue_days is not in the realtime
 * publication, and a new channel per open card was more than this needs.
 */
export const CONTINUE_DAY_REFRESH_MS = 20_000;

/** The job ids of `rows` under way: only an in-progress job can continue on another day. */
export function inProgressJobIds(jobs: readonly ({ id: string; status?: string | null } | null | undefined)[]): string[] {
  return [...new Set(jobs.filter((j): j is { id: string; status?: string | null } => !!j && j.status === "in_progress").map((j) => j.id))].sort();
}

/**
 * The active continue days (owner 2026-11-01, "continue another day") of the member's jobs under way, by job id.
 * Home and the to-do list share this read (one key), so Next up, Live now, Waiting and Coming up read the same day.
 */
export function useContinueDays(jobIds: readonly string[]): Readonly<Record<string, ContinueDay>> {
  // The first answer of the key comes with the activity cores the same load read (get_my_activity_cores
  // 'active_continue_days', src/lib/activityCoreContinueDays.ts), dated by when they answered; every later read
  // (an invalidation, staleness) is fetchContinueDays, so an older cores answer never overwrites a newer one.
  const first = jobIds.length > 0 ? continueDaysFromCores(jobIds) : undefined;
  const q = useQuery({
    queryKey: ["job-continue-days", jobIds.join(",")],
    queryFn: () => fetchContinueDays(jobIds),
    enabled: jobIds.length > 0,
    staleTime: 30_000,
    initialData: first?.days,
    initialDataUpdatedAt: first?.at,
  });
  return q.data ?? NONE;
}

/** Never fetches (every read through it is disabled): the tracker also mounts where no QueryClientProvider is set. */
const IDLE_CLIENT = new QueryClient();

/**
 * One job's active continue day: the job page's own read (same key), for the Working card and its open tracker
 * (JobTracking also mounts outside a QueryClientProvider: there it reads nothing and the step is unchanged).
 */
export function useContinueDay(jobId: string | null | undefined, enabled: boolean): ContinueDay | null {
  const client = useContext(QueryClientContext);
  const q = useQuery({
    queryKey: ["job-continue-day", jobId ?? ""],
    queryFn: () => fetchContinueDay(jobId!),
    enabled: enabled && !!jobId && !!client,
    staleTime: 30_000,
    // JOB-278: the other side's proposal or answer reaches an open card without a remount.
    refetchInterval: CONTINUE_DAY_REFRESH_MS,
  }, client ?? IDLE_CLIENT);
  return q.data ?? null;
}
