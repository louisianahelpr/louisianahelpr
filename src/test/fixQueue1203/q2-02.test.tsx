/**
 * Fix queue 1203, packet Q2-02 (screens): Shops cancels, no-shows, refunds and the order sheet, rendered.
 *
 * SHO-260  after the shop's own "Handed over", its card no longer offers "Buyer didn't show" or "Cancel order".
 * SHO-296  a cancel reason with a phone number: the dialog stays open, the reason is kept, the refusal's own words show.
 * SHO-155  the Review order bar's anchor exists on a first visit (sheet still loading), so its observer attaches and the
 *          bar hides once the sheet is on screen.
 * SHO-198  back from Stripe with ?sent=1 and the order not in yet: "Finishing your order..." instead of "No orders
 *          yet", and the list re-reads until it arrives. On the phone app, closing the payment page without paying
 *          stays on the shop with the cart and says nothing was charged; a paid order goes to My orders.
 * SHO-295  the refund line says what came back and whether it went through, per state, on both sides.
 * SHO-069  the shop owner's dashboard says the shop is paused, with Open again; Shop settings has a "Take a break"
 *          row that pauses the shop (asks first) and opens it again.
 * Review round (Q2-02): a preorder or download back from Stripe never reads the card-hold words; the shop's refund
 *          line says "is refunded" until the refund went through.
 *
 * Red before: each test against origin/train/ftux-1203 6862723941 (see the report for the run).
 *
 * @mutate src/components/shops/ShopOrderCancel.tsx |     cancellable: open && !handover.data?.problem_at && !handover.data?.shop_confirmed_at && !handover.data?.no_show_at && !handover.isLoading, |     cancellable: open && !handover.data?.problem_at && !handover.data?.no_show_at && !handover.isLoading,
 * @mutate src/components/shops/ShopOrderCancel.tsx |         setRefusal(shopsErrorMessage(err));\n        refresh();\n        return; |         done();\n        return;
 * @mutate src/components/shops/ShopOrderSheet.tsx |     <div id="shop-order-sheet" className="scroll-mt-20 empty:hidden"> |     <div className="scroll-mt-20 empty:hidden">
 * @mutate src/components/shops/ShopMyOrdersView.tsx |     if (said.param !== "paid") { |     if (false) {
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       setWaitIsHold(said.words === "shb.ord.sentToast"); |       setWaitIsHold(true);
 * @mutate src/components/shops/ShopOrderRefundLine.tsx |       : r.status === "succeeded" \|\| r.status === "settled_by_hand" |       : true
 * @mutate src/components/shops/ShopPauseRow.tsx |           pause.mutate(true); |           setAsking(false);
 * @mutate src/components/shops/ShopDashboardView.tsx |           <ShopPauseRow shopId={myId.data} /> |           {null}
 * @mutate src/components/shops/ShopOrderSheet.tsx |       toast(tr("shb.ord.leftPaymentUnsure"));\n      return; |       toast(tr("shb.ord.leftPaymentUnsure"));
 * @mutate src/components/shops/ShopOrderSheet.tsx | const AFTER_PAY_READS = 11; | const AFTER_PAY_READS = 4;
 * @mutate src/components/shops/ShopOrderRefundLine.tsx |   } else if (r.status === "failed" \|\| r.status === "held_for_review") { |   } else if (false) {
 * @mutate src/components/shops/ShopPausedBanner.tsx |   if (!shop.data?.paused) return null; |   return null;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms, ShopOrder, ShopOrderRefund } from "@/lib/shops/orders";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the Shops views follow new notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
// Pausing and reopening a shop are confirmed through confirmConsequential (the one success channel the toast policy renders).
const confirmConsequential = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toastPolicy", async (orig) => ({ ...(await orig<typeof import("@/lib/toastPolicy")>()), confirmConsequential }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, children, primaryLabel, primaryDisabled, onPrimary }: {
    open: boolean; title: string; description?: ReactNode; children?: ReactNode; primaryLabel: string; primaryDisabled?: boolean;
    onPrimary: (e: { preventDefault: () => void }) => void;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <p>{description}</p>
      {children}
      <button type="button" disabled={primaryDisabled} onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange }: { onChange: (v: string) => void }) => (
    <button type="button" onClick={() => onChange("2026-10-21")}>day 2026-10-21</button>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({
  fetchOrderTerms: vi.fn(), requestOrder: vi.fn(), fetchMyOrderStatus: vi.fn(), fetchMyOrders: vi.fn(),
  shopCancelOrder: vi.fn(), reportNoShow: vi.fn(),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
const handover = vi.hoisted(() => ({ fetchHandoverMode: vi.fn(async () => "in_person"), fetchHandovers: vi.fn(async () => new Map()) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: 0 }),
}));
const api = vi.hoisted(() => ({ fetchShop: vi.fn(), setShopPaused: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()), ...api }));
const ext = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("@/lib/openExternalUrl", () => ext);
vi.mock("@/components/shops/ShopMyStrikes", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopCustomRequestsList", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopTalk", () => ({ ShopTalkFromLink: () => null, ShopOrderMessageButton: () => null }));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import ShopReviewOrderBar from "@/components/shops/ShopReviewOrderBar";
import ShopMyOrdersView from "@/components/shops/ShopMyOrdersView";
import ShopOrderRefundLine from "@/components/shops/ShopOrderRefundLine";
import ShopPausedBanner from "@/components/shops/ShopPausedBanner";
import ShopPauseRow from "@/components/shops/ShopPauseRow";
import { ShopCancelOrder } from "@/components/shops/ShopOrderCancel";
import { ShopCartProvider, useShopCart } from "@/components/shops/shopCart";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

/** SHO-164 (12-16): on a page with one shared order, items go in from their cards; this stands in for a card's "Add to order". */
function Seed({ id, n = 1 }: { id: string; n?: number }) {
  const { setQty } = useShopCart();
  return <button type="button" data-testid={`seed-${id}`} onClick={() => setQty((q) => ({ ...q, [id]: n }))}>{`+${id}`}</button>;
}

const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: null,
  today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const fig = {
  id: "p1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
} as unknown as ShopItem;
const order = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "o1", buyer_id: "b1", seller_id: "u1", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-10-20",
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000,
  premium_cents: 170, tax_cents: 195, total_cents: 2365, created_at: "2026-10-19T10:00:00Z", held_at: "2026-10-19T10:00:00Z",
  accept_by: null, accepted_at: "2026-10-19T11:00:00Z", captured_at: "2026-10-19T11:00:01Z", closed_at: null,
  handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  ...over,
});

function wrap(el: ReactNode, path = "/", qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  items.fetchShopItems.mockResolvedValue([fig]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
  handover.fetchHandovers.mockResolvedValue(new Map());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SHO-260: no no-show or cancel after the shop's own Handed over", () => {
  it("SHO-260 the shop's card hides Buyer didn't show and Cancel order once it tapped Handed over", async () => {
    handover.fetchHandovers.mockResolvedValue(new Map([["o1", { order_id: "o1", ready_at: "2026-10-20T09:00:00Z", shop_confirmed_at: "2026-10-20T15:00:00Z" }]]) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrap(<ShopCancelOrder order={order()} />, "/", qc);
    // Wait until the handover row has loaded (not just been asked for): while it loads the actions hide anyway, so
    // asserting before it lands would pass with the fix removed.
    await waitFor(() => expect(qc.getQueryState(["shops", "handover", "o1"])?.status).toBe("success"));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId("shop-cancel-actions")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buyer didn't show" })).toBeNull();
  });

  it("SHO-260 without that tap, the ready order past its date still offers both (no over-hiding)", async () => {
    handover.fetchHandovers.mockResolvedValue(new Map([["o1", { order_id: "o1", ready_at: "2026-10-20T09:00:00Z", shop_confirmed_at: null }]]) as never);
    wrap(<ShopCancelOrder order={order()} />);
    expect(await screen.findByRole("button", { name: "Buyer didn't show" })).toBeTruthy();
    expect(screen.getByTestId("shop-seller-cancel")).toBeTruthy();
  });
});

describe("SHO-296: a refused cancel reason stays in the dialog", () => {
  it("SHO-296 a phone number in the reason: the sentence shows inline, the dialog stays open and the reason is kept", async () => {
    const sentence = "Phone number in the reason. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.";
    orders.shopCancelOrder.mockRejectedValueOnce(Object.assign(new Error(sentence), { code: "23514" }));
    wrap(<ShopCancelOrder order={order()} />);
    fireEvent.click(await screen.findByTestId("shop-seller-cancel"));
    const dialog = screen.getByRole("dialog", { name: "Cancel this accepted order?" });
    expect(within(dialog).getByText("Keep phone numbers, emails and links out. The buyer can message you from the order.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Tell the buyer why (optional)"), { target: { value: "call me 225-555-0100" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Cancel and refund" }));
    expect((await within(dialog).findByTestId("shop-cancel-refusal")).textContent).toBe(sentence);
    expect(screen.getByRole("dialog", { name: "Cancel this accepted order?" })).toBe(dialog);
    expect((within(dialog).getByLabelText("Tell the buyer why (optional)") as HTMLTextAreaElement).value).toBe("call me 225-555-0100");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("SHO-155: the Review order bar's observer attaches on a first visit", () => {
  it("SHO-155 the anchor is there while the sheet loads, the observer watches it, and the bar hides once the sheet is on screen", async () => {
    let fire: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    const observed: Element[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) { fire = cb; }
      observe(el: Element) { observed.push(el); }
      disconnect() { /* nothing to free in the test double */ }
    });
    let release: (t: OrderTerms) => void = () => undefined;
    orders.fetchOrderTerms.mockReturnValue(new Promise<OrderTerms>((r) => { release = r; }));
    wrap(
      <ShopCartProvider>
        <Seed id="p1" />
        <ShopOrderSheet shopId="s1" />
        <ShopReviewOrderBar shopId="s1" />
      </ShopCartProvider>,
    );
    // First visit: the sheet is still loading, and the anchor the bar watches already exists.
    await waitFor(() => expect(document.querySelector('[aria-label="Loading ordering"]')).not.toBeNull());
    const anchor = document.getElementById("shop-order-sheet");
    expect(anchor).not.toBeNull();
    expect(observed).toContain(anchor);
    await act(async () => { release(TERMS); });
    await screen.findByTestId("shop-order-empty");
    fireEvent.click(screen.getByTestId("seed-p1"));
    await screen.findByRole("button", { name: "One more Fig candle" });
    expect(document.getElementById("shop-order-sheet")).toBe(anchor);
    expect(document.querySelector("[data-shop-review-bar]")).not.toBeNull();
    act(() => fire?.([{ isIntersecting: true }]));
    expect(document.querySelector("[data-shop-review-bar]")).toBeNull();
  });
});

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}`}</p>;
}
async function sendFromSheet() {
  orders.requestOrder.mockImplementationOnce(async (args: { onOrderId?: (id: string) => void }) => {
    args.onOrderId?.("o-new");
    return "https://checkout.stripe.test/c";
  });
  ext.openExternalUrl.mockImplementationOnce(async (_url: string, onReturn?: () => void) => { onReturn?.(); });
  wrap(
    <Routes>
      <Route path="*" element={<><ShopOrderSheet shopId="s1" /><Where /></>} />
    </Routes>,
    "/shops/s1",
  );
  fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
  fireEvent.click(screen.getByText("day 2026-10-21"));
  fireEvent.click(screen.getByRole("button", { name: "Send order request" }));
}

describe("SHO-198: the buyer sees the right state after the payment page", () => {
  const UNSURE = "Looks like you left before paying, so nothing was sent. If you did pay, your order shows in My orders in a minute.";
  const OLD_FACT = "You left the payment page. Nothing was charged. Your order is still here.";

  it("SHO-198 phone app: Done without paying stays on the shop, keeps the cart, and never states a charge fact", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      orders.fetchMyOrderStatus.mockResolvedValue("awaiting_hold");
      await sendFromSheet();
      // Still waiting at 13.5 s: no words yet, still on the shop.
      await act(async () => { await vi.advanceTimersByTimeAsync(13_500); });
      expect(toast).not.toHaveBeenCalledWith(UNSURE);
      await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
      await waitFor(() => expect(toast).toHaveBeenCalledWith(UNSURE));
      expect(toast).not.toHaveBeenCalledWith(OLD_FACT);
      // 11 reads, 1.5 s apart: up to 15 s.
      expect(orders.fetchMyOrderStatus).toHaveBeenCalledTimes(11);
      expect(orders.fetchMyOrderStatus).toHaveBeenCalledWith("o-new");
      expect(screen.getByTestId("where").textContent).toBe("/shops/s1");
      expect(screen.getByRole("group", { name: "How many Fig candle" }).textContent).toContain("1");
    } finally {
      vi.useRealTimers();
    }
  }, 20000);

  it("SHO-198 phone app: a hold that lands after the first 4.5 s still goes to My orders, never the unpaid words", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // Four reads (about 4.5 s, the old window) still say awaiting_hold, then the webhook marks it held.
      orders.fetchMyOrderStatus
        .mockResolvedValueOnce("awaiting_hold").mockResolvedValueOnce("awaiting_hold")
        .mockResolvedValueOnce("awaiting_hold").mockResolvedValueOnce("awaiting_hold")
        .mockResolvedValueOnce("awaiting_hold")
        .mockResolvedValue("held");
      await sendFromSheet();
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/shops/orders?sent=1"));
      expect(orders.fetchMyOrderStatus).toHaveBeenCalledTimes(6);
      expect(toast).not.toHaveBeenCalledWith(UNSURE);
      expect(toast).not.toHaveBeenCalledWith(OLD_FACT);
    } finally {
      vi.useRealTimers();
    }
  }, 20000);

  it("SHO-198 the unsure words are in English and Spanish and never claim nothing was charged", () => {
    expect(enShopsBrowse["shb.ord.leftPaymentUnsure"]).toBe(UNSURE);
    expect(esShopsBrowse["shb.ord.leftPaymentUnsure"]).toMatch(/Mis pedidos/);
    expect(`${enShopsBrowse["shb.ord.leftPaymentUnsure"]} ${esShopsBrowse["shb.ord.leftPaymentUnsure"]}`).not.toMatch(/charged|cobr/i);
  });

  it("SHO-198 phone app: a paid order goes to My orders with the Order sent words", async () => {
    orders.fetchMyOrderStatus.mockResolvedValue("held");
    await sendFromSheet();
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/shops/orders?sent=1"));
    expect(toast).not.toHaveBeenCalledWith(UNSURE);
  });

  it("SHO-198 web: back with ?sent=1 before the order is in shows Finishing your order, then the order once it arrives", async () => {
    orders.fetchMyOrders.mockResolvedValueOnce([]);
    orders.fetchMyOrders.mockResolvedValue([order({ status: "held", created_at: new Date().toISOString(), shops: { name: "Bayou Bakes" } })]);
    wrap(<ShopMyOrdersView />, "/shops/orders?sent=1");
    expect(await screen.findByText("Finishing your order...")).toBeTruthy();
    expect(screen.queryByText("No orders yet.")).toBeNull();
    expect(await screen.findByText("Bayou Bakes", undefined, { timeout: 4000 })).toBeTruthy();
    expect(orders.fetchMyOrders.mock.calls.length).toBeGreaterThan(1);
  }, 8000);

  it("SHO-198 web: ?sent=1 says the card hold is going through", async () => {
    orders.fetchMyOrders.mockResolvedValue([]);
    wrap(<ShopMyOrdersView />, "/shops/orders?sent=1");
    const card = await screen.findByTestId("shop-orders-finishing");
    expect(card.textContent).toContain("Your card hold is going through.");
  });

  it.each([["sent=preorder"], ["bought=1"]])("SHO-198 web: back with ?%s (charged in full) never says card hold or only charged if the shop accepts", async (q) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      orders.fetchMyOrders.mockResolvedValue([]);
      wrap(<ShopMyOrdersView />, `/shops/orders?${q}`);
      const card = await screen.findByTestId("shop-orders-finishing");
      expect(card.textContent).toContain("Your payment went through. Your order shows here in a few seconds.");
      expect(card.textContent).not.toContain("card hold");
      await act(async () => { vi.advanceTimersByTime(31_000); });
      await waitFor(() => expect(screen.getByTestId("shop-orders-finishing").textContent).toContain("This is taking longer than usual."));
      const slow = screen.getByTestId("shop-orders-finishing").textContent ?? "";
      expect(slow).toContain("Check back in a minute or watch your notifications.");
      expect(slow).not.toContain("only charged if the shop accepts");
    } finally {
      vi.useRealTimers();
    }
  });
});

const refund = (over: Partial<ShopOrderRefund> = {}): ShopOrderRefund => ({
  refund_cents: 2256, kept_cents: 100, tax_kept_cents: 9, status: "succeeded", executed_at: "2026-12-04T18:00:00Z",
  fee_policy: "keep_card_fee", card_fee_cents: 100, ...over,
});

const CANCELLED_FREE: Partial<ShopOrder> = { status: "cancelled", close_reason: "buyer_cancelled_free" };
const CANCELLED_BY_SHOP: Partial<ShopOrder> = { status: "cancelled", close_reason: "shop_cancelled" };

describe("SHO-295: the refund line on a refunded or cancelled order", () => {
  const line = (o: ShopOrder, side: "buyer" | "shop") => {
    const r = wrap(<ShopOrderRefundLine order={o} side={side} />);
    const text = screen.queryByTestId("shop-order-refund-line")?.textContent ?? null;
    r.unmount();
    return text;
  };
  it("SHO-295 buyer: sent with its date, on its way, taking longer (failed or held), and nothing without a refund", () => {
    const closed = (r: ShopOrderRefund | null) => order({ ...CANCELLED_FREE, shop_refunds: r });
    expect(line(closed(refund()), "buyer")).toBe("Refunded $22.56 on Dec 4. Card refunds usually show up in 5 to 10 business days.");
    expect(line(closed(refund({ status: "pending", executed_at: null })), "buyer")).toBe("Your $22.56 refund is on its way to your card.");
    expect(line(closed(refund({ status: "failed" })), "buyer")).toBe("Your $22.56 refund is taking longer than usual. We're on it.");
    expect(line(closed(refund({ status: "held_for_review" })), "buyer")).toBe("Your $22.56 refund is taking longer than usual. We're on it.");
    expect(line(closed([refund()] as unknown as ShopOrderRefund), "buyer")).toMatch(/^Refunded \$22\.56/);
    expect(line(closed(null), "buyer")).toBeNull();
  });
  it("SHO-295 shop: not paid out, and the card cost when the shop carries it", () => {
    expect(line(order({ ...CANCELLED_BY_SHOP, shop_refunds: refund({ fee_policy: "full_shop_pays_fee", kept_cents: 0, tax_kept_cents: 0, card_fee_cents: 99, refund_cents: 2365 }) }), "shop"))
      .toBe("Not paid out. The $0.99 card cost comes out of your next payout.");
    expect(line(order({ ...CANCELLED_FREE, shop_refunds: refund() }), "shop")).toBe("Not paid out. The buyer got $22.56 back.");
  });
  it("SHO-295 review: the shop line says 'got back' only once the refund went through", () => {
    const shopLine = (r: ShopOrderRefund) => line(order({ ...CANCELLED_FREE, shop_refunds: r }), "shop");
    expect(shopLine(refund({ status: "settled_by_hand" }))).toBe("Not paid out. The buyer got $22.56 back.");
    for (const status of ["pending", "failed", "held_for_review"] as const) {
      expect(shopLine(refund({ status, executed_at: null }))).toBe("Not paid out. The buyer is refunded $22.56.");
    }
  });
  it("SHO-295 the order card mounts the line", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/shops/ShopOrderCard.tsx"), "utf8"));
    expect(src).toMatch(/<ShopOrderRefundLine order=\{order\} side=\{side\} \/>/);
  });
});

describe("SHO-069: the dashboard says the shop is paused", () => {
  it("SHO-069 a paused shop shows the notice, and Open again reopens it", async () => {
    api.fetchShop.mockResolvedValue({ id: "s1", paused: true });
    api.setShopPaused.mockResolvedValue(false);
    wrap(<ShopPausedBanner shopId="s1" />);
    const notice = await screen.findByTestId("shop-dashboard-paused");
    expect(within(notice).getByText("Your shop is paused. Buyers can't order.")).toBeTruthy();
    fireEvent.click(within(notice).getByRole("button", { name: "Open my shop again" }));
    await waitFor(() => expect(api.setShopPaused).toHaveBeenCalledWith(false));
    await waitFor(() => expect(confirmConsequential).toHaveBeenCalledWith("Your shop is open again."));
  });
  it("SHO-069 an open shop shows nothing; the dashboard mounts the notice and the daily limit in Shop settings", async () => {
    api.fetchShop.mockResolvedValue({ id: "s1", paused: false });
    wrap(<ShopPausedBanner shopId="s1" />);
    await waitFor(() => expect(api.fetchShop).toHaveBeenCalled());
    expect(screen.queryByTestId("shop-dashboard-paused")).toBeNull();
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/shops/ShopDashboardView.tsx"), "utf8"));
    expect(src).toMatch(/<ShopPausedBanner shopId=\{myId\.data\} \/>/);
    expect(src).toMatch(/<ShopDailyCap shopId=\{myId\.data\} \/>/);
  });
});

describe("SHO-069: Shop settings has a Take a break row", () => {
  it("SHO-069 an open shop: Take a break asks first, then pauses the shop", async () => {
    api.fetchShop.mockResolvedValue({ id: "s1", paused: false });
    api.setShopPaused.mockResolvedValue(true);
    wrap(<ShopPauseRow shopId="s1" />);
    const row = await screen.findByTestId("shop-pause-row");
    expect(within(row).getByText("Take a break")).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Pause my shop" }));
    expect(api.setShopPaused).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "Pause your shop?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Pause my shop" }));
    await waitFor(() => expect(api.setShopPaused).toHaveBeenCalledWith(true));
    // The answer (its toast) and the dialog gone, in one wait: waiting for the dialog alone passes before anything lands.
    await waitFor(() => {
      expect(confirmConsequential).toHaveBeenCalledWith("Your shop is paused.");
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
  it("SHO-069 a paused shop: the row offers Open my shop again", async () => {
    api.fetchShop.mockResolvedValue({ id: "s1", paused: true });
    api.setShopPaused.mockResolvedValue(false);
    wrap(<ShopPauseRow shopId="s1" />);
    const row = await screen.findByTestId("shop-pause-row");
    expect(row.getAttribute("data-paused")).toBe("true");
    fireEvent.click(within(row).getByRole("button", { name: "Open my shop again" }));
    await waitFor(() => expect(api.setShopPaused).toHaveBeenCalledWith(false));
  });
  it("SHO-069 the dashboard mounts the row inside Shop settings", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../components/shops/ShopDashboardView.tsx"), "utf8"));
    const settings = src.slice(src.indexOf('id="shop-settings"'));
    expect(settings).toMatch(/<ShopPauseRow shopId=\{myId\.data\} \/>/);
  });
});
