/**
 * @mutate src/components/shops/ShopOrderCancel.tsx |     if (order.fulfillment === "shop_delivers") { |     if (false) {
 * @mutate src/components/shops/ShopOrderCancel.tsx | (markedReady \|\| isServiceOrder(order)) | markedReady
 * Shops M3 screens (migration 20261019071055_shops_refunds_cancels_strikes),
 * rendered through the route pages the router mounts:
 *
 *  1. /shops/orders: "Cancel order" shows only on an accepted, CHARGED order
 *     with no open problem; the dialog reads shops_order_cancel_quote and says
 *     free (the exact NET refund the quote returns, no cost words; 11-12) or late
 *     (nothing back, the shop is paid); the tap sends what was shown
 *     (expect 'free' / 'late'); cancel_terms_changed re-reads the quote and
 *     says so instead of cancelling.
 *  2. /shops/dashboard: "Cancel order" (full refund, card fee, strike; the
 *     optional reason goes along) on an accepted charged order; "Buyer didn't
 *     show" only on an in-person order the shop marked ready whose ready date
 *     is over (/code-review of shops-m3-v1 #2).
 *  3. The new endings in each side's words.
 *  4. The lib sends the right shop-checkout bodies: terms with every order,
 *     expect with a buyer cancel.
 *
 * @mutate src/components/shops/ShopOrderCancel.tsx |   const open = order.status === "accepted" && !!order.captured_at && !order.handed_over_at; |   const open = order.status === "accepted";
 * @mutate src/components/shops/ShopOrderCancel.tsx |     cancellable: open && !handover.data?.problem_at && !handover.data?.shop_confirmed_at && !handover.data?.no_show_at && !handover.isLoading, |     cancellable: open && !handover.isLoading,
 * @mutate src/components/shops/ShopOrderCancel.tsx |           if (q?.can_cancel) cancel.mutate(q.free ? "free" : "late"); |           if (q?.can_cancel) cancel.mutate("free");
 * @mutate src/components/shops/ShopOrderCancel.tsx |         setChanged(true);\n        void quote.refetch();\n        return; |         setChanged(true);
 * @mutate src/components/shops/ShopOrderCancel.tsx |   const noShowOpen = inPerson && (markedReady \|\| isServiceOrder(order)) && today > order.ready_date && !toldLate; |   const noShowOpen = true;
 * @mutate src/components/shops/ShopOrderCancel.tsx |   const noShowOpen = inPerson && (markedReady \|\| isServiceOrder(order)) && today > order.ready_date && !toldLate; |   const noShowOpen = inPerson && today > order.ready_date && !toldLate;
 * @mutate src/lib/shops/orders.ts |   if (error && isMissingRpcNamed(error, "shops_order_cancel_quote")) return { can_cancel: false, unavailable: true }; |
 * @mutate src/lib/shops/orders.ts |   if (closed && o.status === "partially_refunded") { |   if (false) {
 * @mutate src/components/shops/ShopOrderCancel.tsx |     mutationFn: (what: "cancel" \| "no_show") => (what === "cancel" ? shopCancelOrder(order.id, reason) : reportNoShow(order.id)), |     mutationFn: (what: "cancel" \| "no_show") => (what === "cancel" ? shopCancelOrder(order.id, "") : reportNoShow(order.id)),
 * @mutate src/components/shops/ShopMyOrdersView.tsx | : <BuyerCancelOrder order={o} />)} | : null)}
 * @mutate src/components/shops/ShopDashboardView.tsx |                       <ShopCancelOrder order={o} />\n | \n
 * @mutate src/lib/shops/orders.ts |   if (closed && (o.status === "refunded" \|\| o.status === "cancelled")) return closed[side]; |   if (false) return closed[side];
 * @mutate src/lib/shops/orders.ts |   const data = await invokeShopCheckout({ action: "buyer_cancel", order_id: orderId, expect }); |   const data = await invokeShopCheckout({ action: "buyer_cancel", order_id: orderId });
 * @mutate src/lib/shops/orders.ts |     cancel_policy: terms.cancel_policy, ready_tap_cancel: terms.ready_tap_cancel ?? "from_day_before", |     cancel_policy: terms.cancel_policy,
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

const invoke = vi.hoisted(() => vi.fn(async (_fn: string, _opts: { body: Record<string, unknown> }) =>
  ({ data: { ok: true } as Record<string, unknown>, error: null as unknown })));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke }, rpc } }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the views follow new Shops notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, primaryLabel, primaryDisabled, onPrimary, children }: {
    open: boolean; title: string; description?: string; primaryLabel: string; primaryDisabled?: boolean;
    onPrimary: (e: { preventDefault: () => void }) => void; children?: ReactNode;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <p>{description}</p>
      {children}
      <button type="button" disabled={primaryDisabled} onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));
const orders = vi.hoisted(() => ({ fetchMyOrders: vi.fn(), fetchShopOrders: vi.fn(), fetchCancelPolicy: vi.fn(async () => "until_accept"),
  fetchReadyTapCancel: vi.fn(async () => "from_day_before") }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const handover = vi.hoisted(() => ({
  fetchHandoverMode: vi.fn(async () => "in_person"), setHandoverMode: vi.fn(), fetchHandovers: vi.fn(async () => new Map()),
  fetchMyShopPayouts: vi.fn(async () => []),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const api = vi.hoisted(() => ({ fetchMyShopId: vi.fn(async () => "s1") }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()), ...api }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));
vi.mock("./ShopItemsSection", () => ({ default: () => null, ShopItemsSection: () => null }));

import ShopOrdersPage from "@/pages/shops/ShopOrdersPage";
import ShopDashboardPage from "@/test/helpers/ShopDashboardHarness";
import { orderStatusLabel, requestOrder } from "@/lib/shops/orders";

const order = (over: Partial<ShopOrder>): ShopOrder => ({
  id: "o1", buyer_id: "u1", seller_id: "u1", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-10-23",
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000,
  premium_cents: 170, tax_cents: 200, total_cents: 2370, created_at: "2026-10-19T10:00:00Z", held_at: "2026-10-19T10:00:00Z",
  accept_by: null, accepted_at: "2026-10-19T11:00:00Z", captured_at: "2026-10-19T11:00:01Z", closed_at: null,
  handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  shops: { name: "Bayou Bakes" }, ...over,
});

function renderAt(path: string, el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={path} element={el} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}
// shop-checkout only: the shop dashboard also asks stripe-connect for the payout-setup row (SH12).
const bodies = () => invoke.mock.calls.filter((c) => c[0] === "shop-checkout").map((c) => c[1].body);
const quoteCalls = () => rpc.mock.calls.filter((c) => c[0] === "shops_order_cancel_quote");

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockResolvedValue({ data: { cancelled: true, refund_cents: 2250 }, error: null });
  rpc.mockImplementation(async (fn: string) => (fn === "shops_order_cancel_quote"
    ? { data: { can_cancel: true, free: true, refund_cents: 2250, kept_cents: 120, paid_cents: 2370 }, error: null }
    : { data: null, error: null }));
  // The buyer's orders here were marked ready: with the day over and no ready mark there is no buyer cancel (SSH-01).
  handover.fetchHandovers.mockResolvedValue(new Map(["o1", "charged", "charging"].map((id) => [id, { order_id: id, ready_at: "2026-10-23T12:00:00Z" }])) as never);
});

describe("the buyer's Cancel order (M3)", () => {
  it("shows only on an accepted, charged order with no open problem", async () => {
    orders.fetchMyOrders.mockResolvedValue([
      order({ id: "charged" }),
      order({ id: "charging", captured_at: null, shops: { name: "Not charged yet" } }),
    ]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    await screen.findByText("Not charged yet");
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Cancel order/ })).toHaveLength(1));
    const cards = screen.getAllByTestId("shop-order-card");
    expect(within(cards[1]).queryByRole("button", { name: /^Cancel order/ })).toBeNull();
  });

  it("is hidden while a problem report is open", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    handover.fetchHandovers.mockResolvedValue(new Map([["o1", { order_id: "o1", problem_at: "2026-10-23T12:00:00Z" }]]) as never);
    renderAt("/shops/orders", <ShopOrdersPage />);
    await screen.findByText(/You reported a problem/);
    expect(screen.queryByRole("button", { name: /^Cancel order/ })).toBeNull();
  });

  it("free: says the exact net refund with no cost words, and sends expect 'free'", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    // 11-12: the quote's refund_cents is already the net refund, so the dialog says exactly that and nothing about costs.
    // S2-033: both numbers, the gap named, and no "free".
    await within(dialog).findByText("You can still cancel for a refund. You paid $23.70 and get $22.50 back (a small card processing cost isn't refunded). The shop is told not to make it.");
    expect(dialog.textContent).not.toMatch(/free/i);
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel order" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(bodies()[0]).toMatchObject({ action: "buyer_cancel", order_id: "o1", expect: "free" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order cancelled. $22.50 is on its way back to your card. Card refunds usually show up in 5 to 10 business days.", undefined));
  });

  it("late: says nothing comes back and sends expect 'late'", async () => {
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, refund_cents: 0, kept_cents: 2370 }, error: null });
    invoke.mockResolvedValue({ data: { cancelled: true, refund_cents: 0 }, error: null });
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/time to cancel for a refund is over\. If you cancel now, nothing is refunded and the shop is paid\./);
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel without a refund" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(bodies()[0]).toMatchObject({ action: "buyer_cancel", expect: "late" });
  });

  it("late with a Helpr delivery not picked up: says the delivery comes back, and the button isn't 'without a refund'", async () => {
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, refund_cents: 600, kept_cents: 2370 }, error: null });
    invoke.mockResolvedValue({ data: { cancelled: true, refund_cents: 600 }, error: null });
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/If you cancel now, you get \$6\.00 back for the delivery and the shop is paid for the order\./);
    expect(within(dialog).queryByRole("button", { name: "confirm Cancel without a refund" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel order" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(bodies()[0]).toMatchObject({ action: "buyer_cancel", expect: "late" });
  });

  // /code-review of shops-m3-v1 #8: the quote RPC not deployed yet says so and offers no cancel (never a raw error).
  it("quote not on the server yet (PGRST202): says so, and the confirm stays off", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_order_cancel_quote" } });
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/isn't available yet/);
    expect((within(dialog).getByRole("button", { name: /^confirm/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("cancel_terms_changed: re-reads the quote and says so, nothing else", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    invoke.mockResolvedValue({
      data: null,
      error: { context: new Response(JSON.stringify({ error: "cancel_terms_changed" }), { status: 409 }) },
    } as never);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/get \$22\.50 back/);
    expect(quoteCalls()).toHaveLength(1);
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, refund_cents: 0, kept_cents: 2370 }, error: null });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel order" }));
    expect(await within(dialog).findByTestId("shop-cancel-terms-changed")).toBeTruthy();
    await within(dialog).findByText(/nothing is refunded and the shop is paid/);
    expect(quoteCalls()).toHaveLength(2);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Cancel this order?" })).toBeTruthy();
  });
});

describe("the shop's Cancel order and Buyer didn't show (M3)", () => {
  it("Cancel order warns of the full refund, fee and strike, and sends the reason", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ ready_date: "2999-01-01" })]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    // A future ready date: no no-show yet.
    expect(screen.queryByRole("button", { name: "Buyer didn't show" })).toBeNull();
    const dialog = await screen.findByRole("dialog", { name: "Cancel this accepted order?" });
    expect(within(dialog).getByText(/The buyer gets everything back\. The card processing cost comes out of your next payout, and it counts as a Shops strike/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Tell the buyer why (optional)"), { target: { value: "Oven broke" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel and refund" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(bodies()[0]).toMatchObject({ action: "shop_cancel", order_id: "o1", reason: "Oven broke" });
  });

  it("S049: an at-home service's Buyer didn't show needs no ready mark, only the day over", async () => {
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "svc", ready_date: "2020-01-02", shop_order_lines: [{ id: "l1", item_id: "i1", title: "Carpet cleaning", kind: "service", unit_cents: 5000, quantity: 1, line_cents: 5000, at_buyer: true }] as ShopOrder["shop_order_lines"] }),
    ]);
    handover.fetchHandovers.mockImplementation((async () => new Map()) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    // SHO-196: work at the buyer's place says nobody was there; another service keeps the missed-appointment words.
    fireEvent.click(await screen.findByRole("button", { name: "Nobody was there" }));
    const home = await screen.findByRole("dialog", { name: "Couldn't do the work?" });
    expect(within(home).getByText(/^Only report this if you went on the booked day/)).toBeTruthy();
    cleanup();
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "svc2", ready_date: "2020-01-02", shop_order_lines: [{ id: "l1", item_id: "i1", title: "Haircut", kind: "service", unit_cents: 5000, quantity: 1, line_cents: 5000 }] as ShopOrder["shop_order_lines"] }),
    ]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Buyer didn't show" }));
    const dialog = await screen.findByRole("dialog", { name: "The buyer didn't come?" });
    expect(within(dialog).getByText(/^Only report this if they really weren't there\. The buyer has 48 hours/)).toBeTruthy();
  });

  it("Buyer didn't show: only in person, only marked ready, only after the ready date", async () => {
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "past", ready_date: "2020-01-02" }),
      order({ id: "porch", ready_date: "2020-01-02", handover_mode: "porch" }),
      order({ id: "unready", ready_date: "2020-01-02" }),
    ]);
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.filter((id) => id !== "unready")
      .map((id) => [id, { order_id: id, ready_at: "2020-01-02T09:00:00Z", problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Cancel order" })).toHaveLength(3));
    const noShows = screen.getAllByRole("button", { name: "Buyer didn't show" });
    expect(noShows).toHaveLength(1);
    fireEvent.click(noShows[0]);
    const dialog = await screen.findByRole("dialog", { name: "The buyer didn't come?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Report a no-show" }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(bodies()[0]).toMatchObject({ action: "no_show", order_id: "past" });
  });
});

describe("the new endings and the lib's bodies", () => {
  it("words each ending for each side", () => {
    const o = (status: ShopOrder["status"], close_reason: string) => ({ status, close_reason, captured_at: "x" });
    expect(orderStatusLabel(o("refunded", "buyer_cancelled_free"))).toBe("Cancelled by you (refunded, less a small card processing cost)");
    expect(orderStatusLabel(o("cancelled", "buyer_cancelled_late"), "shop")).toBe("Cancelled by the buyer late (you are paid)");
    expect(orderStatusLabel(o("cancelled", "buyer_no_show"))).toBe("Missed pickup (not refunded; the shop is paid)");
    expect(orderStatusLabel(o("refunded", "shop_cancelled"))).toBe("Cancelled by the shop (refunded in full)");
    expect(orderStatusLabel(o("refunded", "no_ready_photo"), "shop")).toBe("Refunded to the buyer (no ready photo)");
    expect(orderStatusLabel(o("refunded", "admin_refunded"))).toBe("Refunded by Louisiana Helpr");
    // A refund made by hand in Stripe (/code-review of shops-m3-v1 #1).
    expect(orderStatusLabel(o("refunded", "refunded_by_hand"), "shop")).toBe("Refunded to the buyer by Louisiana Helpr");
    expect(orderStatusLabel(o("partially_refunded", "refunded_by_hand"))).toBe("Partly refunded by Louisiana Helpr");
    expect(orderStatusLabel(o("partially_refunded", "refunded_by_hand"), "shop")).toBe("Partly refunded to the buyer by Louisiana Helpr");
    // M1's endings are unchanged.
    expect(orderStatusLabel(o("cancelled", "buyer_cancelled"))).toBe("Withdrawn (nothing charged)");
  });

  it("an order carries the cancel terms the buyer read", async () => {
    invoke.mockResolvedValue({ data: { url: "https://checkout.stripe.com/x" }, error: null });
    await requestOrder({ shopId: "s1", lines: [{ item_id: "a", quantity: 1 }], readyDate: "2026-10-21", note: "",
      terms: { cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" } });
    expect(bodies()[0]).toMatchObject({ action: "order", terms: { cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" } });
    await requestOrder({ shopId: "s1", lines: [{ item_id: "a", quantity: 1 }], readyDate: "2026-10-21", note: "",
      terms: { cancel_policy: "until_accept" } });
    expect(bodies()[1]).toMatchObject({ terms: { cancel_policy: "until_accept", ready_tap_cancel: "from_day_before" } });
  });
});

// S028 (Shops audit 11-12, dashboard CLS 0.63): the nav badge's one read (my_badge_reads) seeds
// ["shops", "shop-orders", uid] with shorter rows after the page's own reads. On the shared key that replaced the
// dashboard's cards (measured locally: every card vanished when the badge's answer had none, CLS 0.47 to 0.63).
// The dashboard now reads its own child key, so the badge seed never touches its rows.
describe("S028: the badge read's seed never replaces the shop dashboard's orders", () => {
  it("keeps the dashboard's full rows when the badge read seeds the shared key", async () => {
    const { badgeSectionKey } = await import("@/lib/badgeReads");
    orders.fetchShopOrders.mockResolvedValue([order({ id: "keep", fulfillment: "shop_delivers", delivery_cents: 500 })]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shops/dashboard"]}><Routes><Route path="/shops/dashboard" element={<ShopDashboardPage />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );
    // Area 07 M3: the seller card's title is the item (no buyer name here), "2 × Candle".
    await screen.findByText("2 × Candle");
    qc.setQueryData(badgeSectionKey("shop_orders", "u1"), []);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText("2 × Candle")).toBeTruthy();
    // Area 07 M4: the group head is the chip's words with its count.
    expect(screen.queryByText("To do · 1")).toBeTruthy();
    expect(orders.fetchShopOrders).toHaveBeenCalledTimes(1);
  });
});

// Lane ml-sho-04 (12-16): the cancel screens' audit fixes.
describe("ml-sho-04: cancel screens", () => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

  it("SHO-305: on the ready day the shop is told how a no-show works, and the cancel dialog points to it", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "ready", ready_date: today })]);
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: `${today}T09:00:00Z`, problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/report a no-show here from tomorrow and still be paid\. Don't cancel/);
    expect(screen.queryByRole("button", { name: "Buyer didn't show" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this accepted order?" });
    expect(within(dialog).getByTestId("shop-cancel-no-show-hint").textContent).toMatch(/^Buyer didn't come\? Close this and use Buyer didn't show instead/);
  });

  it("SHO-305: an order not marked ready is told to mark it ready first; a future order says nothing", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "unready", ready_date: today }), order({ id: "later", ready_date: "2999-01-01" })]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    const hints = await screen.findAllByTestId("shop-no-show-soon");
    expect(hints).toHaveLength(1);
    expect(hints[0].textContent).toMatch(/^Mark it ready when it's done\./);
  });

  // SMA-01 (audit 12-27).
  // @mutate src/components/shops/ShopOrderCancel.tsx | today > order.ready_date && !toldLate; | today > order.ready_date;
  it("SMA-01: marked ready days late, there is no no-show button yet, and the card says from when", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "late", ready_date: "2020-01-02" })]);
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: "2020-01-05T15:00:00Z", no_show_from: "2999-01-08T06:00:00Z", problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/^You marked it ready late, so the buyer gets one full day you're open to come\. If they don't, you can report a no-show from Tue, Jan 8/);
    expect(screen.queryByRole("button", { name: "Buyer didn't show" })).toBeNull();
  });

  // 20261229035727: a tap just before closing, or after it, on the ready day itself. The card said "from tomorrow".
  // @mutate src/components/shops/ShopOrderCancel.tsx | (lateByMoment && !isServiceOrder(order)) | false
  it("marked ready too close to closing today, the card names the later day; in time, it still says tomorrow", async () => {
    const midnight = (days: number) => new Date(Date.parse(`${today}T06:00:00Z`) + days * 86_400_000).toISOString();
    orders.fetchShopOrders.mockResolvedValue([order({ id: "tap", ready_date: today })]);
    const from = (iso: string) => handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: `${today}T21:59:00Z`, no_show_from: iso, problem_at: null }]))) as never);
    from(midnight(4));
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/^You marked it ready late, so the buyer gets one full day you're open to come\./);
    cleanup();
    from(midnight(1));
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/from tomorrow/);
  });

  it("SMA-01: a late order not marked ready is told the buyer gets a full day after the tap", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "late", ready_date: "2020-01-02" })]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/^The ready day is over\. Once you mark it ready, the buyer gets one full day/);
  });

  it("SMA-01: once that day is over the button shows", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "late", ready_date: "2020-01-02" })]);
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: "2020-01-05T15:00:00Z", no_show_from: "2020-01-08T06:00:00Z", problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByRole("button", { name: "Buyer didn't show" })).toBeTruthy();
  });

  it("SMA-22: a shop that delivers never reads \"if the buyer doesn't come\"", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "del", ready_date: today, fulfillment: "shop_delivers" })]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/^Mark it ready when it's done\. If nobody is there when you deliver/);
    cleanup();
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: `${today}T09:00:00Z`, problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-no-show-soon")).textContent).toMatch(/^If nobody is there when you deliver, you can report it here from tomorrow/);
  });

  it("SHO-317: a shop-delivered order's no-show says the buyer wasn't there, a missed delivery", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "del", ready_date: "2020-01-02", fulfillment: "shop_delivers" })]);
    handover.fetchHandovers.mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: "2020-01-02T09:00:00Z", problem_at: null }]))) as never);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Buyer wasn't there" }));
    const dialog = await screen.findByRole("dialog", { name: "The buyer wasn't there?" });
    expect(within(dialog).getByText(/^Only report this if you went and they weren't there\. The buyer has 48 hours/)).toBeTruthy();
  });

  it("SHO-316: the dialog shows what was paid and what comes back as rows, and a failed quote can be asked again", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    let fail = true;
    rpc.mockImplementation(async (fn: string) => (fn === "shops_order_cancel_quote" && fail
      ? { data: null, error: { code: "XX000", message: "boom" } }
      : { data: { can_cancel: true, free: true, refund_cents: 2250, kept_cents: 120, paid_cents: 2370 }, error: null }));
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    fail = false;
    fireEvent.click(await within(dialog).findByRole("button", { name: "Try again" }));
    const summary = await within(dialog).findByTestId("shop-cancel-summary");
    await waitFor(() => expect(summary.textContent).toBe("You paid$23.70You get back$22.50"));
  });

  it("SHO-321: a late cancel of the shop's own delivery names its fee: back when no trip was made, kept once it was", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ fulfillment: "shop_delivers", delivery_cents: 800 })]);
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, paid_cents: 3010, refund_cents: 800, kept_cents: 2210 }, error: null });
    const view = renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    await screen.findByText(/you get back the \$8\.00 you paid for delivery, since the shop hasn't driven yet/);
    view.unmount();
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, paid_cents: 3010, refund_cents: 0, kept_cents: 3010 }, error: null });
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    await screen.findByText(/nothing is refunded, and the shop is paid for the order and the \$8\.00 delivery/);
  });

  it("SHO-309: a late cancel whose Helpr delivery comes back says so in the toast", async () => {
    rpc.mockResolvedValue({ data: { can_cancel: true, free: false, refund_cents: 600, kept_cents: 2370 }, error: null });
    invoke.mockResolvedValue({ data: { cancelled: true, refund_cents: 0, delivery_refund_cents: 600 }, error: null });
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/you get \$6\.00 back for the delivery/);
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel order" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order cancelled. $6.00 for the delivery is on its way back to your card; the shop is paid for the order.", undefined));
  });

  it("SHO-320: a refund held for our team is not called on its way", async () => {
    invoke.mockResolvedValue({ data: { cancelled: true, refund_cents: 2250, refund: "held" }, error: null });
    orders.fetchMyOrders.mockResolvedValue([order({})]);
    renderAt("/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Cancel order/ }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this order?" });
    await within(dialog).findByText(/get \$22\.50 back/);
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel order" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Order cancelled. Your refund is being sent by our team; we'll tell you when it's done.", undefined));
  });

  it("SHO-319: every card's handover is read in ONE request, and the cancel holds its place while it loads", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "a", ready_date: "2999-01-01" }), order({ id: "b", ready_date: "2999-01-01" }), order({ id: "c", ready_date: "2999-01-01" })]);
    renderAt("/shops/dashboard", <ShopDashboardPage />);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Cancel order" })).toHaveLength(3));
    const calls = handover.fetchHandovers.mock.calls as unknown as Array<[string[]]>;
    const withOrders = calls.filter(([ids]) => ids.some((id) => ["a", "b", "c"].includes(id)));
    expect(withOrders).toHaveLength(1);
    expect([...withOrders[0][0]].sort()).toEqual(["a", "b", "c"]);
  });
});
