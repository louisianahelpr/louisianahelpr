/**
 * Fix queue 12-03, packet Q1-02, SHO-192 review: what the buyer actually sees on the order sheet when the order is
 * refused (rendered, not read from the source): the buyer's words for shop_not_selling and under_18, the server's
 * detail (how many are left, closed for today, how far it delivers) after the message in the member's language, and the
 * note hint in Spanish.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx |       toast.error(detailMessage ? `${said} ${detailMessage}` : said); |       toast.error(said);
 * @mutate src/components/shops/ShopOrderSheet.tsx |       const said = why === "shop_not_selling" ? tr("shb.ord.shopNotSelling") |       const said = false ? tr("shb.ord.shopNotSelling")
 * @mutate src/components/shops/ShopOrderSheet.tsx |   if (e?.message === "out_of_stock" && left) return tr("shb.ord.hintOnlyLeft", { n: left[1], item: left[2] }); |   if (e?.message === "out_of_stock" && left) return hint;
 * @mutate src/components/shops/ShopOrderSheet.tsx | {tr("shb.ord.noteHint", { n: note.length, max: NOTE_MAX })} | {note.length}/{NOTE_MAX}. Leave out phone numbers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange }: { onChange: (v: string) => void }) => (
    <button type="button" onClick={() => onChange("2026-10-21")}>day 2026-10-21</button>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person" }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: 0 }),
}));
vi.mock("@/components/shops/ShopMyStrikes", () => ({ default: () => null }));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: null,
  today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const fig = {
  id: "p1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
} as unknown as ShopItem;

/** Render the sheet, pick one Fig candle and a day, tap send, and wait for the refusal's toast. */
async function sendRefused(refusal: Record<string, unknown>, more = "One more Fig candle", send = "Hold my card and send the order") {
  orders.requestOrder.mockRejectedValueOnce(Object.assign(new Error(String(refusal.message)), refusal));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ShopOrderSheet shopId="s1" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: more }));
  fireEvent.click(screen.getByText("day 2026-10-21"));
  fireEvent.click(screen.getByRole("button", { name: send }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  return toast.error.mock.calls[0] as unknown[];
}

beforeEach(() => {
  vi.clearAllMocks();
  items.fetchShopItems.mockResolvedValue([fig]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("SHO-192: the order sheet's refusal toast, as the buyer sees it", () => {
  it("SHO-192: shop_not_selling reads the buyer's words, not the shop owner's", async () => {
    expect(await sendRefused({ message: "shop_not_selling", code: "55000", hint: "This shop is not taking orders right now." }))
      .toEqual(["This shop isn't taking orders right now."]);
  });

  it("SHO-192: under_18 tells the buyer they must be 18 to order", async () => {
    expect(await sendRefused({ message: "under_18", code: "42501" })).toEqual([SHOPS_ERROR_COPY.under_18_to_order]);
  });

  it("SHO-192: out of stock names how many are left after the message", async () => {
    expect(await sendRefused({ message: "out_of_stock", code: "55000", hint: "Only 2 of \"Fig candle\" left." }))
      .toEqual([`${SHOPS_ERROR_COPY.out_of_stock} Only 2 of "Fig candle" left.`]);
  });

  it("SHO-192: a shop closed for today says so after the message", async () => {
    expect(await sendRefused({ message: "ready_date_too_soon", code: "22023", hint: "The shop has closed for today. Pick another day." }))
      .toEqual([`${SHOPS_ERROR_COPY.ready_date_too_soon} The shop has closed for today. Pick another day.`]);
  });

  it("SHO-192: a delivery too far names the shop's distance", async () => {
    expect(await sendRefused({ message: "delivery_too_far", code: "22023", hint: "This shop delivers within 12 miles. Choose pickup." }))
      .toEqual([`${SHOPS_ERROR_COPY.delivery_too_far} This shop delivers within 12 miles. Choose pickup.`]);
  });

  it("SHO-192: a hint that is not one of the known sentences adds nothing", async () => {
    expect(await sendRefused({ message: "invalid_note", code: "22023", hint: "Keep the note under 500 characters." }))
      .toEqual([shopsCopy("invalid_note")]);
  });

  it("SHO-192: in Spanish the detail and the note hint are in Spanish", async () => {
    setLang("es");
    await act(async () => { await ensureLangLoaded(); });
    const call = await sendRefused({ message: "out_of_stock", code: "55000", hint: "Only 2 of \"Fig candle\" left." }, "Uno más de Fig candle", "Retener mi tarjeta y enviar el pedido");
    expect(call).toHaveLength(1);
    expect(String(call[0])).toMatch(/ Solo quedan 2 de "Fig candle"\.$/);
    expect(screen.getByText(esShopsBrowse["shb.ord.noteHint"].replace("{n}", "0").replace("{max}", "500"))).toBeTruthy();
  });
});

function shopsCopy(code: string): string {
  return SHOPS_ERROR_COPY[code];
}
