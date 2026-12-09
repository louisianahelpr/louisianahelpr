import { useEffect, useMemo } from "react";
import type { InfiniteData } from "@tanstack/react-query";
import type { GuestJobsPage } from "@/lib/guestJobsQuery";
import type { EnrichedJob } from "@/components/dashboard/types";

/**
 * JOB-013 (fix queue 12-03): the guest feed reads open jobs a page at a time (fetchGuestJobs). This joins the pages
 * into one list (a job that moved between pages while they loaded is listed once) and says how many rows the LAST
 * page read (its own `rowsRead`): under GUEST_JOBS_LIMIT means the list is complete, which is what the "N+ open jobs" label, the sheet's
 * count and the end card already ask (`readCount`).
 */
export function useGuestJobPages(data: InfiniteData<GuestJobsPage<EnrichedJob>, number> | undefined): { baseJobs: EnrichedJob[]; lastRead: number } {
  return useMemo(() => {
    const pages = data?.pages ?? [];
    const seen = new Set<string>();
    const baseJobs: EnrichedJob[] = [];
    for (const page of pages) {
      for (const job of page.jobs) {
        if (seen.has(job.id)) continue;
        seen.add(job.id);
        baseJobs.push(job);
      }
    }
    const last = pages[pages.length - 1];
    return { baseJobs, lastRead: last ? last.rowsRead : 0 };
  }, [data]);
}

/**
 * JOB-013: search and filters run over the jobs read so far, so while one is on, read the rest of the board. Without
 * it a guest who searched got "No jobs match" whenever the matches were older than the newest 40.
 */
export function useGuestPagingForFilters({ hasFilters, hasNextPage, isFetchingNextPage, fetchNextPage }: {
  hasFilters: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}): void {
  useEffect(() => {
    if (hasFilters && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasFilters, hasNextPage, isFetchingNextPage, fetchNextPage]);
}
