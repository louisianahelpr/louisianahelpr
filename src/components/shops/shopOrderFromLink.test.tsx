/**
 * SHO-488 (final Shops audit 12-21): a Shops notice links its own order (`?order=<id>`), and both order lists open that
 * order's group, bring its card into view, ring it for 2 seconds and drop the link; a missing order says so.
 *
 * @mutate src/components/shops/useOrderFromLink.ts |         p.delete("order"); |
 * @mutate src/components/shops/useOrderFromLink.ts |         if (row && groupOf) p.set("status", groupOf(row)); |
 * @mutate src/components/shops/useOrderFromLink.ts |     if (row) setTarget(row.id); |     if (row) setTarget(null);
 * @mutate src/components/shops/useOrderFromLink.ts |     if (!row && !settled) return; |
 * @mutate src/components/shops/useOrderFromLink.ts |   window.setTimeout(() => el.removeAttribute("data-deep-linked"), RING_MS); |
 * @mutate src/components/shops/ShopMyOrdersView.tsx |     groupOf: embedded ? buyerGroup : null, |     groupOf: null,
 * @mutate src/components/shops/ShopDashboardView.tsx |     groupOf: embedded ? shopGroup : null, |     groupOf: null,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), from: vi.fn() } }));
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
vi.mock("./useShopsFollowNotices", () => ({ useShopsFollowNotices: () => undefined }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("./ShopTalk", () => ({ ShopTalkFromLink: () => null, ShopOrderMessageButton: () => null, ShopTalksDashRow: () => null }));
vi.mock("./ShopReviews", () => ({ ShopOrderReview: () => null }));
vi.mock("./ShopHandoverActions", () => ({ ShopHandoverActions: () => null }));
vi.mock("./ShopCustomRequestsList", () => ({ default: () => null }));
vi.mock("./ShopMyStrikes", () => ({ default: () => null }));
vi.mock("./ShopDashboardProducts", () => ({ default: () => null }));
vi.mock("./ShopSetupCard", () => ({ default: () => null }));
vi.mock("./ShopPausedBanner", () => ({ default: () => null }));
vi.mock("./ShopDailyCap", () => ({ default: () => null }));
vi.mock("./ShopPauseRow", () => ({ default: () => null }));
vi.mock("./ShopDeliveryPicker", () => ({ default: () => null }));
vi.mock("./ShopCustomOrdersPicker", () => ({ default: () => null }));
vi.mock("./ShopHomeKitchenCard", () => ({ default: () => null, ShopHomeKitchenPaused: () => null }));
vi.mock("./useShopPayouts", () => ({ useShopPayoutsByOrder: () => ({ byOrder: new Map(), settled: true, data: new Map(), isLoading: false }) }));
vi.mock("@/lib/shops/shopSettings", async (orig) => ({ ...(await orig<object>()), prefetchShopSettings: async () => undefined }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<object>()), fetchMyCustomRequests: async () => [] }));
const api = vi.hoisted(() => ({ fetchMyShopId: vi.fn(async () => "sh1") }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), ...api }));
const ord = vi.hoisted(() => ({ fetchMyOrders: vi.fn(), fetchShopOrders: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<object>()), ...ord }));

import ShopMyOrdersView from "./ShopMyOrdersView";
import ShopDashboardView from "./ShopDashboardView";

const order = (id: string, status: ShopOrder["status"]): ShopOrder => ({
  id, buyer_id: "u1", seller_id: "u1", shop_id: "sh1", status, close_reason: status === "cancelled" ? "buyer_cancelled" : null,
  ready_date: "2026-10-21", cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null,
  items_cents: 2000, premium_cents: 0, tax_cents: 0, total_cents: 2170, created_at: "2026-10-18T12:00:00Z", held_at: null,
  accept_by: null, accepted_at: null, captured_at: null, closed_at: null, handover_mode: "in_person", fulfillment: "pickup",
  delivery_cents: 0, handed_over_at: null, shops: { name: "Pie Place" }, shop_order_lines: [{ id: `${id}-l`, title: `Pie ${id}`, quantity: 1, line_cents: 2000 }],
} as unknown as ShopOrder);
const ROWS = [order("o1", "accepted"), order("o2", "cancelled"), order("o3", "cancelled")];

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.search}</output>;
}
let qc: QueryClient;
function open(el: ReactNode, search: string) {
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/shops${search}`]}>{el}<Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const card = (id: string) => screen.getAllByTestId("shop-order-card").find((c) => c.dataset.orderId === id) as HTMLElement;
const scrolled: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  scrolled.length = 0;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push((this as HTMLElement).dataset.orderId ?? ""); };
  api.fetchMyShopId.mockResolvedValue("sh1");
  ord.fetchMyOrders.mockResolvedValue(ROWS);
  ord.fetchShopOrders.mockResolvedValue(ROWS);
});
afterEach(() => vi.useRealTimers());

const VIEWS = [
  { name: "buyer's Orders", view: (embedded: boolean) => <ShopMyOrdersView embedded={embedded} />, group: "done" },
  { name: "shop's dashboard", view: (embedded: boolean) => <ShopDashboardView embedded={embedded} />, group: "earlier" },
];

describe.each(VIEWS)("SHO-488: $name opens the order a notice names", ({ view, group }) => {
  it("opens its group, marks the card, drops the link and keeps the rest of the address", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(view(true), "?tab=x&order=o3");
    await waitFor(() => expect(scrolled).toEqual(["o3"]));
    expect(card("o3").hasAttribute("data-deep-linked")).toBe(true);
    expect(card("o2").hasAttribute("data-deep-linked")).toBe(false);
    expect(document.activeElement).toBe(card("o3"));
    expect(screen.getByTestId("where").textContent).toBe(`?tab=x&status=${group}`);
    // Only that group is on screen.
    expect(card("o1")).toBeUndefined();
    act(() => { vi.advanceTimersByTime(2100); });
    expect(card("o3").hasAttribute("data-deep-linked")).toBe(false);
    expect(toast).not.toHaveBeenCalled();
  });

  it("the page of its own has no status row, so it only shows the card", async () => {
    open(view(false), "?order=o3");
    await waitFor(() => expect(scrolled).toEqual(["o3"]));
    expect(screen.getByTestId("where").textContent).toBe("");
    expect(card("o1")).toBeTruthy();
  });

  it("an order that is not in the list says so", async () => {
    open(view(true), "?order=gone");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("That order isn't here anymore."));
    expect(toast).toHaveBeenCalledTimes(1);
    // The address is cleared by its own render, which can land after the toast.
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(""));
    expect(scrolled).toEqual([]);
  });
});

it("a cached list older than the notice waits for the fresh read before it says an order is gone", async () => {
  qc.setQueryData(["shops", "my-orders", "u1"], [ROWS[0]], { updatedAt: 1 });
  let give: (r: ShopOrder[]) => void = () => undefined;
  ord.fetchMyOrders.mockReturnValue(new Promise<ShopOrder[]>((r) => { give = r; }));
  open(<ShopMyOrdersView embedded />, "?order=o3");
  await waitFor(() => expect(card("o1")).toBeTruthy());
  expect(toast).not.toHaveBeenCalled();
  await act(async () => { give(ROWS); });
  await waitFor(() => expect(scrolled).toEqual(["o3"]));
  expect(toast).not.toHaveBeenCalled();
});
