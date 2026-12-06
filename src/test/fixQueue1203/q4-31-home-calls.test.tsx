/**
 * Fix queue 12-03, packet Q4-31 review (FTU-0082): Home's sales read (useHomeMoney withSales) rides on the cart Home
 * already holds. Blockers 8 (homeSummaryWaitsOnBadgeRead.test.ts, lead PASS) took Home's duplicate declutter_my_cart
 * call out; the sales read put one back and held Home's Next up and money strip for every member. Drives the real
 * useHomeSummary and useHomeMoney together (as HomeDashboard does) against a fake client that counts every call:
 *   1. the badge's one read answered with a cart that holds no sale of the member's own: no declutter_my_cart call of
 *      Home's own, no manager-share or fee-debt read, and a hanging payouts read does not hold Home pending;
 *   2. the same cart with a paid sale of their own: still no cart call, and the hanging payouts read holds Home;
 *   3. Declutter switched off: the sales read makes no call at all.
 *
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |     enabled: false, |     enabled: true,
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   const salesOn = !!uid && !!opts.withSales && declutterOn; |   const salesOn = !!uid && !!opts.withSales;
 * @mutate src/pages/home/homeDashboard/homeMoney.ts |   const salesHold = salesOn && hasPaidSale(cartQ.data) && salesQ.data === undefined && !salesQ.isError; |   const salesHold = salesOn && salesQ.data === undefined && !salesQ.isError;
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts |     sellerPaid ? fetchFeesOwed(uid).catch((): FeeOwed[] => []) : Promise.resolve([] as FeeOwed[]), |     fetchFeesOwed(uid).catch((): FeeOwed[] => []),
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";

const SOLD = { line_id: "l7", item_id: "i7", item_title: "Pine dresser", my_side: "seller", seller_id: "u1", price_cents: 6000, status: "paid",
  checkout_by: "2026-11-28", order_id: "o7", order_status: "paid", handover: "porch", premium_cents: null, total_cents: null, porch_ok: true };
const BOUGHT = { ...SOLD, line_id: "l8", my_side: "buyer", seller_id: "s9", order_id: "o8" };
const rig = vi.hoisted(() => ({ calls: [] as string[], cart: [] as unknown[], payoutsHang: true, on: new Set(["declutter", "shops", "declutter_manager"]) }));

vi.mock("@/hooks/useActivityData", () => ({
  CORE_STALE: 60_000,
  useActivityData: () => ({ postedJobs: [], appliedApps: [], pendingApplicantCounts: {}, helperNames: {}, loading: false }),
  fetchPostedActivity: async () => ({ postedJobs: [], applicantCounts: {}, pendingApplicantCounts: {}, closedApplicantSummaries: {} }),
  fetchAppliedActivity: async () => ({ appliedApps: [], declinedJobIds: new Set(), helperReviewedJobIds: new Set() }),
}));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (k: string) => rig.on.has(k),
  useFeatureStatus: (k: string) => ({ on: rig.on.has(k), settled: true, lastAnswer: rig.on.has(k) }),
}));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/lib/routePrefetch", () => ({ whenPageSettled: () => () => {}, prefetchRoute: () => {}, prefetchRoutesWhenIdle: () => () => {} }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// The job-pay and spend reads answer at once: only the sales read is under test.
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { stripe_account_id: null, subscription_tier: "free" }, isLoading: false }) }));
vi.mock("@/hooks/useProfileTabData", () => ({ useProfileEarnings: () => ({ data: { jobs: [] }, isError: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/components/profile/earningsTab/usePosterSpendData", () => ({ usePosterSpendData: () => ({ data: { jobs: [], refunds: [], gifts: [], tips: [], blockFees: [] }, isError: false }) }));
vi.mock("@/integrations/supabase/client", () => {
  const table = (name: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "not", "order", "limit", "in", "eq", "gt", "neq"]) q[m] = () => q;
    q.then = (res: (v: unknown) => unknown) => {
      rig.calls.push(`from:${name}`);
      if (name === "declutter_payouts" && rig.payoutsHang) return new Promise(() => {});
      return Promise.resolve({ data: [], error: null }).then(res);
    };
    return q;
  };
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
      rpc: (name: string) => {
        rig.calls.push(`rpc:${name}`);
        if (name === "my_badge_reads") {
          return Promise.resolve({ data: { cart: rig.cart, offers: [], free_asks: [], backout: [], shop_orders: [] }, error: null });
        }
        return Promise.resolve({ data: [], error: null });
      },
      from: (name: string) => table(name),
      functions: { invoke: vi.fn() },
    },
  };
});

import { useHomeSummary } from "@/pages/home/homeDashboard/useHomeSummary";
import { useHomeMoney } from "@/pages/home/homeDashboard/homeMoney";

const USER = { id: "u1" } as SupaUser;
function run(cachedCart?: unknown[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cachedCart) qc.setQueryData(["declutter", "my-cart"], cachedCart);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return { qc, ...renderHook(() => {
    useHomeSummary(USER);
    return useHomeMoney(USER, { withSales: true });
  }, { wrapper }) };
}
const settle = () => new Promise((r) => setTimeout(r, 1500));
const SALE_EXTRAS = ["rpc:declutter_my_cart", "from:declutter_seller_fee_debts", "from:job_helpr_fault_rulings", "from:declutter_order_manager_shares"];

describe("Q4-31 review (FTU-0082): Home's sales read reuses the badge's cart and holds only a seller's Home", () => {
  afterEach(() => {
    cleanup();
    rig.calls = [];
    rig.cart = [];
    rig.payoutsHang = true;
    rig.on = new Set(["declutter", "shops", "declutter_manager"]);
  });

  it("FTU-0082: no sale in the cart: no cart call of Home's own, no share or fee reads, and the hanging payouts read does not hold Home", async () => {
    rig.cart = [BOUGHT];
    const { qc, result } = run();
    await waitFor(() => expect(qc.getQueryData(["declutter", "my-cart"])).toEqual([BOUGHT]));
    await waitFor(() => expect(rig.calls).toContain("from:declutter_payouts"));
    await settle();
    expect(rig.calls).toContain("rpc:my_badge_reads");
    expect(rig.calls.filter((c) => SALE_EXTRAS.includes(c))).toEqual([]);
    expect(result.current.pending).toBe(false);
  });

  it("FTU-0082: a paid sale of their own in the cart: still no cart call of Home's own, and Home waits for the payouts read", async () => {
    rig.cart = [SOLD];
    const { qc, result } = run();
    await waitFor(() => expect(qc.getQueryData(["declutter", "my-cart"])).toEqual([SOLD]));
    await waitFor(() => expect(rig.calls).toContain("from:declutter_payouts"));
    await settle();
    expect(rig.calls.filter((c) => c === "rpc:declutter_my_cart")).toEqual([]);
    expect(result.current.pending).toBe(true);
    // Inventory floor: the badge read and the payouts read were both counted.
    expect(new Set(rig.calls).size).toBeGreaterThan(1);
  });

  it("FTU-0082: Declutter off: the sales read makes no call at all and never holds Home", async () => {
    rig.on = new Set(["shops"]);
    rig.cart = [SOLD];
    // Even with a cart already in the cache from an earlier screen.
    const { result } = run([SOLD]);
    await settle();
    // (useHomeSummary's own bookings read for a cached paid line is not the sales read; only the sales read's calls count.)
    expect(rig.calls.filter((c) => c === "from:declutter_payouts" || SALE_EXTRAS.includes(c))).toEqual([]);
    expect(result.current.pending).toBe(false);
  });
});
