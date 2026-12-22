/**
 * JOB-013: the signed-out Jobs list reads past its first page, and a filter that only matches older jobs finds them
 * instead of saying "No jobs match".
 *
 * @mutate src/pages/home/useGuestJobFeed.ts | useEffect(() => { if (go) loadMore(); }, [go, loadMore, pagesRead]); | useEffect(() => {}, [go, loadMore, pagesRead]);
 * @mutate src/pages/home/useGuestJobFeed.ts | Math.max(moreAt, moreFailedAt) | moreAt
 * @mutate src/pages/home/useGuestJobFeed.ts | return listed === 0 && feed.hasMore && !feed.moreFailed; | return false;
 */
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";

const state = vi.hoisted(() => ({ rows: [] as Array<{ id: string; title: string; expires_at: string | null }>, froms: [] as number[], failFrom: -1 }));
vi.mock("@/pages/home/fetchGuestJobs", () => ({
  fetchGuestJobs: async (from = 0) => {
    state.froms.push(from);
    if (from === state.failFrom) throw new Error("offline");
    return state.rows.slice(from, from + 40);
  },
}));
import { guestFeedNeedsMore, useGuestFeedKeepsLooking, useGuestJobFeed } from "@/pages/home/useGuestJobFeed";

const row = (i: number, title = "Mow a lawn") => ({ id: `j${i}`, title, expires_at: null });
function run(match: (t: string) => boolean) {
  state.froms = [];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const seen: Array<{ n: number; looking: boolean; ready: boolean }> = [];
  const hook = renderHook(() => {
    const feed = useGuestJobFeed();
    const listed = feed.baseJobs.filter((j) => match(j.title));
    const looking = useGuestFeedKeepsLooking(feed, listed.length);
    seen.push({ n: listed.length, looking, ready: feed.status === "success" });
    return { feed, listed, looking };
  }, { wrapper });
  return { hook, seen };
}

describe("JOB-013: the guest feed has every page", () => {
  it("finds a match that is only on the third page, and never reads as empty on the way", async () => {
    expect(GUEST_JOBS_LIMIT).toBe(40);
    state.failFrom = -1;
    state.rows = Array.from({ length: 95 }, (_, i) => row(i, i === 90 ? "Hang a door" : undefined));
    const { hook, seen } = run((t) => t.includes("door"));
    await waitFor(() => expect(hook.result.current.listed.map((j) => j.id)).toEqual(["j90"]));
    expect(seen.filter((s) => s.ready && s.n === 0 && !s.looking)).toEqual([]);
    expect(state.froms).toEqual([0, 40, 80]);
    expect(hook.result.current.feed.hasMore).toBe(false);
  });

  it("unfiltered, reads one page until the list is scrolled, and lists each job once", async () => {
    state.failFrom = -1;
    state.rows = Array.from({ length: 60 }, (_, i) => row(i));
    state.rows[45] = row(3);
    const { hook } = run(() => true);
    await waitFor(() => expect(hook.result.current.listed.length).toBe(40));
    expect(state.froms).toEqual([0]);
    expect(hook.result.current.feed.hasMore).toBe(true);
    act(() => hook.result.current.feed.loadMore());
    await waitFor(() => expect(hook.result.current.listed.length).toBe(59));
    expect(hook.result.current.feed.hasMore).toBe(false);
  });

  it("a page that fails stops the search and says so, without looping", async () => {
    state.rows = Array.from({ length: 95 }, (_, i) => row(i));
    state.failFrom = 40;
    const { hook } = run(() => false);
    await waitFor(() => expect(hook.result.current.feed.moreFailed).toBe(true));
    expect(hook.result.current.looking).toBe(false);
    expect(state.froms).toEqual([0, 40]);
    expect(guestFeedNeedsMore({ listed: 0, hasMore: true, loading: false, failed: true })).toBe(false);
  });

  it("Try again after a failed page reads that page again and finds the match", async () => {
    state.rows = Array.from({ length: 95 }, (_, i) => row(i, i === 90 ? "Hang a door" : undefined));
    state.failFrom = 40;
    const { hook } = run((t) => t.includes("door"));
    await waitFor(() => expect(hook.result.current.feed.moreFailed).toBe(true));
    state.failFrom = -1;
    await new Promise((r) => setTimeout(r, 5));
    await act(() => hook.result.current.feed.refetch());
    await waitFor(() => expect(hook.result.current.listed.map((j) => j.id)).toEqual(["j90"]));
    expect(hook.result.current.feed.moreFailed).toBe(false);
  });
});
