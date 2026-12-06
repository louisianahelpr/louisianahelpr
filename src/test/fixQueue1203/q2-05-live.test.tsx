/**
 * Fix queue 1203, packet Q2-05: SHO-227. The open Shop dashboard (shopDashboardOrdersKey, its own key) refetches when
 * the live refresh runs (a new order or a buyer's withdrawal raises a notification), not only the badge.
 *
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |       queryClient.invalidateQueries({ queryKey: ["shops", "shop-orders", uid, "full"] }); |
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { shopDashboardOrdersKey } from "@/lib/shops/orders";
import { useNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";

const rig = vi.hoisted(() => ({ subs: new Map<string, () => void>() }));

vi.mock("@/hooks/useActivityData", () => ({
  CORE_STALE: 60_000,
  fetchPostedActivity: async () => ({ postedJobs: [], applicantCounts: {}, pendingApplicantCounts: {}, closedApplicantSummaries: {} }),
  fetchAppliedActivity: async () => ({ appliedApps: [], declinedJobIds: new Set(), helperReviewedJobIds: new Set() }),
}));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (k: string) => k === "shops",
  useFeatureStatus: (k: string) => ({ on: k === "shops", settled: true, lastAnswer: k === "shops" }),
}));
vi.mock("@/lib/userRealtimeBus", () => ({
  subscribeUserRealtime: (_uid: string, topic: string, cb: () => void) => {
    rig.subs.set(topic, cb);
    return () => rig.subs.delete(topic);
  },
}));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "not", "order", "limit", "in"]) q[m] = () => q;
  q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
      rpc: (name: string) => Promise.resolve({ data: name === "my_badge_reads" ? { backout: [], shop_orders: [] } : [], error: null }),
      from: () => q,
    },
  };
});

afterEach(() => {
  cleanup();
  rig.subs.clear();
});

describe("Q2-05 SHO-227: the open dashboard follows the live refresh", () => {
  it("SHO-227: a notification while the dashboard is open refetches the dashboard's own orders read", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
    const dashboardFetch = vi.fn(async () => []);
    // The bridge (live) and a mounted Shop dashboard reading shopDashboardOrdersKey (ShopDashboardView's own key).
    renderHook(() => {
      useNeedsYouTodos({ id: "u1" } as SupaUser, { live: true });
      useQuery({ queryKey: shopDashboardOrdersKey("u1"), queryFn: dashboardFetch, staleTime: 60_000 });
    }, { wrapper });
    await waitFor(() => expect(dashboardFetch).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(rig.subs.has("notifications:insert")).toBe(true));
    rig.subs.get("notifications:insert")!();
    // Coalesced over 400 ms, then one refresh.
    await waitFor(() => expect(dashboardFetch).toHaveBeenCalledTimes(2), { timeout: 2000 });
    // Inventory floor: the bridge listens on all three topics it always did.
    expect(rig.subs.size).toBeGreaterThan(2);
  });
});
