/**
 * Shops deep audit 12-03, the order sheet on /shops/:id:
 * SHO-186 the order card wears the page's card look and heading.
 * SHO-203 how you'll get it comes before the day, and the day is named for what happens on it.
 * SHO-204 an item with options is locked while a preorder is in the order (as plain items and the item sheet).
 * SHO-205 on a wide (desktop) screen the form and the total keep a readable width.
 * SHO-209 at the strike limit the button is off and says when ordering opens again.
 * SHO-210 the calendar opens on the month of the first day the shop can do it.
 * SHO-212 the order survives leaving the page (sessionStorage per shop), and a sent order is cleared.
 * SSH-23 the quantities stay on this device for a new tab, until the order goes to payment; the address never does.
 * SHO-214 a shop delivery sends the fee the buyer saw.
 * SHO-218 the sheet waits for the delivery offer and the pickup box, and its placeholder has the sheet's shape.
 * SHO-219 the cancel box says withdrawing before the shop accepts is free.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx | const SHEET_CARD = "rounded-2xl border border-border bg-card p-4 shadow-sm"; | const SHEET_CARD = "rounded-2xl border border-border bg-card p-4";
 * @mutate src/components/shops/ShopOrderSheet.tsx | : delivering \|\| helpring ? tr("sho.sheet.deliveryDay") : tr("sho.sheet.pickupDay")}</Label> | : tr("sho.sheet.readyDate")}</Label>
 * @mutate src/components/shops/ShopOrderSheet.tsx |                 locked={preorderChosen && | locked={false && preorderChosen &&
 * @mutate src/components/shops/ShopOrderSheet.tsx | const SHEET_WIDTH = "lg:max-w-2xl"; | const SHEET_WIDTH = "";
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const canSend = strikeBlocked ? false : preorder | const canSend = preorder
 * @mutate src/components/shops/ShopOrderSheet.tsx |           openAt={firstDate ?? undefined} |           openAt={undefined}
 * @mutate src/components/shops/shopCart.tsx |   // SSH-23: from here the order may be paid, so only this tab still has it (backing out unpaid puts it back).\n  forgetStartedOrder(shopId); |
 * @mutate src/components/shops/shopCart.tsx | JSON.parse(raw) : startedOrderQty(shopId); | JSON.parse(raw) : null;
 * @mutate src/components/shops/shopCart.tsx |     if (shopId) writeStoredCart(shopId, qty, shopName); |     void writeStoredCart;
 * @mutate src/components/shops/shopCart.tsx |     if (shopId) window.sessionStorage.removeItem(CART_KEY(shopId)); |     void shopId;
 * @mutate src/components/shops/ShopOrderSheet.tsx |           ? { delivery: dropoff, shopDeliveryCents: deliveryCents } |           ? { delivery: dropoff }
 * @mutate src/components/shops/ShopOrderSheet.tsx |  \|\| offer.isLoading \|\| (handover.isLoading && handover.errorUpdateCount === 0)) { |) {
 * @mutate src/components/shops/ShopOrderSheet.tsx | `${tr("sho.sheet.withdrawFree")} ${policy.detail}` | policy.detail
 * @mutate src/components/shops/ShopOrderOptions.tsx |         {locked ? ( |         {false ? (
 * @mutate src/components/shops/ShopReviewOrderBar.tsx | z-20 mx-auto w-full max-w-md" | z-20"
 * @mutate src/components/shops/ShopReviews.tsx |           <Skeleton className="h-12 w-full rounded-xl" />\n          <Skeleton className="h-12 w-full rounded-xl" /> | {t("shb.rev.loading")}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";
import type { ItemPreorder } from "@/lib/shops/preorders";
import type { ShopItemOptions } from "@/lib/shops/variants";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, onChange, openAt }: { id?: string; onChange: (v: string) => void; openAt?: string }) => (
    <button type="button" id={id} data-testid="day" data-open-at={openAt ?? ""} onClick={() => onChange("2026-10-21")}>day 2026-10-21</button>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const ext = vi.hoisted(() => ({ openExternalUrl: vi.fn(async (_url: string, _onReturn?: () => void) => undefined) }));
vi.mock("@/lib/openExternalUrl", () => ext);
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const variants = vi.hoisted(() => ({ fetchItemOptions: vi.fn() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), ...variants }));
const pre = vi.hoisted(() => ({ fetchItemPreorders: vi.fn() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), ...pre }));
const hand = vi.hoisted(() => ({ fetchHandoverMode: vi.fn() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...hand }));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn() }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), ...strikes }));
const deliv = vi.hoisted(() => ({ fetchDeliveryOffer: vi.fn() }));
vi.mock("@/lib/shops/delivery", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/delivery")>()), ...deliv }));

import ShopOrderSheet from "./ShopOrderSheet";
import { clearSentShopCart, ShopCartProvider, useShopCart } from "./shopCart";

const item = (over: Partial<ShopItem>): ShopItem => ({
  id: "p1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [], ...over,
} as unknown as ShopItem);
const TERMS: OrderTerms = {
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", paused: false, open_weekdays: [0, 1, 2, 3, 4, 5, 6],
  daily_order_cap: null, today: "2026-10-19", last_day: "2027-01-17", full_days: [],
} as OrderTerms;

// SHO-164 (train): in a shared order the form lists only the chosen lines; a card's Add to order stands in here.
function AddFig() {
  const { setQty } = useShopCart();
  return <button type="button" onClick={() => setQty((q) => ({ ...q, p1: (q.p1 ?? 0) + 1 }))}>card add Fig</button>;
}

function sheet(withCart = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const body = withCart ? <><AddFig /><ShopOrderSheet shopId="s1" /></> : <ShopOrderSheet shopId="s1" />;
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{withCart ? <ShopCartProvider shopId="s1">{body}</ShopCartProvider> : body}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  items.fetchShopItems.mockReset().mockResolvedValue([item({})]);
  orders.fetchOrderTerms.mockReset().mockResolvedValue(TERMS);
  orders.requestOrder.mockReset().mockResolvedValue("https://checkout.stripe.com/c/pay/x");
  variants.fetchItemOptions.mockReset().mockResolvedValue(new Map());
  pre.fetchItemPreorders.mockReset().mockResolvedValue(new Map());
  hand.fetchHandoverMode.mockReset().mockResolvedValue("in_person");
  strikes.fetchMyShopStrikes.mockReset().mockResolvedValue([]);
  deliv.fetchDeliveryOffer.mockReset().mockResolvedValue({ delivers: false, fee_cents: 0, radius_miles: 0 });
  ext.openExternalUrl.mockClear();
});

describe("the order sheet (Shops deep audit 12-03)", () => {
  it("SHO-186 / 205: a card like the page's others, with a readable width at 1440", async () => {
    sheet();
    const heading = await screen.findByRole("heading", { name: "Your order" });
    expect(heading.className).toContain("text-base");
    expect(heading.className).toContain("font-bold");
    const section = heading.closest("section") as HTMLElement;
    expect(section.className).toContain("shadow-sm");
    expect(section.className).toContain("lg:max-w-2xl");
    // SHO-220 (train): the totals show once something is picked.
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    expect(document.querySelector("dl")?.className).toContain("lg:max-w-sm");
  });

  it("SHO-218: waits for the delivery offer and the pickup box; the placeholder has three parts", async () => {
    let release: (v: unknown) => void = () => undefined;
    deliv.fetchDeliveryOffer.mockReturnValue(new Promise((r) => { release = r; }));
    sheet();
    await waitFor(() => expect(document.querySelector('[aria-label="Loading ordering"]')).not.toBeNull());
    const loading = document.querySelector('[aria-label="Loading ordering"]') as HTMLElement;
    // Three placeholder blocks in the sheet's shape (lines, day, totals), not one short bone.
    expect(loading.querySelectorAll(":scope > div").length).toBe(3);
    expect(screen.queryByRole("button", { name: "One more Fig candle" })).toBeNull();
    release({ delivers: false, fee_cents: 0, radius_miles: 0 });
    expect(await screen.findByRole("button", { name: "One more Fig candle" })).toBeTruthy();
    expect(screen.getByTestId("shop-order-handover-mode")).toBeTruthy();
  });

  it("SHO-203 / 210: a pickup asks for the 'Pickup day', the calendar opens on the first open day; delivery comes first", async () => {
    deliv.fetchDeliveryOffer.mockResolvedValue({ delivers: true, fee_cents: 500, radius_miles: 10 });
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    expect(screen.getByText("Pickup day")).toBeTruthy();
    expect(screen.getByTestId("day").getAttribute("data-open-at")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const how = screen.getByTestId("shop-order-delivery");
    // "How you'll get it" sits above the day picker.
    expect(how.compareDocumentPosition(screen.getByTestId("day")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Shop delivers/ }));
    expect(screen.getByText("Delivery day")).toBeTruthy();
    expect(screen.getByTestId("shop-order-next").textContent).toMatch(/^What happens next/);
  });

  it("SHO-219: the cancel box says withdrawing before the shop accepts is free", async () => {
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    expect(screen.getByTestId("shop-order-cancel-policy").textContent).toContain("Before the shop accepts, you can withdraw for free. After the shop accepts");
  });

  it("SHO-219: a rule that is free until accept is not told twice", async () => {
    orders.fetchOrderTerms.mockResolvedValue({ ...TERMS, cancel_policy: "until_accept" });
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    expect(screen.getByTestId("shop-order-cancel-policy").textContent).not.toContain("withdraw for free");
  });

  it("SHO-204: an item with options is locked while a preorder is chosen", async () => {
    items.fetchShopItems.mockResolvedValue([
      item({ id: "k", title: "King cake" }),
      item({ id: "t", title: "Tee" }),
    ]);
    pre.fetchItemPreorders.mockResolvedValue(new Map<string, ItemPreorder>([["k", {
      item_id: "k", ready_by: "2026-12-15", goal: null, goal_by: null, cap: null, ordered: 0, goal_met: false, goal_missed: false, moved: false, open: true,
    }]]));
    variants.fetchItemOptions.mockResolvedValue(new Map<string, ShopItemOptions>([["t", {
      item_id: "t", option_names: ["Size"], variants: [{ id: "v1", values: ["S"], price_cents: 1500, stock_count: null, active: true }],
    }]]));
    sheet();
    expect(await screen.findByRole("button", { name: "One more Tee (S)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "One more King cake" }));
    expect(screen.queryByRole("button", { name: "One more Tee (S)" })).toBeNull();
    expect(screen.getByTestId("shop-order-options-locked").textContent).toBe("Order this separately from your preorder.");
  });

  it("SHO-209: at the strike limit the button is off and says when ordering opens again", async () => {
    strikes.fetchMyShopStrikes.mockResolvedValue([
      { id: "a", offender_side: "buyer", reason: "buyer_no_show", given_at: "2026-10-01T00:00:00Z", expires_at: "2026-11-05T18:00:00Z" },
      { id: "b", offender_side: "buyer", reason: "buyer_no_show", given_at: "2026-10-02T00:00:00Z", expires_at: "2026-11-06T18:00:00Z" },
      { id: "c", offender_side: "buyer", reason: "buyer_no_show", given_at: "2026-10-03T00:00:00Z", expires_at: "2026-11-07T18:00:00Z" },
    ]);
    sheet();
    // SHO-420 (fix/audit-ml-1215-sho-10): at the limit the sheet keeps the strikes notice and drops the steppers,
    // the calendar and Send (ml-sho-10-sheet.test.tsx proves the notice's words).
    await screen.findByRole("heading", { name: "Your order" });
    // The strikes read has landed (its notice is drawn), THEN the steppers' absence is asserted.
    expect(await screen.findByTestId("shop-my-strikes")).toBeTruthy();
    expect(strikes.fetchMyShopStrikes).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "One more Fig candle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send order request" })).toBeNull();
  });

  it("SHO-212: the order is kept for this shop when the page goes away, and comes back", async () => {
    const first = sheet(true);
    await screen.findByTestId("shop-order-empty");
    fireEvent.click(screen.getByRole("button", { name: "card add Fig" }));
    expect(JSON.parse(window.sessionStorage.getItem("shop-cart:s1") ?? "{}")).toEqual({ p1: 1 });
    first.unmount();
    sheet(true);
    await screen.findByRole("button", { name: "One more Fig candle" });
    expect(screen.getByRole("group", { name: /Fig candle/ }).textContent).toContain("1");
  });

  it("SHO-212: a sent order is cleared when My orders says it was sent; a bad saved value reads as empty", async () => {
    sheet(true);
    await screen.findByTestId("shop-order-empty");
    fireEvent.click(screen.getByRole("button", { name: "card add Fig" }));
    fireEvent.click(await screen.findByTestId("day"));
    fireEvent.click(screen.getByRole("button", { name: "Send order request" }));
    await waitFor(() => expect(ext.openExternalUrl).toHaveBeenCalled());
    expect(window.sessionStorage.getItem("shop-cart:s1")).not.toBeNull();
    clearSentShopCart();
    expect(window.sessionStorage.getItem("shop-cart:s1")).toBeNull();
    window.sessionStorage.setItem("shop-cart:s1", "not json");
    const { readStoredCart } = await import("./shopCart");
    expect(readStoredCart("s1")).toEqual({});
  });

  it("SSH-23: a new tab has the items again until the order goes to payment, and never the address", async () => {
    const { markShopCartSent, readStoredCart, writeStoredDetails } = await import("./shopCart");
    window.localStorage.clear();
    const Add = () => { const { setQty } = useShopCart(); return <button type="button" onClick={() => setQty({ p1: 2 })}>add</button>; };
    const page = render(<ShopCartProvider shopId="s1" shopName="Marie's Wreaths"><Add /></ShopCartProvider>);
    fireEvent.click(screen.getByRole("button", { name: "add" }));
    writeStoredDetails("s1", { readyDate: "", how: "shop", note: "Side gate", addr: { line1: "100 Main St", line2: "", city: "Lafayette", postal_code: "70501" }, svc: { line1: "", city: "", postal_code: "" } });
    expect(JSON.stringify({ ...window.localStorage })).not.toMatch(/Main St|Side gate/);
    page.unmount();
    window.sessionStorage.clear(); // the tab closed
    expect(readStoredCart("s1")).toEqual({ p1: 2 });
    markShopCartSent("s1");
    window.sessionStorage.clear();
    expect(readStoredCart("s1")).toEqual({});
  });

  it("SHO-214: a shop delivery sends the fee the buyer saw", async () => {
    deliv.fetchDeliveryOffer.mockResolvedValue({ delivers: true, fee_cents: 500, radius_miles: 10 });
    sheet();
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    fireEvent.click(screen.getByRole("button", { name: /^Shop delivers/ }));
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "100 Main St" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
    fireEvent.change(screen.getByLabelText(/ZIP/), { target: { value: "70501" } });
    fireEvent.click(screen.getByTestId("day"));
    fireEvent.click(screen.getByRole("button", { name: "Send order request" }));
    await waitFor(() => expect(orders.requestOrder).toHaveBeenCalled());
    expect(orders.requestOrder.mock.calls[0][0]).toMatchObject({ delivery: { line1: "100 Main St" }, shopDeliveryCents: 500 });
  });

  it("SHO-205 / 186: the Review order bar is a pill at 1440; reviews load as two placeholder rows", () => {
    const src = (f: string) => blankComments(readFileSync(resolve(__dirname, f), "utf8"));
    expect(src("ShopReviewOrderBar.tsx")).toMatch(/data-shop-review-bar=""/);
    expect(src("ShopReviewOrderBar.tsx")).toMatch(/className="sticky bottom-3 z-20 mx-auto w-full max-w-md"/);
    expect(src("ShopReviews.tsx").match(/<Skeleton className="h-12 w-full rounded-xl" \/>/g)).toHaveLength(2);
  });
});
