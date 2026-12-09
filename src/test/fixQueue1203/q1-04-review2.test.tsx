/**
 * Fix queue 12-03, packet Q1-04, SHO-004 review 2 (12-07). Two more places a paused Shops still dropped open orders:
 *   1. Home's to-dos: useNeedsYouTodos read the shop's orders (and asked the badge read for them) only while Shops
 *      was on, so a shop with a held order (24 hours to answer) got no Home to-do while Shops was paused. The read
 *      now runs whenever the member is signed in; it only ever returns their own shop's orders.
 *   2. The words: feature_disabled said "Shops isn't open for your account yet.", which reads as if a paid order is
 *      gone. It now says Shops is paused and orders already placed still finish, in English and Spanish.
 *
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |   sections.push("shop_orders"); |   if (useFeatureStatus("shops").on) sections.push("shop_orders");
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |   const orders = shopOrders.data ?? EMPTY_ORDERS; |   const orders = (shopsSwitch.on ? shopOrders.data : undefined) ?? EMPTY_ORDERS;
 * @mutate src/lib/shops/errors.ts |   feature_disabled: "Shops is paused for now. Orders you already have still finish.", |   feature_disabled: "Shops isn't open for your account yet.",
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { User as SupaUser } from "@supabase/supabase-js";
import { useNeedsYouTodos } from "@/pages/home/homeDashboard/needsYouTodos";
import { shopsErrorMessage, SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const rig = vi.hoisted(() => ({ keys: [] as string[][] }));
const HELD = {
  id: "o-held", buyer_id: "u-buyer", seller_id: "u1", shop_id: "s1", status: "held", accept_by: "2099-01-01T15:00:00Z",
  items_cents: 2400, premium_cents: 0, tax_cents: 0, total_cents: 2400, delivery_cents: 0, fulfillment: "pickup",
  created_at: "2026-12-07T10:00:00Z", shop_order_lines: [{ id: "l1", item_id: "i1", title: "Pecan pralines", kind: "made", unit_cents: 1200, quantity: 2, line_cents: 2400 }],
};

vi.mock("@/hooks/useActivityData", () => ({
  CORE_STALE: 60_000,
  fetchPostedActivity: async () => ({ postedJobs: [], applicantCounts: {}, pendingApplicantCounts: {}, closedApplicantSummaries: {} }),
  fetchAppliedActivity: async () => ({ appliedApps: [], declinedJobIds: new Set(), helperReviewedJobIds: new Set() }),
}));
// Shops switched OFF for this member (paused); Declutter off too, so only the shop's order can make a to-do.
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => false,
  useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }),
}));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const table = () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "not", "order", "limit", "in", "or"]) q[m] = () => q;
    q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res, rej);
    return q;
  };
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
      rpc: (name: string, args?: { p_keys?: string[] }) => {
        if (name !== "my_badge_reads") return Promise.resolve({ data: [], error: null });
        rig.keys.push(args?.p_keys ?? []);
        const keys = args?.p_keys ?? [];
        // The server answers only the sections it was asked for (my_badge_reads, 20261206201702).
        const data: Record<string, unknown> = { backout: [] };
        if (keys.includes("shop_orders")) data.shop_orders = [HELD];
        return Promise.resolve({ data, error: null });
      },
      from: () => table(),
    },
  };
});

function run() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return renderHook(() => useNeedsYouTodos({ id: "u1" } as SupaUser), { wrapper });
}

describe("fix queue 12-03 Q1-04 SHO-004 review 2: paused Shops on Home and in the words", () => {
  afterEach(() => { cleanup(); rig.keys = []; });

  it("SHO-004 Shops switched off with one held order for my shop: Home still gives the 'answer the order' to-do", async () => {
    const { result } = run();
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 2500 });
    expect(rig.keys.length).toBeGreaterThan(0);
    expect(rig.keys[0]).toContain("shop_orders");
    const shop = result.current.todos.filter((t) => t.section === "shops");
    expect(shop).toHaveLength(1);
    expect(shop[0].id).toBe("s-o-held");
    expect(shop[0].title).toContain("Pecan pralines");
    expect(shop[0].to).toBe("/shops/dashboard");
  });

  it("SHO-004 feature_disabled says Shops is paused and orders already placed still finish (English)", () => {
    expect(SHOPS_ERROR_COPY.feature_disabled).toBe("Shops is paused for now. Orders you already have still finish.");
    expect(enShopsBrowse["shb.err.featurePaused"]).toBe(SHOPS_ERROR_COPY.feature_disabled);
    expect(shopsErrorMessage(Object.assign(new Error("feature_disabled"), { code: "42501" }))).toBe(SHOPS_ERROR_COPY.feature_disabled);
    expect(shopsErrorMessage(new Error("feature_disabled"))).not.toMatch(/isn't open for your account/);
  });

  it("SHO-004 feature_disabled reads in Spanish too", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(esShopsBrowse["shb.err.featurePaused"]).toBe("Tiendas está en pausa por ahora. Los pedidos que ya tiene todavía se terminan.");
      expect(shopsErrorMessage(new Error("feature_disabled"))).toBe(esShopsBrowse["shb.err.featurePaused"]);
      // The RPC path hands the English line over as userMessage (rpcErrorCopy): it is said in Spanish as well.
      expect(shopsErrorMessage({ message: "feature_disabled", userMessage: SHOPS_ERROR_COPY.feature_disabled })).toBe(esShopsBrowse["shb.err.featurePaused"]);
    } finally {
      __resetLangForTests();
    }
  });
});
