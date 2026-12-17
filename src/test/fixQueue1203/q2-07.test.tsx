/**
 * Fix queue 12-03, packet Q2-07 (Shops). SHO-156 is in q2-07-page.test.tsx.
 *
 * Behaviour (real Postgres, migrations 3x; each RED with NEW_MIGRATION=skip):
 *   src/test/pglite/fixQueueQ207FullDays.pglite.mjs, fixQueueQ207Preorders.pglite.mjs, fixQueueQ207ReadyFrom.pglite.mjs.
 *
 * @mutate supabase/migrations/20261206212944_shops_full_days_skip_preorders_downloads.sql |            AND o.preorder_item_id IS NULL AND NOT o.is_digital\n |            AND o.preorder_item_id IS NULL\n
 * @mutate src/components/shops/ShopItemsSection.tsx | : preorders.data?.has(open.id) && !options.data?.has(open.id) ? ( | : false ? (
 * @mutate src/lib/shops/preorders.ts |   return p.goal_missed \|\| p.ready_by < today; |   return p.goal_missed;
 * @mutate src/components/shops/ShopItemPreorderEditor.tsx | {ended ? t("shb.pre.sellNormal") : wordInLang("sed.po.turnOff", "Turn off")} | {wordInLang("sed.po.turnOff", "Turn off")}
 * @mutate src/components/shops/ShopCustomQuoteForm.tsx |  const canSend = priceOk && readyFromOk && allTicked && |  const canSend = priceOk && allTicked &&
 * @mutate src/components/shops/ShopCustomOrderForm.tsx | (readyFrom && iso < readyFrom ? "too_soon" : readyDateProblem(iso, terms, lead)) | (readyDateProblem(iso, terms, lead))
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |       {r.ready_from && <p |       {false && <p
 * @mutate supabase/migrations/20261216120900_shops_request_one_unpaid_order_per_pair.sql |   IF p_ready_date < r.ready_from THEN |   IF false THEN
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { ItemPreorder } from "@/lib/shops/preorders";
import type { CustomRequest } from "@/lib/shops/customRequests";

const db = vi.hoisted(() => ({ rpc: vi.fn(), answers: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: db.rpc, functions: { invoke: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) => (
    <input aria-label={`date ${id ?? ""}`} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/components/shops/ShopItemEditor", () => ({ default: ({ beforePublish }: { beforePublish: ReactNode }) => <div>{beforePublish}</div> }));
vi.mock("@/components/shops/ShopItemOptionsEditor", () => ({ default: () => <p>Options editor</p> }));
vi.mock("@/components/shops/ShopDailyCap", () => ({ default: () => null }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const variants = vi.hoisted(() => ({ fetchItemOptions: vi.fn() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), ...variants }));
const pre = vi.hoisted(() => ({ fetchItemPreorders: vi.fn() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), ...pre }));

import ShopItemsSection from "@/components/shops/ShopItemsSection";
import ShopItemPreorderEditor from "@/components/shops/ShopItemPreorderEditor";
import ShopCustomQuoteForm from "@/components/shops/ShopCustomQuoteForm";
import ShopCustomOrderForm from "@/components/shops/ShopCustomOrderForm";
import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const flat = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");
const show = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);

const ITEM: ShopItem = {
  id: "it1", kind: "made", subtype: "candles", status: "draft", title: "Fig candle", description: "Soy wax.",
  price_cents: 1800, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [],
};
const PRE: ItemPreorder = {
  item_id: "it1", ready_by: "2026-12-15", goal: null, goal_by: null, cap: null, ordered: 0,
  goal_met: false, goal_missed: false, moved: false, open: true,
};
const REQ: CustomRequest = {
  id: "req-1", shop_id: "sh1", shop_name: "Bayou Cakes", role: "buyer", description: "A blue cake", wanted_date: null,
  payment_plan: "full_hold", status: "quoted", quote_cents: 4000, quote_note: null, quoted_at: "2026-12-06T10:00:00Z",
  expires_at: "2026-12-13T10:00:00Z", created_at: "2026-12-05T10:00:00Z",
};
// Sunday 2026-12-06. The shop fills orders Monday to Saturday.
const TERMS = { cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", paused: false, open_weekdays: [1, 2, 3, 4, 5, 6],
  daily_order_cap: null, today: "2026-12-06", last_day: "2027-03-06", full_days: ["2026-12-18"] };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T18:00:00Z") });
  db.answers = { shops_order_terms: TERMS };
  db.rpc.mockReset();
  db.rpc.mockImplementation(async (name: string) => ({ data: db.answers[name] ?? null, error: null }));
  items.fetchShopItems.mockResolvedValue([ITEM]);
  variants.fetchItemOptions.mockResolvedValue(new Map());
  pre.fetchItemPreorders.mockResolvedValue(new Map());
});
afterEach(() => {
  vi.useRealTimers();
});

describe("SHO-194 full days", () => {
  it("SHO-194 a day is full by the orders the server's cap counts: no preorders, no downloads", () => {
    const sql = flat("shops_order_terms");
    expect(sql).toContain("AND o.preorder_item_id IS NULL AND NOT o.is_digital");
    // The same two exclusions as the cap itself.
    expect(flat("shop_day_count")).toMatch(/preorder_item_id IS NULL/);
  });
});

describe("SHO-357 options and a preorder on one item", () => {
  const openItem = async () => {
    const view = show(<ShopItemsSection shopId="sh1" ownerId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    return view;
  };
  it("SHO-357 a preorder item's options box says to turn the preorder off first", async () => {
    pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", PRE]]));
    await openItem();
    expect((await screen.findByTestId("shop-item-options-preorder")).textContent).toBe("Turn off the preorder to add options.");
    expect(screen.queryByText("Options editor")).toBeNull();
  });
  it("SHO-357 an ordinary item, or one that already has both, keeps the options editor", async () => {
    const first = await openItem();
    expect(await screen.findByText("Options editor")).toBeTruthy();
    first.unmount();
    pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", PRE]]));
    variants.fetchItemOptions.mockResolvedValue(new Map([["it1", { lists: [], variants: [] }]]));
    await openItem();
    expect(await screen.findByText("Options editor")).toBeTruthy();
  });
  it("SHO-357 the server refuses both ways round", () => {
    expect(flat("shops_set_item_variants")).toContain("RAISE EXCEPTION 'options_on_preorder'");
    expect(flat("shop_items_preorder_no_options")).toContain("RAISE EXCEPTION 'options_on_preorder'");
  });
});

describe("SHO-356 a preorder that has ended", () => {
  const editor = (p: ItemPreorder) => {
    pre.fetchItemPreorders.mockResolvedValue(new Map([["it1", p]]));
    show(<ShopItemPreorderEditor shopId="sh1" item={ITEM} hasOptions={false} />);
  };
  it("SHO-356 past its ready-by day it says so, with Start a new preorder and Sell it normally", async () => {
    editor({ ...PRE, ready_by: "2026-12-05" });
    expect((await screen.findByTestId("shop-item-preorder-ended")).textContent).toBe("This preorder has ended");
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sell it normally" }));
    await waitFor(() => expect(db.rpc).toHaveBeenCalledWith("shops_set_item_preorder", expect.objectContaining({ p_item_id: "it1", p_ready_by: null })));
  });
  it("SHO-356 a missed goal has ended too, and a new preorder starts blank", async () => {
    editor({ ...PRE, goal: 20, goal_by: "2026-12-01", goal_missed: true });
    fireEvent.click(await screen.findByRole("button", { name: "Start a new preorder" }));
    expect((screen.getAllByLabelText(/^date /)[0] as HTMLInputElement).value).toBe("");
  });
  it("SHO-356 one due today is still running", async () => {
    editor({ ...PRE, ready_by: "2026-12-06" });
    expect(await screen.findByRole("button", { name: "Change" })).toBeTruthy();
    expect(screen.queryByTestId("shop-item-preorder-ended")).toBeNull();
  });
  it("SHO-356 the hourly sweep puts it back on sale, and its notice reads in Spanish", () => {
    expect(flat("shop_preorder_sweep")).toContain("'Preorder ended'");
    expect(noticeInSpanish('Your preorder for "King cake" ended. It\'s a normal item again. Start a new preorder any time.'))
      .toBe('Su preventa de "King cake" terminó. Vuelve a ser un artículo normal. Puede empezar otra preventa cuando quiera.');
  });
});

describe("SHO-323 a custom price carries the first day it can be ready", () => {
  const price = async (wantedDate: string | null) => {
    show(<ShopCustomQuoteForm requestId="req-1" shopId="sh1" wantedDate={wantedDate} onDone={() => {}} />);
    const day = await screen.findByLabelText("date quote-req-1-ready") as HTMLInputElement;
    fireEvent.change(screen.getByLabelText("Price (dollars)"), { target: { value: "40" } });
    within(screen.getByTestId("shop-custom-quote-form")).getAllByRole("checkbox").forEach((c) => {
      if (c.getAttribute("aria-checked") !== "true") fireEvent.click(c);
    });
    return { day, send: screen.getByRole("button", { name: "Send price" }) as HTMLButtonElement };
  };
  it("SHO-323 the shop's price needs a ready-from day, and sends it", async () => {
    const { day, send } = await price(null);
    expect(send.disabled).toBe(true);
    fireEvent.change(day, { target: { value: "2026-12-20" } }); // a Sunday: closed
    expect(send.disabled).toBe(true);
    fireEvent.change(day, { target: { value: "2026-12-21" } });
    fireEvent.click(send);
    await waitFor(() => expect(db.rpc).toHaveBeenCalledWith("shops_quote_custom_request", expect.objectContaining({ p_ready_from: "2026-12-21" })));
  });
  it("SHO-323 it starts on the buyer's need-by day, a full one included", async () => {
    const { day, send } = await price("2026-12-18");
    expect(day.value).toBe("2026-12-18");
    expect(send.disabled).toBe(false);
  });
  it("SHO-323 the buyer starts on the first open day from then, and can't pick an earlier one", async () => {
    show(<ShopCustomOrderForm request={{ ...REQ, wanted_date: "2026-12-10", ready_from: "2026-12-18" }} onDone={() => {}} />);
    const day = await screen.findByLabelText(/^date /) as HTMLInputElement;
    expect(day.value).toBe("2026-12-19"); // the 18th is full
    expect(screen.getByText("The shop can have it ready from Fri, Dec 18. Greyed-out days are closed or full.")).toBeTruthy();
    const pay = screen.getByRole("button", { name: "Go to payment" }) as HTMLButtonElement;
    expect(pay.disabled).toBe(false);
    fireEvent.change(day, { target: { value: "2026-12-07" } });
    expect(screen.getByText("Pick Fri, Dec 18 or later.")).toBeTruthy();
    expect(pay.disabled).toBe(true);
  });
  it("SHO-323 the buyer's need-by day is used when the shop can make it", async () => {
    show(<ShopCustomOrderForm request={{ ...REQ, wanted_date: "2026-12-22", ready_from: "2026-12-19" }} onDone={() => {}} />);
    expect((await screen.findByLabelText(/^date /) as HTMLInputElement).value).toBe("2026-12-22");
  });
  it("SHO-323 both sides' request cards show the day", async () => {
    db.answers.shops_my_custom_requests = [{ ...REQ, ready_from: "2026-12-18" }, { ...REQ, id: "req-2", role: "shop", ready_from: "2026-12-18" }];
    const first = show(<ShopCustomRequestsList side="buyer" />);
    expect((await screen.findByTestId("shop-custom-request")).textContent).toContain("Ready from Fri, Dec 18");
    first.unmount();
    show(<ShopCustomRequestsList side="shop" />);
    expect((await screen.findByTestId("shop-custom-request")).textContent).toContain("Ready from Fri, Dec 18");
  });
  it("SHO-323 the server keeps the day, and tells a declined buyer the price is still open", () => {
    expect(flat("shops_quote_custom_request")).toContain("RAISE EXCEPTION 'invalid_ready_from'");
    expect(flat("shops_order_custom_quote")).toContain("IF p_ready_date < r.ready_from THEN RAISE EXCEPTION 'ready_date_too_soon'");
    expect(flat("shops_my_custom_requests")).toContain("'ready_from', r.ready_from");
    expect(flat("shop_orders_custom_request_reopen")).toContain("ELSIF NEW.status IN ('declined', 'expired') AND v_taking THEN");
    expect(noticeInSpanish("Bayou Cakes sent a price of $40.00 for your custom order, ready from December 18. It stands for 7 days."))
      .toBe("Bayou Cakes le mandó un precio de $40.00 por su pedido personalizado, listo desde el 18 de diciembre. Vale por 7 días.");
    expect(noticeInSpanish("Bayou Cakes's price is still open. Pick another day in Shops > Orders."))
      .toBe("El precio de Bayou Cakes sigue vigente. Elija otro día en Tiendas > Pedidos.");
  });
});
