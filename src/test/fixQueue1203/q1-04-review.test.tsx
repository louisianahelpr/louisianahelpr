/**
 * Fix queue 12-03, packet Q1-04, SHO-004 review (12-07). Two things the first pass left broken while Shops is paused:
 *   1. /shops?tab=shop let a shop owner in with an open order, but ShopsHomeView still asked shops_my_shop_id (which
 *      refuses while Shops is off), took the refusal as "known, no shop" and floated "Open a shop" over the paused
 *      dashboard. No shop or item can start while Shops is paused, so neither pill shows and the read is not asked.
 *   2. shops_order_service_address and shops_order_helpr_task still called require_feature('shops') outright, so an
 *      at-home order showed the shop an error where the work address goes and a Helpr delivery could not load its
 *      Helpr time. 20261207102228 lets the buyer or the shop of a held, accepted or handed_over order read them while
 *      Shops is off; a stranger is still refused. Behaviour on a real database:
 *      src/test/pglite/shopsPausedOrderReads.pglite.mjs (applied 3x, 18 checks on 2026-12-09; NEW_MIGRATION=skip is red).
 *   3. (review 3) The paused shop's "Helpr didn't come" report tells the Helpr to answer within 24 hours or take a
 *      strike, but shop_helpr_answer_no_show still ran a bare require_feature('shops'). 20261209050000 lets the booked
 *      Helpr of an open report on an accepted order answer while Shops is off, and the refusal words left for
 *      everyone else are the paused words. Behaviour: src/test/pglite/shopsPausedOrderActions.pglite.mjs.
 *
 * @mutate src/components/shops/ShopsHomeView.tsx |   const known = !paused && (myShop.isSuccess \|\| myShop.isError); |   const known = myShop.isSuccess \|\| myShop.isError;
 * @mutate src/components/shops/ShopsHomeView.tsx | queryFn: fetchMyShopId, enabled: !paused }); | queryFn: fetchMyShopId });
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |         WHERE so.id = p_order_id AND so.seller_id = v_uid\n          AND so.status IN ('held', 'accepted')) THEN | WHERE false) THEN
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |           AND so.captured_at + interval '72 hours' > now()) THEN | ) OR true THEN
 * @mutate supabase/migrations/20261221209004_shops_notices_name_and_open_the_order.sql |           AND so.status = 'accepted') THEN | AND false) THEN
 * @mutate src/lib/lifecycleErrorCopy.ts |     feature_disabled: "Shops is paused for now. Orders you already have still finish.",\n    no_show_answer_late | feature_disabled: "Shops isn't open for your account yet.",\n    no_show_answer_late
 * @mutate supabase/migrations/20261217013356_shops_service_address_ends_at_handover.sql |           AND so.status IN ('held', 'accepted', 'handed_over')) THEN\n    PERFORM public.require_feature('shops');\n  END IF;\n  IF v_uid IS NULL | ) THEN\n    PERFORM public.require_feature('shops');\n  END IF;\n  IF v_uid IS NULL
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the Shops views follow new notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
// Shops switched off for this member, and that answer has settled.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/lib/featureSwitchQuery", async (orig) => ({ ...(await orig<Record<string, unknown>>()), featureSwitchSettled: () => true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u2" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u2" }, profile: {}, isLoading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (<main><h1>{title}</h1>{children}</main>),
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
// The section frame draws its floating pill (fab) and the bar's "+" (showAdd/add) so the test can see what is offered.
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, children, tabs, fab, showAdd = true, add }: {
    title: string; children: ReactNode; tabs?: ReactNode; fab?: ReactNode; showAdd?: boolean; add?: { cta?: string; label: string };
  }) => (<main><h1>{title}</h1>{tabs}{fab}{showAdd && <span data-testid="bar-add">{add ? (add.cta ?? add.label) : "Open a shop"}</span>}{children}</main>),
}));
vi.mock("@/components/sections/SectionCreateFab", () => ({
  SectionCreateFab: ({ text, add }: { text: string; add?: { cta?: string; label: string } }) => <button type="button" data-testid="section-fab">{add ? (add.cta ?? add.label) : text}</button>,
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));

const api = vi.hoisted(() => ({ fetchMyShopId: vi.fn(), fetchOwnShopIdWhilePaused: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  browseShops: async () => [],
  fetchShopCategories: async () => [],
}));
const orders = vi.hoisted(() => ({
  fetchHasOpenShopOrder: vi.fn(), fetchShopOrders: vi.fn(), fetchMyOrders: vi.fn(async () => []),
  fetchShopOrderBuyerNames: vi.fn(async () => ({}) as Record<string, string>),
  fetchCancelPolicy: vi.fn(async () => "until_accept"), fetchReadyTapCancel: vi.fn(async () => "never_shortens"),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const requests = vi.hoisted(() => ({ fetchMyCustomRequests: vi.fn(async () => []) }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/customRequests")>()), ...requests }));
const handover = vi.hoisted(() => ({
  fetchHandoverMode: vi.fn(async () => "in_person"), fetchHandovers: vi.fn(async () => new Map()),
  fetchMyShopPayouts: vi.fn(async () => []), markReady: vi.fn(), confirmPickup: vi.fn(), reportNotReceived: vi.fn(),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const pickup = vi.hoisted(() => ({ fetchOrderServiceAddress: vi.fn() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pickup }));

import ShopDashboardPage from "@/test/helpers/ShopDashboardHarness";
import ShopsPage from "@/pages/shops/ShopsPage";

const accepted = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "acc1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-10-23",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000, premium_cents: 170,
  tax_cents: 0, total_cents: 2170, created_at: "2026-10-19T10:00:00Z", held_at: "2026-10-19T10:00:00Z", accept_by: null,
  accepted_at: "2026-10-19T11:00:00Z", captured_at: "2026-10-19T11:00:00Z", closed_at: null, handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  shops: { name: "Bayou Bakes" }, ...over,
} as ShopOrder);

function renderAt(path: string, route: string, el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={route} element={el} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchMyShopId.mockRejectedValue(Object.assign(new Error("feature_disabled"), { code: "42501" }));
  api.fetchOwnShopIdWhilePaused.mockResolvedValue("s1");
  orders.fetchShopOrders.mockResolvedValue([accepted()]);
});


const DEFS = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("fix queue 12-03 Q1-04 SHO-004 review: paused Shops", () => {
  it("SHO-004 /shops?tab=shop paused with an open order: no 'Open a shop' (or 'Add an item') pill, and shops_my_shop_id is not asked", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(true);
    renderAt("/shops?tab=shop", "/shops", <ShopsPage />);
    expect(await screen.findByText("Shops is paused for now")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Mark ready/ })).toBeTruthy();
    expect(screen.queryByTestId("section-fab")).toBeNull();
    expect(screen.queryByTestId("bar-add")).toBeNull();
    expect(screen.queryByText("Open a shop")).toBeNull();
    expect(api.fetchMyShopId).not.toHaveBeenCalled();
  });

  it("SHO-004 paused dashboard with an accepted at-home order shows the work address", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(true);
    orders.fetchShopOrders.mockResolvedValue([accepted({
      shop_order_lines: [{ id: "l1", item_id: "i1", title: "Carpet cleaning", kind: "service", unit_cents: 2000, quantity: 1, line_cents: 2000, at_buyer: true }],
    } as Partial<ShopOrder>)]);
    pickup.fetchOrderServiceAddress.mockResolvedValue({ line1: "12 Oak St", city: "Lafayette", state: "LA", postal_code: "70501" });
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Shops is paused for now")).toBeTruthy();
    const box = await screen.findByTestId("shop-order-service-address");
    expect(box.textContent).toContain("Work done at");
    expect(box.textContent).toContain("12 Oak St");
    expect(pickup.fetchOrderServiceAddress).toHaveBeenCalledWith("acc1");
  });

  it("SHO-004 the order reads let the buyer or the shop of an open order through while Shops is off (newest definitions)", () => {
    expect(DEFS.size).toBeGreaterThan(1000);
    const carve = "IF NOT public.feature_enabled_for('shops') AND NOT EXISTS ( SELECT 1 FROM public.shop_orders so WHERE so.id = p_order_id";
    const open = "AND (so.buyer_id = v_uid OR so.seller_id = v_uid) AND so.status IN ('held', 'accepted', 'handed_over')) THEN PERFORM public.require_feature('shops'); END IF;";
    for (const fn of ["shops_order_service_address", "shops_order_helpr_task"]) {
      // SHO-281 (20261217013356) restated the service address read (the shop's read ends at the handover).
      expect(DEFS.get(fn)?.file ?? "", fn).toContain(fn === "shops_order_service_address" ? "20261217013356_shops_service_address_ends_at_handover.sql" : "20261207102228_shops_paused_order_reads.sql");
      const f = flat(fn);
      expect(f, fn).toContain(carve);
      expect(f, fn).toContain(open);
      // No bare require_feature left before the carve-out.
      expect(f.split("PERFORM public.require_feature('shops');").length, fn).toBe(2);
      // The party check after it is unchanged: anyone else still gets order_not_found.
      expect(f, fn).toMatch(/o\.(buyer|seller)_id IS DISTINCT FROM v_uid AND o\.(buyer|seller)_id IS DISTINCT FROM v_uid\) THEN RAISE EXCEPTION 'order_not_found'/);
    }
  });

  it("SHO-004 the paused order actions (Helpr didn't come, download problem, buyer names) let the party to an open order through (newest definitions)", () => {
    // 20261207103300 (review 2): each bare require_feature now runs only when Shops is off AND the caller is not the
    // party to an open order. Behaviour: src/test/pglite/shopsPausedOrderActions.pglite.mjs (35 checks on 2026-12-09 with review 3's, skip red).
    const want: Record<string, string> = {
      shop_report_helpr_no_show:
        "IF NOT public.feature_enabled_for('shops') AND NOT EXISTS ( SELECT 1 FROM public.shop_orders so WHERE so.id = p_order_id AND so.seller_id = v_uid AND so.status IN ('held', 'accepted')) THEN PERFORM public.require_feature('shops'); END IF;",
      shops_report_digital_problem:
        "IF NOT public.feature_enabled_for('shops') AND NOT EXISTS ( SELECT 1 FROM public.shop_orders so WHERE so.id = p_order_id AND v_uid IS NOT NULL AND so.buyer_id = v_uid AND so.status = 'accepted' AND so.captured_at IS NOT NULL AND so.captured_at + interval '72 hours' > now()) THEN PERFORM public.require_feature('shops'); END IF;",
      shops_my_order_buyer_names:
        "IF NOT public.feature_enabled_for('shops') AND NOT EXISTS ( SELECT 1 FROM public.shop_orders so WHERE v_uid IS NOT NULL AND so.seller_id = v_uid AND so.status IN ('held', 'accepted')) THEN PERFORM public.require_feature('shops'); END IF;",
    };
    for (const [fn, carve] of Object.entries(want)) {
      // shops_report_digital_problem: 20261208005306 (train) restated it for its admin link, so the union lives in the
      // reconcile file 20261209040121, restated with its carve-out kept by 20261209091011 (SHO-255 review: no report after
      // a take-back).
      // SHO-488 (12-21) restated both report functions so their notice opens the order; the carve-out below is unchanged.
      const home = fn === "shops_my_order_buyer_names" ? "20261207103300_shops_paused_order_actions.sql" : "20261221209004_shops_notices_name_and_open_the_order.sql";
      expect(DEFS.get(fn)?.file ?? "", fn).toContain(home);
      const f = flat(fn);
      expect(f, fn).toContain(carve);
      expect(f.split("PERFORM public.require_feature('shops');").length, fn).toBe(2);
    }
    // The checks after the carve-out are unchanged: the party and window rules still refuse everyone else.
    expect(flat("shop_report_helpr_no_show")).toContain("IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN RAISE EXCEPTION 'order_not_found'");
    expect(flat("shops_report_digital_problem")).toContain("IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR NOT o.is_digital THEN RAISE EXCEPTION 'order_not_found'");
    expect(flat("shops_report_digital_problem")).toContain("o.captured_at + interval '72 hours' <= now() THEN RAISE EXCEPTION 'order_not_open'");
    expect(flat("shops_my_order_buyer_names")).toContain("AND o.seller_id = v_uid AND o.buyer_id IS NOT NULL");
  });
  it("SHO-004 review 3: the booked Helpr answers an open \"didn't come\" report while Shops is paused (newest definition)", () => {
    // Behaviour: src/test/pglite/shopsPausedOrderActions.pglite.mjs (35 checks on 2026-12-09; NEW_MIGRATION=skip is red).
    expect(DEFS.get("shop_helpr_answer_no_show")?.file ?? "").toContain("20261221209004_shops_notices_name_and_open_the_order.sql");
    const f = flat("shop_helpr_answer_no_show");
    expect(f).toContain(
      "IF NOT public.feature_enabled_for('shops') AND NOT EXISTS ( SELECT 1 FROM public.helpr_tasks x JOIN public.shop_orders so ON so.id = x.source_id WHERE x.id = p_task_id AND x.source_kind = 'shop_delivery' AND x.helpr_id = v_uid AND x.seller_no_show_reported_at IS NOT NULL AND x.seller_no_show_settled_at IS NULL AND so.status = 'accepted') THEN PERFORM public.require_feature('shops'); END IF;",
    );
    // No bare require_feature left, and the task-owner and report checks after it are unchanged.
    expect(f.split("PERFORM public.require_feature('shops');").length).toBe(2);
    expect(f).toContain("IF t.helpr_id IS DISTINCT FROM v_uid OR t.source_kind IS DISTINCT FROM 'shop_delivery' THEN RAISE EXCEPTION 'task_not_found'");
    expect(f).toContain("IF t.seller_no_show_reported_at IS NULL OR t.seller_no_show_settled_at IS NOT NULL THEN RAISE EXCEPTION 'no_show_not_reported'");
    // The words: never "isn't open for your account yet" to a Helpr; the same paused words as the rest of Shops.
    expect(RPC_ERROR_COPY.shop_helpr_answer_no_show.feature_disabled).toBe(SHOPS_ERROR_COPY.feature_disabled);
    expect(RPC_ERROR_COPY.shop_helpr_answer_no_show.feature_disabled).not.toMatch(/open for your account/);
  });
});
