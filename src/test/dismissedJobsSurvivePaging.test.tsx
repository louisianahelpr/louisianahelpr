/**
 * JOB-004: a job dismissed on page 2 or later must survive page 1 loading.
 * The prune that drops dismissed ids no longer in the feed ran against the
 * loaded pages only, so it deleted every dismissal that wasn't on them.
 * It now waits until the whole feed is loaded (hasNextPage false).
 * @mutate src/pages/home/useDashboardSideQueries.ts | if (hasNextPage \|\| allJobs.length === 0 | if (allJobs.length === 0
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { EnrichedJob } from "@/components/dashboard/types";

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined, isError: false, isFetching: false, refetch: vi.fn() }),
}));

import { useDashboardSideQueries } from "@/pages/home/useDashboardSideQueries";
import { safeStorage } from "@/lib/safeStorage";

const job = (id: string) => ({ id }) as unknown as EnrichedJob;
// FTU-0374: the list is stored per account (dismissedJobsStorage.ts).
const KEY = "helpr_dismissed_jobs_u1";

describe("dismissed jobs and the paged feed (JOB-004)", () => {
  beforeEach(() => safeStorage.setItem(KEY, JSON.stringify(["on-page-1", "on-page-2"])));
  afterEach(() => safeStorage.removeItem(KEY));

  it("keeps a page-2 dismissal while later pages are still unread", () => {
    const { result } = renderHook(() =>
      useDashboardSideQueries({ userId: "u1", allJobs: [job("on-page-1"), job("other")], hasNextPage: true }),
    );
    expect([...result.current.dismissedJobIds].sort()).toEqual(["on-page-1", "on-page-2"]);
    expect(JSON.parse(safeStorage.getItem(KEY) ?? "[]").sort()).toEqual(["on-page-1", "on-page-2"]);
  });

  it("prunes ids that are gone once the whole feed is loaded", () => {
    const { result } = renderHook(() =>
      useDashboardSideQueries({ userId: "u1", allJobs: [job("on-page-1"), job("other")], hasNextPage: false }),
    );
    expect([...result.current.dismissedJobIds]).toEqual(["on-page-1"]);
    expect(JSON.parse(safeStorage.getItem(KEY) ?? "[]")).toEqual(["on-page-1"]);
  });
});
