/**
 * Fix queue 1203, Q5-100 FTU-1753 (review pass): the to-do list re-derives when the 30-minute done floor ends.
 *
 * Before: useNeedsYouTodos memoized the derivation on its data alone, so a Helpr who sat on Home past the floor never
 * got "Mark it done" back (on Home or the dock badge) until some read refetched. The hook now sets a timer for the
 * soonest clock change (nextTodoChangeAt) and re-derives then. Real timers: the floor here ends ~0.5 s after mount.
 *
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts | const timer = setTimeout(() => setClock(Date.now()), wait); | const timer = setTimeout(() => {}, wait);
 */
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";

const fx = vi.hoisted(() => ({ arrivedAt: "" }));

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useActivityData", () => ({
  CORE_STALE: 60 * 60_000,
  fetchPostedActivity: async () => ({ postedJobs: [], pendingApplicantCounts: {} }),
  fetchAppliedActivity: async () => ({
    appliedApps: [{
      id: "a1", job_id: "j1", helper_id: "me", status: "accepted", posterName: "Ana",
      job: {
        id: "j1", title: "Haul off an old couch", status: "in_progress", payment_status: "escrow", helper_id: "me",
        customer_id: "p", date_needed: "2099-01-02", start_time: null, helper_confirmed_at: "2098-12-30T00:00:00Z",
        helper_on_the_way_at: fx.arrivedAt, helper_arrived_at: fx.arrivedAt, poster_confirmed_arrival_at: fx.arrivedAt,
        poster_confirmed_working_at: null, helper_completed_at: null, poster_completed_at: null, is_group_job: false,
        proof_before_urls: ["before.jpg"], proof_after_urls: [],
      },
    }],
  }),
}));
vi.mock("@/lib/backoutNotices", () => ({
  backoutNoticeApplies: () => false,
  backoutNoticesKey: (u: string) => ["activity", "backout", u],
  useBackoutNotices: () => new Map(),
}));
vi.mock("@/lib/badgeReads", () => ({ fetchBadgeReads: async () => ({ backout: true }) }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/hooks/useContinueDays", () => ({ inProgressJobIds: () => [], useContinueDays: () => ({}) }));
vi.mock("@/integrations/supabase/client", async () => (await import("../helpers/emptySupabaseClient")).emptySupabaseModule());

import { loadHomeDerive, useNeedsYouTodos } from "@/pages/home/homeDashboard/useNeedsYouTodos";

describe("Q5-100 FTU-1753 the list follows the clock", () => {
  it("FTU-1753 Mark it done comes back under Needs you when the floor ends, with no refetch", async () => {
    await loadHomeDerive();
    // Arrived 29 min 59.5 s ago: the floor holds Mark it done for another half second.
    fx.arrivedAt = new Date(Date.now() - 30 * 60_000 + 500).toISOString();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const { result } = renderHook(() => useNeedsYouTodos({ id: "me" } as SupaUser), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.todos.map((t) => t.id)).toEqual([]);
    const fetches = qc.getQueryCache().findAll().map((q) => q.state.dataUpdateCount).reduce((a, b) => a + b, 0);
    await waitFor(() => expect(result.current.todos.map((t) => t.id)).toEqual(["a-a1"]), { timeout: 4_000 });
    // Nothing was read again: the clock alone brought it back.
    expect(qc.getQueryCache().findAll().map((q) => q.state.dataUpdateCount).reduce((a, b) => a + b, 0)).toBe(fetches);
  });
});
