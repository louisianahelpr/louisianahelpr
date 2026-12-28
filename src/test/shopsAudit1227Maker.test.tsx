/**
 * Shops audit 2026-12-27, the maker's side, one test per finding (SMA-03 is in shopVariantsScreens.test.tsx, SMA-14 in
 * shopProblemWindows.test.tsx, the server half in src/test/pglite/shopsAudit1227.pglite.mjs).
 *
 * @mutate src/components/shops/ShopItemPhotosSection.tsx |                 onClick={() => setAsking(p.id)} |                 onClick={() => onRemove(p.id)}
 * @mutate src/components/shops/ShopCloseCard.tsx |         ) : block ? ( |         ) : false ? (
 * @mutate src/components/shops/ShopCloseCard.tsx |         {close.isError ? | {false ?
 * @mutate src/components/shops/ShopCloseCard.tsx | onClick={() => { setConfirmClose(false); setAskPause(true); }} | onClick={() => setConfirmClose(false)}
 * @mutate src/components/shops/ShopPauseRow.tsx |         description={open > 0 |         description={false
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |           {side === "shop" && !shopPaused && r.status === "requested" && ( |           {side === "shop" && r.status === "requested" && (
 * @mutate src/components/shops/ShopCustomQuoteForm.tsx |       {missing.length > 0 && !send.isPending ? ( |       {false ? (
 * @mutate src/components/shops/ShopDashboardProducts.tsx |             {!hidden && <SectionActionPill | {<SectionActionPill
 * @mutate src/components/shops/ShopDashboardView.tsx |         {hiddenShop ? <HiddenShopNotice hiddenReason={shopPage.data?.hidden_reason ?? null} /> : null}\n |
 * @mutate src/components/shops/ShopCategoryQuickPick.tsx |   boutique: "sed.catNote.boutique",\n |
 * @mutate src/lib/shops/orders.ts | { length: Math.ceil(orderIds.length / 100) } | { length: 1 }
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: db.rpc, storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://img.test/${p}` } }) }) } },
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const prompt = vi.hoisted(() => ({ value: { kind: "setup" } as { kind: string; checking?: true } }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: prompt.value }) }));
vi.mock("@/hooks/usePayoutSetupPaused", async (orig) => ({ ...(await orig<object>()), usePayoutSetupPaused: () => false }));
vi.mock("@/components/shops/ShopTalk", () => ({ ShopOrderMessageButton: () => null }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportRequest: () => null }));
const api = vi.hoisted(() => ({ closeMyShop: vi.fn(), setShopPaused: vi.fn(), shop: { id: "s1", paused: false, hidden: false } as Record<string, unknown> }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), closeMyShop: api.closeMyShop, setShopPaused: api.setShopPaused, fetchShop: async () => api.shop }));
const block = vi.hoisted(() => ({ value: null as "problem" | "payout" | null }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<object>()), fetchShopCloseBlock: async () => block.value }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<object>()), fetchShopOpenOrderCount: async () => 0 }));
const reqs = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<object>()), fetchMyCustomRequests: async () => reqs.rows }));

import ShopCloseCard from "@/components/shops/ShopCloseCard";
import ShopCustomQuoteForm from "@/components/shops/ShopCustomQuoteForm";
import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";
import ShopDashboardProducts from "@/components/shops/ShopDashboardProducts";
import ShopItemPhotosSection from "@/components/shops/ShopItemPhotosSection";
import { ShopCategoryQuickPick } from "@/components/shops/ShopCategoryQuickPick";
import { HiddenShopNotice } from "@/components/shops/ShopEditNotices";
import { fetchShopOrderBuyerNames } from "@/lib/shops/orders";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";

const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1", shop_id: "s1", shop_name: "Mine", role: "shop", description: "A blue cake", wanted_date: null, payment_plan: "full_hold", status: "requested",
  quote_cents: null, quote_note: null, quoted_at: null, expires_at: null, created_at: "2026-12-26T10:00:00Z", ...over,
});

beforeEach(() => {
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ data: null, error: null });
  api.closeMyShop.mockReset();
  api.shop = { id: "s1", paused: false, hidden: false };
  block.value = null;
  prompt.value = { kind: "setup" };
  reqs.rows = [];
  toast.error.mockClear();
});
afterEach(() => cleanup());

describe("SMA-04: an item's photos", () => {
  it("the actions sit under the picture, never on it, and Remove asks first", async () => {
    const onRemove = vi.fn();
    const photos = ["a", "b", "c", "d"].map((id, i) => ({ id, storage_path: `u/${id}.jpg`, position: i }));
    render(<ShopItemPhotosSection photos={photos} draft busy={false} suggesting={false} onSuggest={() => {}} onAdd={() => {}} onRemove={onRemove} onReorder={() => {}} />);
    const tile = screen.getAllByTestId("item-photo-tile")[1];
    expect(within(tile).getAllByRole("button").filter((b) => b.className.includes("absolute"))).toEqual([]);
    expect(tile.parentElement?.className).toContain("grid-cols-2");
    fireEvent.click(within(tile).getByRole("button", { name: "Remove photo 2" }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalledWith("b");
  });
});

describe("closing a shop", () => {
  it("SMA-10: the question says the items and photos are deleted, and Pause is one tap away", async () => {
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    const close = await screen.findByRole("button", { name: "Close my shop" });
    await waitFor(() => expect((close as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(close);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toMatch(/your items and their photos are deleted.*pause instead/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Pause instead" }));
    await waitFor(() => expect(screen.getByRole("alertdialog").textContent).toContain("Pause your shop?"));
    expect(api.closeMyShop).not.toHaveBeenCalled();
  });

  it("SMA-11: a payout still owed is said before Close, with the way to add a bank; a problem report too", async () => {
    block.value = "payout";
    const a = wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    expect((await screen.findByText(/We still owe you money from a sale/)).closest("[data-close-block]")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add your bank" }).getAttribute("href")).toBe("/profile?tab=payment");
    expect(screen.queryByRole("button", { name: "Close my shop" })).toBeNull();
    a.unmount();
    prompt.value = { kind: "none" };
    const b = wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    expect(await screen.findByText(/A payout to you is still on its way/)).toBeTruthy();
    b.unmount();
    block.value = "problem";
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    expect(await screen.findByText(/A buyer's problem report is still open/)).toBeTruthy();
  });

  it("SMA-11: a refusal shows inside the pop-up, not over it", async () => {
    api.closeMyShop.mockRejectedValue(new Error("shop_has_unsettled_orders"));
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    const close = await screen.findByRole("button", { name: "Close my shop" });
    await waitFor(() => expect((close as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(close);
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close my shop" }));
    expect((await within(dialog).findByTestId("shop-close-refused")).textContent).toMatch(/problem report or a payout is still open/);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("SMA-13: a break and open requests", () => {
  it("the pause question says how many requests keep running out", async () => {
    reqs.rows = [request(), request({ id: "r2", status: "quoted" }), request({ id: "r3", status: "declined" })];
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pause my shop" }));
    await waitFor(() => expect(screen.getByRole("alertdialog").textContent).toContain("You have 2 custom requests open. They keep running out while you're paused"));
  });

  it("a paused shop is not offered the price form it would be refused for", async () => {
    reqs.rows = [request()];
    api.shop = { id: "s1", paused: true, hidden: false };
    const paused = wrap(<ShopCustomRequestsList side="shop" />);
    expect((await screen.findByTestId("shop-custom-request-paused")).textContent).toBe("Your shop is paused. Open it again to send or change a price.");
    expect(screen.queryByRole("button", { name: "Send a price" })).toBeNull();
    paused.unmount();
    api.shop = { id: "s1", paused: false, hidden: false };
    wrap(<ShopCustomRequestsList side="shop" />);
    expect(await screen.findByRole("button", { name: "Send a price" })).toBeTruthy();
    expect(screen.queryByTestId("shop-custom-request-paused")).toBeNull();
  });
});

describe("SMA-21: Send price says what it waits for", () => {
  it("a price, a day and the boxes, each gone once it is done", async () => {
    db.rpc.mockImplementation(async (name: string) => (name === "shops_order_terms"
      ? { data: { cancel_policy: "until_accept", paused: false, open_weekdays: [1, 2, 3, 4, 5, 6], daily_order_cap: null, today: "2026-12-06", last_day: "2027-03-06", full_days: [] }, error: null }
      : { data: null, error: null }));
    wrap(<ShopCustomQuoteForm requestId="q1" shopId="s1" wantedDate={null} onDone={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("shop-quote-missing").textContent).toContain("Pick the first day it can be ready."));
    expect(screen.getByTestId("shop-quote-missing").textContent).toMatch(/^To send:Enter a price\./);
    expect(screen.getByTestId("shop-quote-missing").textContent).toMatch(/Tick the \d confirmations above\./);
    fireEvent.change(screen.getByLabelText("Price (dollars)"), { target: { value: "6000" } });
    expect(screen.getByTestId("shop-quote-missing").textContent).toContain("Set a price from $1 to $5,000.");
    fireEvent.change(screen.getByLabelText("Price (dollars)"), { target: { value: "40" } });
    expect(screen.getByTestId("shop-quote-missing").textContent).not.toMatch(/price/);
  });
});

describe("SMA-12 and SMA-20: the Shop tab", () => {
  it("a hidden shop's items don't read Listed and nothing more is added; the name has its own line on a phone", async () => {
    db.rpc.mockImplementation(async (name: string) => (name === "shops_shop_items"
      ? { data: [{ id: "i1", kind: "made", subtype: "candles", status: "live", title: "King cake, cinnamon", description: "", price_cents: 2500, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [] }], error: null }
      : { data: [], error: null }));
    const shown = wrap(<ShopDashboardProducts shopId="s1" />);
    const row = (await screen.findByText("King cake, cinnamon")).closest("a") as HTMLElement;
    expect(row.textContent).toContain("Listed");
    expect(row.className).toContain("flex-col");
    expect(screen.getByTestId("shop-dashboard-add-item")).toBeTruthy();
    shown.unmount();
    wrap(<ShopDashboardProducts shopId="s1" hidden />);
    const hiddenRow = (await screen.findByText("King cake, cinnamon")).closest("a") as HTMLElement;
    expect(hiddenRow.textContent).toContain("Not showing");
    expect(screen.queryByTestId("shop-dashboard-add-item")).toBeNull();
  });

  it("the notice names why and Support, and the Shop tab draws it and drops Share", () => {
    wrap(<HiddenShopNotice hiddenReason="Photos of another shop" />);
    expect(screen.getByTestId("shop-hidden-notice").textContent).toContain("Why: Photos of another shop");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/support");
    const dash = readFileSync("src/components/shops/ShopDashboardView.tsx", "utf8");
    expect(dash.length).toBeGreaterThan(5000);
    expect(dash).toContain("{hiddenShop ? <HiddenShopNotice hiddenReason={shopPage.data?.hidden_reason ?? null} /> : null}");
    expect(dash).toContain("{!paused && !hiddenShop && header?.(myId.data)}");
  });
});

describe("words that promised too much", () => {
  it("SMA-08: picking Boutique says bought items can't be listed", () => {
    render(<ShopCategoryQuickPick id="c" value="boutique" onChange={() => {}} groups={[{ slug: "made", label: "Made locally", items: [{ slug: "boutique", label: "Boutique" }] }]} />);
    expect(screen.getByText(/Items you bought to resell can't be listed yet/)).toBeTruthy();
  });

  it("SMA-16 and SMA-24: a special is a sign only, and the answer time can be shorter for today, in both languages", () => {
    expect(enShopEdit["sed.sp.help"]).toContain("This is a sign only: it doesn't change your prices");
    expect(enShopEdit["sed.sp.placeholder"]).not.toMatch(/%|off/i);
    expect(esShopEdit["sed.sp.placeholder"]).not.toMatch(/%|descuento/i);
    expect(enShopEdit["sed.introHold"]).toContain("up to 24 hours to accept (less if it's for today)");
    expect(esShopEdit["sed.introHold"]).toContain("menos si es para hoy");
  });
});

describe("SMA-25: a busy shop's buyer names", () => {
  it("asks for every order's name, 100 at a time", async () => {
    db.rpc.mockImplementation(async (_n: string, args: { p_order_ids: string[] }) => ({ data: args.p_order_ids.map((order_id) => ({ order_id, first_name: `N${order_id}` })), error: null }));
    const names = await fetchShopOrderBuyerNames(Array.from({ length: 230 }, (_, i) => String(i)));
    expect(db.rpc.mock.calls.map(([, a]) => (a as { p_order_ids: string[] }).p_order_ids.length)).toEqual([100, 100, 30]);
    expect(names["229"]).toBe("N229");
  });
});
