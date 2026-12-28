/**
 * Fix queue 12-03, packet Q2-08: the Shops buyer's order sheet, rendered.
 *   SHO-195: the refund rule says the real cutoff for the day picked, or that it has already passed.
 *   SHO-196: a service reads as a service (its day, its note, how it finishes; a visit where nobody was home).
 *   SHO-197: the order sheet, its item sheet and the Shops words they draw speak Spanish; English is word for word the same.
 *   SHO-200: one line under the greyed-out send button says what is still missing.
 *   SHO-511 (buy-path slices): the cancel dialogs, the handover step on an order card and the shop chat speak Spanish.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx | {refundLine && <p className="text-ds-11 font-semibold" | {false && <p className="text-ds-11 font-semibold"
 * @mutate src/components/shops/shopOrderSheetWords.ts |   if (now.getTime() >= cutoff) { |   if (false) {
 * @mutate src/components/shops/shopOrderSheetWords.ts |   const tapEndsIt = terms.cancel_policy === "until_handover" && terms.ready_tap_cancel !== "never_shortens"; |   const tapEndsIt = false;
 * @mutate src/components/shops/ShopOrderSheet.tsx | by={helpring ? "helpr" : "shop"} /> : service ? ( | by={helpring ? "helpr" : "shop"} /> : false ? (
 * @mutate src/components/shops/ShopOrderSheet.tsx | >{service ? tr("sho.sheet.serviceDay") : delivering \|\| helpring | >{false ? tr("sho.sheet.serviceDay") : delivering \|\| helpring
 * @mutate src/components/shops/ShopOrderSheet.tsx | placeholder={service ? tr("sho.sheet.notePhService") : tr("sho.sheet.notePh")} | placeholder={tr("sho.sheet.notePh")}
 * @mutate src/components/shops/ShopOrderCard.tsx | : service ? "sho.dateService" : "sho.dateReady" | : "sho.dateReady"
 * @mutate src/components/shops/ShopOrderCancel.tsx |   const atHome = order.shop_order_lines.some((l) => !!l.at_buyer); |   const atHome = false;
 * @mutate src/components/shops/ShopOrderSheet.tsx | aria-describedby={missing ? "shop-order-missing" : undefined} |
 * @mutate src/components/shops/shopOrderSheetWords.ts |     if (o.needsHelprPrice) return tr("sho.need.helprPrice"); |
 * @mutate src/components/shops/shopOrderSheetWords.ts |     if (o.atHome && !o.workAddressOk) return tr("sho.need.workAddress"); |
 * @mutate src/lib/shops/shopWords.ts |   return wordInLang(shopWordKey(english), english); |   return english;
 * @mutate src/lib/shops/errors.ts |     const words = wordInLang(`she.${code}`, text, code === |     const words = ((_k: string, english: string, _v: unknown) => english)(`she.${code}`, text, code ===
 * @mutate src/lib/i18n/es.ts |   ...esShopWords, |
 * @mutate src/components/shops/ShopOrderCancel.tsx |   if (!q.can_cancel) return tr("sho.cx.cannot"); |   if (!q.can_cancel) return "This order can't be cancelled any more.";
 * @mutate src/components/shops/ShopOrderCancel.tsx | title={tr("sho.cx.title")} | title="Cancel this order?"
 * @mutate src/components/shops/ShopOrderCancel.tsx | placeholder={t("sho.cx.reasonPh")} | placeholder="Our oven broke"
 * @mutate src/lib/shops/preorders.ts |   return wordInLang("shw.pre.cancelBack", `You get everything you paid back: ${formatCents(back)}. The shop is told.`, { amount: formatCents(back) }); |   return `You get everything you paid back: ${formatCents(back)}. The shop is told.`;
 * @mutate src/components/shops/ShopHandoverActions.tsx | title={service ? tr("sho.ho.workDoneQ") : tr("sho.ho.gotOrderQ")} | title={service ? "Is the work done?" : "Got your order?"}
 * @mutate src/components/shops/ShopHandoverActions.tsx | {tr("sho.ho.restOwed")} | Waiting for the buyer to pay the rest.
 * @mutate src/lib/shops/handoverWords.ts | you have it. If you didn't get it, tell us within 48 hours.")}`,\n  buyerGotIt: wordInLang("sho.ho.goods.buyerGotIt", "I got it"), | you have it. If you didn't get it, tell us within 48 hours.")}`,\n  buyerGotIt: "I got it",
 * @mutate src/lib/shops/handoverWords.ts | return order.handover_mode === "porch" ? wordInLang("sho.ho.introPorch", "The shop leaves it out for you to pick up.") | return order.handover_mode === "porch" ? "The shop leaves it out for you to pick up."
 * @mutate src/components/shops/ShopTalk.tsx | {t.side === "buyer" ? tr("msg.shop.privacyBuyer") : tr("msg.shop.privacyShop")} | Only you and the shop can read this.
 * @mutate src/components/shops/ShopTalk.tsx | aria-label={send.isPending ? tr("msg.shop.sending") : tr("msg.shop.send")} | aria-label={send.isPending ? "Sending…" : "Send"}
 * @mutate src/components/shops/ShopTalk.tsx | if (!t.shop_off) return tr("msg.shop.closedRead"); | if (!t.shop_off) return "This chat is closed. You can still read it.";
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms, ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange, placeholder }: { onChange: (v: string) => void; placeholder: string }) => (
    <button type="button" data-testid="day" data-placeholder={placeholder} onClick={() => onChange("2026-10-21")}>21</button>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({
  fetchOrderTerms: vi.fn(), requestOrder: vi.fn(), fetchCancelQuote: vi.fn(), buyerCancelOrder: vi.fn(), shopCancelOrder: vi.fn(), reportNoShow: vi.fn(),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
const preorders = vi.hoisted(() => ({ cancelPreorder: vi.fn() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map(), ...preorders }));
const hv = vi.hoisted(() => ({ row: null as null | Record<string, unknown>, confirmPickup: vi.fn() }));
vi.mock("@/lib/shops/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "porch",
  fetchHandovers: async (ids: string[]) => new Map(hv.row ? ids.map((id) => [id, hv.row]) : []), confirmPickup: hv.confirmPickup,
}));
const TALK = "11111111-1111-4111-8111-111111111111";
const talkView = vi.hoisted(() => ({ current: null as null | Record<string, unknown>, rows: [] as unknown[] }));
vi.mock("@/lib/shops/talk", () => ({
  SHOP_TALKS_PAGE: 50,
  MY_SHOP_TALKS_KEY: ["shops", "my-talks"],
  fetchMyShopTalks: async () => talkView.rows,
  openShopTalk: vi.fn(), openShopOrderTalk: vi.fn(), openShopRequestTalk: vi.fn(), sendShopTalkMessage: vi.fn(), blockShopTalkOther: vi.fn(),
  fetchShopTalk: async () => talkView.current,
  markShopTalkRead: async () => undefined,
}));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: true, fee_cents: 500, radius_miles: 10, helpr_delivery: true }),
}));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn() }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), ...strikes }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));

import ShopItemsList from "@/components/shops/ShopItemsList";
import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import ShopReviewOrderBar from "@/components/shops/ShopReviewOrderBar";
import { BuyerCancelOrder, BuyerCancelPreorder, ShopCancelOrder } from "@/components/shops/ShopOrderCancel";
import { orderDateLine } from "@/components/shops/ShopOrderCard";
import { ShopCartProvider, useShopCart } from "@/components/shops/shopCart";
import { refundTimeLine } from "@/components/shops/shopOrderSheetWords";
import { SHOP_ITEM_TYPE_LABEL } from "@/lib/shops/items";
import { cancelPolicyText, CANCEL_POLICIES, ORDER_HOLD_TEXT, orderStatusLabel, READY_TAP_CANCELS, SHOP_SERVICE_FEE_INCLUDED } from "@/lib/shops/orders";
import { SHOPS_ERROR_COPY, shopsErrorMessage } from "@/lib/shops/errors";
import { shopStrikeReasonWords } from "@/lib/shops/strikes";
import { shopWordKey } from "@/lib/shops/shopWords";
import { deliveryAddressProblem } from "@/lib/shops/delivery";
import { enShopWords } from "@/lib/i18n/enShopWords";
import { esShopWords } from "@/lib/i18n/esShopWords";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { esShopOrders } from "@/lib/i18n/esShopOrders";
import { toast } from "sonner";
import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import { ShopOrderMessageButton, ShopTalkFromLink, ShopTalksCard, closedChatText } from "@/components/shops/ShopTalk";
import { enMessages } from "@/lib/i18n/enMessages";
import { esMessages } from "@/lib/i18n/esMessages";
import { Route, Routes } from "react-router-dom";

/** SHO-164 (12-16): on a page with one shared order, items go in from their cards; this stands in for a card's "Add to order". */
function Seed({ id, n = 1 }: { id: string; n?: number }) {
  const { setQty } = useShopCart();
  return <button type="button" data-testid={`seed-${id}`} onClick={() => setQty((q) => ({ ...q, [id]: n }))}>{`+${id}`}</button>;
}

const EN: Record<string, string> = enShopWords;
const ES: Record<string, string> = esShopWords;
const TERMS: OrderTerms = {
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", paused: false, open_weekdays: [0, 1, 2, 3, 4, 5, 6],
  daily_order_cap: null, today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const item = (id: string, title: string, over: Partial<ShopItem> = {}) => ({
  id, kind: "made", subtype: "candles", status: "live", title, description: "", price_cents: 4000, lead_time_days: 0, stock_count: null,
  home_kitchen: false, photos: [], ...over,
}) as unknown as ShopItem;
const candle = item("p1", "Fig candle");
const lawn = item("p2", "Mowing", { kind: "service", subtype: "outdoor_work" } as Partial<ShopItem>);
const rug = item("p3", "Rug cleaning", { kind: "service", subtype: "fabric_cleaning", at_buyer: true } as Partial<ShopItem>);

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const sheet = () => wrap(<ShopOrderSheet shopId="s1" />);
const add = async (title: string) => fireEvent.click(await screen.findByRole("button", { name: `One more ${title}` }));
const at = (iso: string) => vi.setSystemTime(new Date(iso));
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-19T15:00:00Z");
  items.fetchShopItems.mockResolvedValue([candle, lawn, rug]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
  strikes.fetchMyShopStrikes.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  __resetLangForTests();
});

describe("SHO-195: the refund cutoff for the day picked", () => {
  it("SHO-195: the evening before the ready date, a 24-hour rule says the refund time has already passed", async () => {
    at("2026-10-21T01:00:00Z"); // 8 PM on Tuesday Oct 20 in Louisiana; the ready date is Wednesday Oct 21
    sheet();
    await add("Fig candle");
    expect(screen.queryByTestId("shop-order-refund-time")).toBeNull();
    fireEvent.click(screen.getByTestId("day"));
    expect(screen.getByTestId("shop-order-refund-time").textContent).toBe(
      "For Wednesday, Oct 21, the refund time has already passed. Once the shop accepts, this order is final. You can still withdraw it for free until the shop answers.",
    );
    expect(screen.getByTestId("shop-order-cancel-policy").textContent).toContain("already passed");
  });

  it("SHO-195: with time left, it names the last day and time, in Louisiana time", async () => {
    sheet();
    await add("Fig candle");
    fireEvent.click(screen.getByTestId("day"));
    // Midnight at the start of Tuesday Oct 20 in Louisiana: the last minute is Monday's.
    expect(screen.getByTestId("shop-order-refund-time").textContent).toMatch(/^You can cancel for a refund until Monday, Oct 19(?: at|,) 11:59\sPM\.$/);
  });

  it("SHO-195: each rule, to the minute", () => {
    const line = (cancel_policy: OrderTerms["cancel_policy"], ready_tap_cancel: OrderTerms["ready_tap_cancel"], now: string) =>
      refundTimeLine({ cancel_policy, ready_tap_cancel }, "2026-10-21", new Date(now));
    expect(line("until_accept", undefined, "2026-10-19T15:00:00Z")).toBeNull();
    expect(line("until_24h_before_ready", undefined, "2026-10-20T04:59:00Z")).toMatch(/^You can cancel/);
    expect(line("until_24h_before_ready", undefined, "2026-10-20T05:00:00Z")).toMatch(/already passed/);
    expect(line("until_handover", "never_shortens", "2026-10-21T04:59:00Z")).toMatch(/Tuesday, Oct 20(?: at|,) 11:59\sPM\.$/);
    expect(line("until_handover", "never_shortens", "2026-10-21T05:00:00Z")).toMatch(/already passed/);
    // The shop's ready tap can end it sooner, and the line says so.
    for (const tap of ["ends_at_tap", "from_day_before", undefined] as const) {
      expect(line("until_handover", tap, "2026-10-19T15:00:00Z"), String(tap)).toMatch(/PM, or sooner if the shop marks it ready\.$/);
    }
    expect(refundTimeLine(TERMS, "")).toBeNull();
  });
});

describe("SHO-196: a service reads as a service", () => {
  it("SHO-196: lawn care has a service day, a service note and no pickup or left-out words", async () => {
    sheet();
    await add("Mowing");
    expect(screen.getByText("Day of the service")).toBeTruthy();
    expect(screen.queryByText("Pickup day")).toBeNull();
    expect(screen.getByPlaceholderText("Time of day you'd like, gate code, what needs doing")).toBeTruthy();
    expect(screen.getByTestId("shop-order-service-how").textContent).toMatch(/^The shop does the work for the day you pick\. Once it's finished, confirm it on your order\./);
    expect(screen.queryByTestId("shop-order-handover-mode")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Left out for pickup|leaves your order out/);
  });

  it("SHO-196: work at the buyer's place says so; a candle keeps the pickup words", async () => {
    sheet();
    await add("Rug cleaning");
    expect(screen.getByTestId("shop-order-service-how").textContent).toMatch(/at your place on the day you pick/);
    fireEvent.click(screen.getByRole("button", { name: "One less Rug cleaning" }));
    await add("Fig candle");
    expect(await screen.findByTestId("shop-order-handover-mode")).toBeTruthy();
    // SHO-203: a pickup's day is the "Pickup day".
    expect(screen.getByText("Pickup day")).toBeTruthy();
    expect(screen.queryByTestId("shop-order-service-how")).toBeNull();
  });

  const order = (line: Record<string, unknown>) => ({
    id: "o1", status: "accepted", ready_date: "2026-10-10", captured_at: "2026-10-09T10:00:00Z", handed_over_at: null, closed_at: null,
    preorder_item_id: null, handover_mode: "in_person", fulfillment: "pickup", shop_order_lines: [{ id: "l1", title: "x", quantity: 1, ...line }],
  }) as unknown as ShopOrder;

  it("SHO-196: the order card names the service day", () => {
    expect(orderDateLine(order({ kind: "service" }))).toMatch(/^Service day /);
    expect(orderDateLine(order({ kind: "made" }))).toMatch(/^Ready /);
  });

  it("SHO-196: a shop that went and found nobody home reports that, not a buyer who didn't come", async () => {
    wrap(<ShopCancelOrder order={order({ kind: "service", at_buyer: true })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Nobody was there" }));
    expect(await screen.findByText("Couldn't do the work?")).toBeTruthy();
    expect(screen.getByText(/^Only report this if you went on the booked day and nobody let you in\. The buyer has 48 hours/)).toBeTruthy();
    cleanup();
    wrap(<ShopCancelOrder order={order({ kind: "service" })} />);
    expect(await screen.findByRole("button", { name: "Buyer didn't show" })).toBeTruthy();
  });
});

describe("SHO-200: the greyed-out send button says what is missing", () => {
  const missing = () => screen.queryByTestId("shop-order-missing")?.textContent ?? null;
  const send = () => screen.getByRole("button", { name: "Send order request" }) as HTMLButtonElement;

  it("SHO-200: item, then day, then nothing; tied to the button for a screen reader", async () => {
    sheet();
    await screen.findByRole("button", { name: "One more Fig candle" });
    expect(missing()).toBe("Pick at least one item.");
    expect(send().disabled).toBe(true);
    expect(document.getElementById(send().getAttribute("aria-describedby") ?? "")?.textContent).toBe("Pick at least one item.");
    await add("Fig candle");
    expect(missing()).toBe("Pick a ready date.");
    fireEvent.click(screen.getByTestId("day"));
    expect(missing()).toBeNull();
    expect(send().disabled).toBe(false);
    expect(send().getAttribute("aria-describedby")).toBeNull();
  });

  it("SHO-200: a delivery asks for the address, then the Helpr price", async () => {
    sheet();
    await add("Fig candle");
    fireEvent.click(screen.getByTestId("day"));
    fireEvent.click(await screen.findByRole("button", { name: /^Helpr delivery · / }));
    expect(missing()).toBe("Enter the street address.");
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "100 Main St" } });
    expect(missing()).toBe("Enter the city.");
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
    expect(missing()).toBe("Enter a 5-digit ZIP code.");
    fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "70501" } });
    expect(missing()).toBe("See the Helpr delivery price first.");
    expect(send().disabled).toBe(true);
  });

  it("SHO-200: work at the buyer's place asks for its day, its address, and to be on its own", async () => {
    sheet();
    await add("Rug cleaning");
    expect(missing()).toBe("Pick the day of the service.");
    fireEvent.click(screen.getByTestId("day"));
    expect(missing()).toBe("Add the street, city and Louisiana ZIP code for the work.");
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "100 Main St" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
    fireEvent.change(screen.getByLabelText("ZIP code"), { target: { value: "70501" } });
    expect(missing()).toBeNull();
    await add("Fig candle");
    expect(missing()).toBe("Take the other items out of this order.");
    expect(send().disabled).toBe(true);
  });

  it("SHO-200: a day the shop can't do asks for another", async () => {
    orders.fetchOrderTerms.mockResolvedValue({ ...TERMS, full_days: ["2026-10-21"] });
    sheet();
    await add("Fig candle");
    fireEvent.click(screen.getByTestId("day"));
    expect(missing()).toBe("Pick a different day.");
  });
});

describe("SHO-197: checkout in Spanish", () => {
  /** English words no Spanish sentence on this screen holds (brand words Shops, Helpr and Louisiana are the same in both). */
  const ENGLISH = /\b(the|your|you|order|pick|day|ready|card|shop|cancel|refund|address|delivery|price|with|until|strikes?)\b/i;
  const readAll = (root: ParentNode) => [
    ...[...root.querySelectorAll("*")].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "")),
    ...[...root.querySelectorAll("[aria-label],[placeholder],[data-placeholder]")].flatMap((el) => ["aria-label", "placeholder", "data-placeholder"].map((a) => el.getAttribute(a) ?? "")),
  ].filter((x) => ENGLISH.test(x));

  it("SHO-197: the order sheet, the item sheet and the bar show no English sentence", async () => {
    items.fetchShopItems.mockResolvedValue([item("p1", "Vela"), item("p2", "Tapete", { kind: "service", subtype: "fabric_cleaning", at_buyer: true } as Partial<ShopItem>)]);
    strikes.fetchMyShopStrikes.mockResolvedValue([{ id: "k1", offender_side: "buyer", reason: "buyer_no_show", given_at: "2026-10-01T00:00:00Z", expires_at: "2026-12-01T18:00:00Z" }]);
    await spanish();
    wrap(<ShopCartProvider><Seed id="p1" /><Seed id="p2" /><ShopOrderSheet shopId="s1" /><ShopReviewOrderBar shopId="s1" /></ShopCartProvider>);
    expect((await screen.findByTestId("shop-order-empty")).textContent).toBe("Toque un artículo de arriba para agregarlo a su pedido.");
    fireEvent.click(screen.getByTestId("seed-p1"));
    await screen.findByRole("button", { name: "Uno más de Vela" });
    fireEvent.click(screen.getByTestId("day"));
    expect(await screen.findByText(/^Usted no recogió un pedido\. Termina el 1 dic\.+$/)).toBeTruthy();
    expect(screen.getByTestId("shop-order-cancel-policy").textContent).toMatch(/^Cancele con devolución hasta 24 horas antes de la fecha de entrega/);
    expect(screen.getByTestId("shop-order-refund-time").textContent).toMatch(/^Puede cancelar con devolución hasta el lunes/);
    expect((await screen.findByTestId("shop-order-handover-mode")).textContent).toMatch(/^Se deja afuera para recoger/);
    expect(screen.getByRole("button", { name: "Enviar solicitud de pedido" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Revisar el pedido \(1\)/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^Entrega con Helpr · / }));
    expect(screen.getByTestId("shop-order-missing").textContent).toBe("Escriba la calle y el número.");
    expect(readAll(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Quitar Vela de su pedido" }));
    fireEvent.click(screen.getByTestId("seed-p2"));
    expect(screen.getByTestId("shop-order-service-address")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-197: an item's own sheet", async () => {
    items.fetchShopItems.mockResolvedValue([item("p1", "Vela")]);
    await spanish();
    wrap(<ShopCartProvider><ShopItemsList shopId="s1" orderable /></ShopCartProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Vela" }));
    const body = await screen.findByTestId("shop-item-sheet");
    expect(body.textContent).toContain("Velas · Listo el mismo día");
    expect(screen.getByRole("button", { name: "Agregar al pedido" })).toBeTruthy();
    expect(readAll(body)).toEqual([]);
  });

  it("SHO-197: a refused order reads in Spanish, whether the code or its English words come back", async () => {
    expect(shopsErrorMessage({ message: "day_full" })).toBe(SHOPS_ERROR_COPY.day_full);
    await spanish();
    expect(shopsErrorMessage({ message: "day_full" })).toBe("Ese día está lleno. Elija otro día.");
    expect(shopsErrorMessage({ message: "x", userMessage: SHOPS_ERROR_COPY.out_of_stock })).toBe(ES["she.out_of_stock"]);
    expect(shopsErrorMessage({ message: "terms_changed" })).toBe(ES["she.terms_changed"]);
    expect(shopsErrorMessage({ message: "invalid_session" })).toBe(ES["she.invalid_payment"]);
    expect(shopsErrorMessage(null)).toBe(ES["she.generic"]);
  });

  it("SHO-197: every Shops sentence the checkout draws has its key, its English word for word and its Spanish", async () => {
    const status = (["buyer", "shop"] as const).flatMap((side) => [
      ...["awaiting_hold", "held", "accepted", "declined", "expired", "cancelled", "superseded", "handed_over", "refunded", "partially_refunded"].flatMap((s) =>
        [null, "buyer_cancelled", "buyer_cancelled_free", "buyer_cancelled_late", "buyer_no_show", "shop_cancelled", "no_ready_photo", "admin_refunded", "refunded_by_hand",
          "preorder_cancelled", "preorder_date_moved", "preorder_goal_missed", "preorder_shop_late", "no_answer", "day_full", "amount_mismatch"].flatMap((close_reason) =>
          [null, "2026-10-01T00:00:00Z"].flatMap((captured_at) => [{}, { is_digital: true }, { preorder_item_id: "p" }].map((more) =>
            orderStatusLabel({ status: s, close_reason, captured_at, ...more } as Parameters<typeof orderStatusLabel>[0], side))))),
    ]);
    const sentences = [...new Set([
      ORDER_HOLD_TEXT, SHOP_SERVICE_FEE_INCLUDED, ...status, ...Object.values(SHOP_ITEM_TYPE_LABEL),
      ...CANCEL_POLICIES.flatMap((p) => READY_TAP_CANCELS.map((r) => cancelPolicyText(p, r).label)),
      ...["buyer_cancelled_late", "buyer_no_show", "shop_cancelled", "no_ready_photo", "problem_shop_fault", "admin_strike", "other"].map(shopStrikeReasonWords),
      deliveryAddressProblem({ line1: "", city: "", postal_code: "" }) ?? "",
    // SHO-368 (train): "Sold · paid to you <day>" is the filled key shw.soldPaidOn ({day}), checked below, not a fixed line.
    ])].filter((s) => !s.startsWith("Sold · paid to you "));
    expect(EN["shw.soldPaidOn"]).toBe("Sold · paid to you {day}");
    expect(sentences.length).toBeGreaterThan(90);
    for (const s of sentences) expect(EN[shopWordKey(s)], s).toBe(s);
    for (const p of CANCEL_POLICIES) {
      for (const r of READY_TAP_CANCELS) {
        expect(EN[`shw.cancel.${p === "until_handover" ? r : p}`], `${p} ${r}`).toBe(cancelPolicyText(p, r).detail);
      }
    }
    for (const [k, english] of Object.entries(EN)) {
      if (k.startsWith("she.")) expect(shopsErrorMessage({ message: k.slice(4) }), k).toBe(english);
      expect(ES[k], k).toBeTruthy();
      expect(ES[k], k).not.toBe(english);
    }
    await spanish();
    for (const s of sentences) {
      expect(ES[shopWordKey(s)], s).toBeTruthy();
    }
    expect(orderStatusLabel({ status: "held", close_reason: null, captured_at: null })).toBe("Esperando a la tienda (tarjeta retenida, no cobrada)");
  });
});

describe("SHO-511: the cancel dialogs in Spanish (buy path)", () => {
  // Marked ready: with its day over and no ready mark an order offers no buyer cancel (SSH-01).
  const READY = { order_id: "o1", ready_at: "2026-10-10T12:00:00Z" } as never;
  afterEach(() => { hv.row = null; });
  const ENGLISH = /\b(the|your|you|order|pick|day|ready|card|shop|cancel|cancelled|refund|refunded|keep|buyer|paid|back|why|report|now|not|with|until|strikes?)\b/i;
  const readAll = (root: ParentNode) => [
    ...[...root.querySelectorAll("*")].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "")),
    ...[...root.querySelectorAll("[aria-label],[placeholder]")].flatMap((el) => ["aria-label", "placeholder"].map((a) => el.getAttribute(a) ?? "")),
  ].filter((x) => ENGLISH.test(x));
  const accepted = (over: Record<string, unknown> = {}, line: Record<string, unknown> = { kind: "made" }) => ({
    id: "o1", status: "accepted", ready_date: "2026-10-10", captured_at: "2026-10-09T10:00:00Z", handed_over_at: null, closed_at: null,
    preorder_item_id: null, handover_mode: "in_person", fulfillment: "pickup", cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before",
    total_cents: 4000, shop_order_lines: [{ id: "l1", title: "x", quantity: 1, ...line }], ...over,
  }) as unknown as ShopOrder;
  const QUOTES = [
    { unavailable: true, can_cancel: false },
    { can_cancel: false },
    { can_cancel: true, free: true, paid_cents: 4000, refund_cents: 3850 },
    { can_cancel: true, free: true, paid_cents: 4000, refund_cents: 4000 },
    { can_cancel: true, free: false, refund_cents: 500 },
    { can_cancel: true, free: false, refund_cents: 0 },
  ];

  it("SHO-511: the buyer's cancel dialog, every answer it can give, and its toasts", async () => {
    await spanish();
    hv.row = READY;
    for (const q of QUOTES) {
      orders.fetchCancelQuote.mockResolvedValue(q);
      wrap(<BuyerCancelOrder order={accepted()} />);
      fireEvent.click(await screen.findByTestId("shop-buyer-cancel"));
      expect(await screen.findByText("¿Cancelar este pedido?")).toBeTruthy();
      await screen.findByRole("button", { name: "Conservar mi pedido" });
      await act(async () => { await Promise.resolve(); });
      expect(screen.queryByText(/^Revisando/), JSON.stringify(q)).toBeNull();
      expect(readAll(document.body), JSON.stringify(q)).toEqual([]);
      cleanup();
    }
    orders.fetchCancelQuote.mockResolvedValue(QUOTES[2]);
    orders.buyerCancelOrder.mockResolvedValue({ refundCents: 3850 });
    wrap(<BuyerCancelOrder order={accepted()} />);
    fireEvent.click(await screen.findByTestId("shop-buyer-cancel"));
    expect(await screen.findByText(/^Todavía puede cancelar con devolución\. Usted pagó \$40\.00 y recibe \$38\.50/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar el pedido" }));
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Pedido cancelado. Los $38.50 van de regreso a su tarjeta. Las devoluciones a la tarjeta suelen verse en 5 a 10 días hábiles.", undefined));
  });

  it("SHO-511: the buyer's preorder cancel", async () => {
    await spanish();
    preorders.cancelPreorder.mockResolvedValue({ refundCents: null });
    wrap(<BuyerCancelPreorder order={accepted({ preorder_item_id: "p1" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar la preventa" }));
    expect(await screen.findByText("¿Cancelar esta preventa?")).toBeTruthy();
    expect(screen.getByText("Se le devuelve todo lo que pagó: $40.00. Se le avisa a la tienda.")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar la preventa" }).slice(-1)[0]);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Preventa cancelada. Su devolución va de regreso a su tarjeta. Las devoluciones a la tarjeta suelen verse en 5 a 10 días hábiles.", undefined));
  });

  it("SHO-511: the shop's cancel and no-show dialogs", async () => {
    await spanish();
    wrap(<ShopCancelOrder order={accepted({}, { kind: "service" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "El comprador no vino" }));
    expect(await screen.findByText("¿El comprador no vino?")).toBeTruthy();
    expect(screen.getByText(/^Repórtelo solo si de verdad no estuvo\. El comprador tiene 48 horas/)).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    fireEvent.click(await screen.findByTestId("shop-seller-cancel"));
    expect(await screen.findByText("¿Cancelar este pedido aceptado?")).toBeTruthy();
    expect(screen.getByPlaceholderText("Se nos descompuso el horno")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-511: English is unchanged, and every cancel key has its Spanish", async () => {
    hv.row = READY;
    orders.fetchCancelQuote.mockResolvedValue(QUOTES[2]);
    wrap(<BuyerCancelOrder order={accepted()} />);
    fireEvent.click(await screen.findByTestId("shop-buyer-cancel"));
    expect(await screen.findByText("You can still cancel for a refund. You paid $40.00 and get $38.50 back (a small card processing cost isn't refunded). The shop is told not to make it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep my order" })).toBeTruthy();
    cleanup();
    hv.row = null;
    wrap(<BuyerCancelPreorder order={accepted({ preorder_item_id: "p1" })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel preorder" }));
    expect(await screen.findByText("You get everything you paid back: $40.00. The shop is told.")).toBeTruthy();
    const EN_O: Record<string, string> = enShopOrders;
    const ES_O: Record<string, string> = esShopOrders;
    const keys = Object.keys(EN_O).filter((k) => k.startsWith("sho.cx."));
    expect(keys.length).toBeGreaterThan(25);
    for (const k of keys) {
      expect(ES_O[k], k).toBeTruthy();
      expect(ES_O[k], k).not.toBe(EN_O[k]);
    }
    expect(ES["shw.pre.cancelBack"]).toBeTruthy();
  });
});

describe("SHO-511: the handover step on an order card in Spanish (buy path)", () => {
  // Letter-aware edges: "reportó" is Spanish, not the English "report".
  const ENGLISH = /(?<!\p{L})(the|your|you|order|pick|picked|pickup|day|ready|photo|card|shop|buyer|paid|got|get|done|mark|marked|handed|over|report|reported|problem|work|rest|preorder|not|now|with|until|tap|add|remove|happened|nobody|wrong)(?!\p{L})/iu;
  const readAll = (root: ParentNode) => [
    ...[...root.querySelectorAll("*")].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "")),
    ...[...root.querySelectorAll("[aria-label],[placeholder],[alt]")].flatMap((el) => ["aria-label", "placeholder", "alt"].map((a) => el.getAttribute(a) ?? "")),
  ].filter((x) => ENGLISH.test(x));
  const order = (over: Record<string, unknown> = {}, line: Record<string, unknown> = { kind: "made" }) => ({
    id: "o1", status: "accepted", ready_date: "2026-10-10", captured_at: "2026-10-09T10:00:00Z", handed_over_at: null, closed_at: null,
    preorder_item_id: null, handover_mode: "in_person", fulfillment: "pickup", helpr_unfilled_at: null, payment_plan: "full",
    total_cents: 4000, shop_order_lines: [{ id: "l1", title: "x", quantity: 1, ...line }], ...over,
  }) as unknown as ShopOrder;
  const row = (over: Record<string, unknown> = {}) => ({ ready_at: null, ready_photo_path: null, confirmed_at: null, confirmed_how: null, problem_at: null, shop_confirmed_at: null, ...over });
  const show = async (o: ShopOrder, side: "buyer" | "shop", testId = "shop-handover-actions") => {
    wrap(<ShopHandoverActions order={o} side={side} userId="u1" />);
    return screen.findByTestId(testId);
  };
  afterEach(() => { hv.row = null; hv.confirmPickup.mockReset(); });

  it("SHO-511: the buyer's step, goods and service, its dialogs and its toast", async () => {
    await spanish();
    hv.row = row({ ready_at: "2026-10-09T12:00:00Z", ready_photo_path: "p/x.jpg", shop_confirmed_at: "2026-10-10T12:00:00Z" });
    const box = await show(order(), "buyer");
    await vi.waitFor(() => expect(box.textContent).toMatch(/^Usted lo recoge en la tienda\. La tienda lo marcó como listo\. La tienda dice que usted ya lo tiene/));
    expect(screen.getByRole("button", { name: "Ver la foto de la tienda" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "No lo recibí" }));
    expect(await screen.findByText("¿No recibió su pedido?")).toBeTruthy();
    expect(screen.getByPlaceholderText("No había nadie cuando fui a recoger")).toBeTruthy();
    expect(screen.getByText("Agregar una foto (opcional)")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row();
    hv.confirmPickup.mockResolvedValue(undefined);
    await show(order({}, { kind: "service" }), "buyer");
    fireEvent.click(await screen.findByRole("button", { name: "Ya está hecho" }));
    expect(await screen.findByText("¿Ya está hecho el trabajo?")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    fireEvent.click(screen.getAllByRole("button", { name: "Ya está hecho" }).slice(-1)[0]);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Gracias. El pedido está terminado."));
    cleanup();

    hv.row = row();
    const porch = await show(order({ handover_mode: "porch" }), "buyer");
    await vi.waitFor(() => expect(screen.getByTestId("shop-handover-safety").textContent).toMatch(/^¿Todavía no está afuera\? La tienda tiene todo el /));
    expect(porch.textContent).toMatch(/^La tienda se lo deja afuera para que lo recoja/);
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row({ problem_at: "2026-10-11T00:00:00Z" });
    expect((await show(order(), "buyer", "shop-handover-problem")).textContent).toMatch(/^Usted reportó un problema/);
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-511: the shop's step: left out, in person, service, too early, rest owed, problem", async () => {
    await spanish();
    hv.row = row();
    await show(order({ handover_mode: "porch" }), "shop");
    expect(await screen.findByRole("button", { name: "Tomar la foto y marcar como listo" })).toBeTruthy();
    // SHO-270: before the photo, the left-out wait line gives the last photo day and what happens without one.
    expect(screen.getByTestId("shop-handover-wait").textContent).toMatch(/^Déjelo afuera y tome la foto el día de entrega\. Si no hay foto antes de que termine el /);
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row({ ready_at: "2026-10-09T12:00:00Z" });
    await show(order(), "shop");
    fireEvent.click(await screen.findByTestId("shop-handed-over"));
    expect(await screen.findByText("¿Ya lo entregó?")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Entregado" }).length).toBeGreaterThan(0);
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row();
    await show(order({}, { kind: "service" }), "shop");
    fireEvent.click(await screen.findByRole("button", { name: "Marcar como terminado" }));
    expect(await screen.findByText("¿Marcar como terminado?")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row();
    await show(order({ ready_date: "2026-11-25", preorder_item_id: "pre1" }), "shop");
    expect((await screen.findByTestId("shop-preorder-ready-from")).textContent).toMatch(/^Esta es una preventa\. Puede marcarla como lista desde el 11 nov/);
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    hv.row = row();
    await show(order({ payment_plan: "deposit_50", balance_cents: 2000, balance_captured_at: null, balance_failed_at: "2026-10-09T00:00:00Z" }), "shop");
    expect((await screen.findByTestId("shop-handover-rest-owed")).textContent).toMatch(/^Esperando a que el comprador pague el resto/);
    cleanup();

    hv.row = row({ problem_at: "2026-10-11T00:00:00Z" });
    expect((await show(order(), "shop", "shop-handover-problem")).textContent).toMatch(/^El comprador reportó un problema/);
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-511: English is word for word the same, and every handover key has its Spanish", async () => {
    hv.row = row({ ready_at: "2026-10-09T12:00:00Z", shop_confirmed_at: "2026-10-10T12:00:00Z" });
    const box = await show(order(), "buyer");
    await vi.waitFor(() => expect(box.textContent).toMatch(/^You pick it up from the shop\. The shop marked it ready\. The shop says you have it\. If you don't, or something is wrong with it, tell us by Mon, Oct 12 at 7:00 AM\. After that the shop is paid\./));
    expect(screen.getByRole("button", { name: "I got it" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "I didn't get it" })).toBeTruthy();
    cleanup();
    hv.row = row();
    await show(order({ handover_mode: "porch" }), "shop");
    expect(await screen.findByRole("button", { name: "Take photo and mark ready" })).toBeTruthy();
    // SHO-270: a date, never "48 hours after the photo" with no day.
    expect(screen.getByTestId("shop-handover-wait").textContent).toBe("Leave it out and take the photo on the ready day. With no photo by the end of Tue, Oct 13, the buyer is refunded in full and it counts as a Shops strike.");
    const EN_O: Record<string, string> = enShopOrders;
    const ES_O: Record<string, string> = esShopOrders;
    const keys = Object.keys(EN_O).filter((k) => k.startsWith("sho.ho."));
    expect(keys.length).toBeGreaterThan(55);
    for (const k of keys) {
      expect(ES_O[k], k).toBeTruthy();
      expect(ES_O[k], k).not.toBe(EN_O[k]);
      expect(ES_O[k].match(/\{\w+\}/g) ?? [], k).toEqual(EN_O[k].match(/\{\w+\}/g) ?? []);
    }
  });
});

describe("SHO-511: the shop chat in Spanish (buy path)", () => {
  // "chat" is a Spanish word too, so it is not on the list; letter-aware edges as above.
  const ENGLISH = /(?<!\p{L})(the|your|you|message|messages|shop|shopper|buyer|loading|send|sending|close|closed|report|read|only|keep|phone|emails?|payment|yet|ask|item|order|when|options)(?!\p{L})/iu;
  const readAll = (root: ParentNode) => [
    ...[...root.querySelectorAll("*")].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "")),
    ...[...root.querySelectorAll("[aria-label],[placeholder]")].flatMap((el) => ["aria-label", "placeholder"].map((a) => el.getAttribute(a) ?? "")),
  ].filter((x) => ENGLISH.test(x));
  const mountAt = (ui: ReactNode, entry: string) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[entry]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
  const msg = (id: string, mine: boolean, body: string) => ({ id, mine, body, created_at: "2026-10-19T14:00:00Z" });
  afterEach(() => { talkView.current = null; talkView.rows = []; });

  it("SHO-511: the buyer's open chat, the shop's closed chat, the owner's card and the order card buttons", async () => {
    await spanish();
    talkView.current = { talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Panadería Mae", open: true, messages: [msg("m1", false, "Hola"), msg("m2", true, "Gracias")] };
    mountAt(<ShopTalkFromLink />, `/shops/s1?talk=${TALK}`);
    expect(await screen.findByText("Escribirle a Panadería Mae")).toBeTruthy();
    expect(screen.getByText(/^Solo usted y la tienda pueden leer esto/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reportar este mensaje de Panadería Mae" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Cerrar" }).length).toBeGreaterThan(0);
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    talkView.current = { talk_id: TALK, shop_id: "s1", side: "shop", other_label: "Ana", open: false, shop_off: true, messages: [] };
    mountAt(<ShopTalkFromLink />, `/shops/s1?talk=${TALK}`);
    expect(await screen.findByText(/^Su tienda no se está mostrando en Helpr ahora/)).toBeTruthy();
    expect(screen.getByText(/^Solo usted y este cliente pueden leer esto/)).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    talkView.current = { talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Panadería Mae", open: true, messages: [] };
    mountAt(<ShopTalkFromLink />, `/shops/s1?talk=${TALK}`);
    expect(await screen.findByText(/^Todavía no hay mensajes\. Pregunte por un artículo/)).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    mountAt(<><ShopTalksCard /><ShopOrderMessageButton orderId="o1" side="buyer" /><ShopOrderMessageButton orderId="o1" side="shop" /></>, "/shops/mine");
    expect(await screen.findByText("Cuando un cliente le escriba a su tienda, el chat sale aquí.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Mensajes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Escribirle a la tienda" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Escribirle al comprador" })).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-511: the chat's English is word for word the same, and every new chat key has its Spanish", async () => {
    talkView.current = { talk_id: TALK, shop_id: "s1", side: "buyer", other_label: "Mae", open: true, messages: [msg("m1", false, "Hi")] };
    mountAt(<ShopTalkFromLink />, `/shops/s1?talk=${TALK}`);
    expect(await screen.findByText("Message Mae")).toBeTruthy();
    expect(screen.getByText("Only you and the shop can read this. Keep phone numbers, emails and payment out of the chat.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Report this message from Mae" })).toBeTruthy();
    expect(closedChatText({ side: "buyer", shop_off: true })).toBe("This shop isn't on Helpr right now, so the chat is closed. You can still read it.");
    const EN_M: Record<string, string> = enMessages;
    const ES_M: Record<string, string> = esMessages;
    const keys = ["closedRead", "closedShopOff", "closedMineOff", "messageBtn", "messageShop", "messageBuyer", "cardTitle", "loadFailed", "loading",
      "ownerEmpty", "titleTo", "newFrom", "chatFailed", "privacyBuyer", "privacyShop", "listLabel", "emptyBuyerSide", "you", "reportFrom", "report",
      "boxLabel", "close", "sending", "send"].map((k) => `msg.shop.${k}`);
    for (const k of keys) {
      expect(EN_M[k], k).toBeTruthy();
      expect(ES_M[k], k).toBeTruthy();
      expect(ES_M[k], k).not.toBe(EN_M[k]);
      expect(ES_M[k].match(/\{\w+\}/g) ?? [], k).toEqual(EN_M[k].match(/\{\w+\}/g) ?? []);
    }
  });
});
