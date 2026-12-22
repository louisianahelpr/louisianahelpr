import { useCallback, useEffect, useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";
import type { EnrichedJob } from "@/components/dashboard/types";
import { fetchGuestJobs } from "./fetchGuestJobs";

/** With fewer matches than this on screen, the next page is read without waiting for a scroll. */
export const GUEST_FEED_THIN = 10;

/**
 * Whether the guest feed should read its next page now: a filter or search that matched little so far may match
 * further down, so "No jobs match" is only said once every page is in (JOB-013).
 */
export function guestFeedNeedsMore(i: { listed: number; hasMore: boolean; loading: boolean; failed: boolean }): boolean {
  return i.hasMore && !i.loading && !i.failed && i.listed < GUEST_FEED_THIN;
}

/**
 * The signed-out Jobs list, every page of it (JOB-013). The first page is the read the entry prefetches and stays its
 * own query, so the first paint is unchanged. The rest are read from the scroll sentinel or while a filter leaves the
 * list thin, never up front. Before this the guest list stopped at the newest GUEST_JOBS_LIMIT jobs, and a filter that
 * only matched older ones said "No jobs match". Guard: src/test/guestFeedPages1221.test.tsx.
 */
export function useGuestJobFeed() {
  const first = useQuery({
    queryKey: queryKeys.dashboard.guestJobs(),
    // The read, the prefetch hand-over and each crew's open-spot count (Q1409).
    queryFn: () => fetchGuestJobs(),
    staleTime: 60 * 1000,
  });
  const more = useInfiniteQuery({
    queryKey: queryKeys.dashboard.guestJobsMore(),
    queryFn: ({ pageParam }) => fetchGuestJobs(pageParam),
    initialPageParam: GUEST_JOBS_LIMIT,
    getNextPageParam: (last, _pages, from) => (last.length >= GUEST_JOBS_LIMIT ? from + GUEST_JOBS_LIMIT : undefined),
    enabled: false,
    staleTime: 60 * 1000,
  });
  const firstRows = first.data;
  const morePages = more.data?.pages;
  const firstFull = (firstRows?.length ?? 0) >= GUEST_JOBS_LIMIT;
  const hasMore = firstFull && (morePages ? more.hasNextPage : true);

  // Pages are offsets, so a job posted between two reads moves a row onto the next page: each job is listed once.
  const baseJobs = useMemo<EnrichedJob[]>(() => {
    const now = new Date();
    const seen = new Set<string>();
    return [...(firstRows ?? []), ...(firstFull ? morePages?.flat() ?? [] : [])].filter((j) => {
      if (seen.has(j.id) || (j.expires_at && new Date(j.expires_at) <= now)) return false;
      seen.add(j.id);
      return true;
    });
  }, [firstRows, firstFull, morePages]);

  const { refetch: refetchFirst, dataUpdatedAt: firstAt } = first;
  const { refetch: refetchMore, fetchNextPage, dataUpdatedAt: moreAt, errorUpdatedAt: moreFailedAt } = more;
  // A fresh first page shifts every offset after it, so the pages already read follow it. A page that failed counts as
  // tried, so "Try again" and pull-to-refresh read it again too (the error would otherwise stay).
  const moreTriedAt = Math.max(moreAt, moreFailedAt);
  const pagesBehind = firstFull && moreTriedAt > 0 && firstAt > moreTriedAt;
  useEffect(() => { if (pagesBehind) void refetchMore(); }, [pagesBehind, refetchMore]);

  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const refetch = useCallback(async () => { await refetchFirst(); }, [refetchFirst]);
  return {
    baseJobs, hasMore, loadMore, refetch,
    loadingMore: more.isFetching,
    pagesRead: morePages?.length ?? 0,
    moreFailed: more.isError,
    status: first.status, fetchStatus: first.fetchStatus, isError: first.isError,
  };
}

/** Reads on while the filtered list is thin. True while nothing is listed yet and pages are still coming. */
export function useGuestFeedKeepsLooking(feed: ReturnType<typeof useGuestJobFeed>, listed: number): boolean {
  const go = guestFeedNeedsMore({ listed, hasMore: feed.hasMore, loading: feed.loadingMore, failed: feed.moreFailed });
  const { loadMore, pagesRead } = feed;
  // Keyed on the pages read too, so a page that lands without a render in between still leads to the next one.
  useEffect(() => { if (go) loadMore(); }, [go, loadMore, pagesRead]);
  return listed === 0 && feed.hasMore && !feed.moreFailed;
}
