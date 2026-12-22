/**
 * Deep audit Shops 12-03 (lane ml-sho-10), a shop page's order surfaces and the owner's dashboard row:
 * - SHO-382: a shop whose only orderable items are preorders never promises "Your card is held, not charged" (a
 *   preorder is paid in full); a mix says preorders are paid in full and ordered on their own. The preorder editor's
 *   goal date reads "Reach the goal by".
 * - SHO-420: at the Shops strike limit the order sheet keeps the strikes notice and offers no steppers or Send; the
 *   custom request card offers no form.
 * - SHO-403: the shop dashboard's Messages row ("Messages · 2 new") goes to Messages -> Shops.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx |           : orderablePreorders === orderable.length ? | : false ?
 * @mutate src/components/shops/ShopOrderSheet.tsx |       {struck ? null : (<> |       {false ? null : (<>
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx |       {struck ? ( |       {false ? (
 * @mutate src/components/shops/ShopTalk.tsx |   if (!counts.data?.shop_total) return null; |   if (counts.data) return null;
 * @mutate src/lib/i18n/enShopEdit.ts |   "sed.po.goalBy": "Reach the goal by", |   "sed.po.goalBy": "By",
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";
import type { ItemPreorder } from "@/lib/shops/preorders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const fx = vi.hoisted(() => ({ items: [] as unknown[], preorders: new Map<string, unknown>(), strikes: [] as unknown[], talks: [] as { unread: boolean; side?: string; [k: string]: unknown }[] }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: async () => fx.items }));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchOrderTerms: async (): Promise<OrderTerms> => ({ cancel_policy: "until_accept", paused: false, open_weekdays: [0, 1, 2, 3, 4, 5, 6],
    daily_order_cap: null, today: "2026-10-19", last_day: "2027-01-17", full_days: [] }),
  fetchCustomOrders: async () => "on",
}));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => fx.preorders }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person" }));
vi.mock("@/lib/shops/delivery", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/delivery")>()), fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: 0, helpr_delivery: false }) }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => fx.strikes }));
vi.mock("@/lib/shops/talk", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/talk")>()), fetchMyShopTalks: async () => fx.talks }));
vi.mock("@/lib/shops/talkUnread", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/talkUnread")>()),
  fetchShopTalkSummary: async () => {
    const count = (rows: { unread: boolean }[]) => [rows.length, rows.filter((r) => r.unread).length];
    const [total, unread] = count(fx.talks);
    const [shop_total, shop_unread] = count(fx.talks.filter((r) => r.side === "shop"));
    return { total, unread, shop_total, shop_unread };
  },
}));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import ShopCustomRequestSheet from "@/components/shops/ShopCustomRequestSheet";
import { ShopTalksDashRow } from "@/components/shops/ShopTalk";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enShopEdit";

const item = (id: string, title: string) => ({
  id, kind: "made", subtype: "candles", status: "live", title, description: "", price_cents: 4000, lead_time_days: 0, stock_count: null,
  home_kitchen: false, photos: [],
}) as unknown as ShopItem;
const pre = (item_id: string): ItemPreorder => ({ item_id, ready_by: "2026-12-20", goal: null, goal_by: null, cap: null, ordered: 0,
  goal_met: false, goal_missed: false, moved: false, open: true });
const strike = (n: number) => ({ id: `s${n}`, reason: "buyer_cancelled_late", expires_at: `2027-0${n}-01T00:00:00Z`, member_note: null });

function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  fx.items = [item("p1", "Fig candle")];
  fx.preorders = new Map();
  fx.strikes = [];
  fx.talks = [];
});
afterEach(cleanup);

describe("SHO-382: preorders are never promised a card hold", () => {
  it("SHO-382 only preorders: 'paid in full when you order', not 'card is held'", async () => {
    fx.preorders = new Map([["p1", pre("p1")]]);
    mount(<ShopOrderSheet shopId="s1" />);
    expect(await screen.findByText("Preorders are paid in full when you order.")).toBeTruthy();
    expect(screen.queryByText(/held, not charged/)).toBeNull();
  });

  it("SHO-382 a mix keeps the hold line and says preorders are paid in full on their own", async () => {
    fx.items = [item("p1", "Fig candle"), item("p2", "King cake")];
    fx.preorders = new Map([["p2", pre("p2")]]);
    mount(<ShopOrderSheet shopId="s1" />);
    const line = await screen.findByText(/Preorders are paid in full now and ordered on their own\./);
    expect(line.textContent).toMatch(/held, not charged/);
  });

  it("SHO-382 the goal date's label says what it is", () => {
    expect((en as Record<string, string>)["sed.po.goalBy"]).toBe("Reach the goal by");
  });
});

describe("SHO-420: at the strike limit nothing is offered to fill in", () => {
  it("SHO-420 the order sheet keeps the strikes notice and has no steppers or Send", async () => {
    fx.strikes = [strike(1), strike(2), strike(3)];
    mount(<ShopOrderSheet shopId="s1" />);
    expect(await screen.findByTestId("shop-my-strikes")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "One more Fig candle" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("SHO-420 under the limit the sheet is the usual one", async () => {
    fx.strikes = [strike(1)];
    mount(<ShopOrderSheet shopId="s1" />);
    expect(await screen.findByRole("button", { name: "One more Fig candle" })).toBeTruthy();
  });

  it("SHO-420 the custom request card shows the strikes notice, not the form", async () => {
    fx.strikes = [strike(1), strike(2), strike(3)];
    mount(<ShopCustomRequestSheet shopId="s1" />);
    expect(await screen.findByTestId("shop-my-strikes")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("SHO-403: the shop dashboard's Messages row", () => {
  it("SHO-403 counts the shop's unread chats and links to Messages -> Shops; nothing with no chats", async () => {
    fx.talks = [
      { talk_id: "a", side: "shop", other_label: "Ann", last_at: "2026-12-10T10:00:00Z", last_mine: false, unread: true },
      { talk_id: "b", side: "shop", other_label: "Bo", last_at: "2026-12-09T10:00:00Z", last_mine: false, unread: true },
      { talk_id: "c", side: "buyer", other_label: "Other shop", last_at: "2026-12-09T10:00:00Z", last_mine: false, unread: true },
    ];
    mount(<ShopTalksDashRow />);
    const row = await screen.findByRole("link", { name: "Messages · 2 new" });
    expect(row.getAttribute("href")).toBe("/messages?section=shops");
    cleanup();
    fx.talks = [];
    mount(<ShopTalksDashRow />);
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-shop-talks-dash]")).toBeNull();
  });
});
