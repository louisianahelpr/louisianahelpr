/**
 * Audit 12-25, Shops orders and chats.
 *   SELL-05  a buyer's order names its shop and shows its hours after the shop is hidden, closed or its owner is out.
 *   SELL-06  a reported no-show leads the card: the status pill says so with the answer-by time, the button is on top.
 *   SHO-401  whether a shop keeps its chat after the shopper deletes their account is the owner's question. Until it is
 *            answered, the chat goes with the account, as the Privacy page says ("everything else is removed").
 * SQL behaviour: src/test/pglite/sell05OrderShopNames.pglite.mjs.
 *
 * @mutate src/lib/shops/orders.ts |   if (nameless.length === 0) return orders; |   if (nameless.length >= 0) return orders;
 * @mutate src/lib/shops/pickupAddress.ts |   if (rows?.length \|\| !orderId) return rows ?? []; |   return rows ?? [];
 * @mutate supabase/migrations/20261226090232_sell05_buyer_reads_their_orders_shop.sql |      WHERE o.buyer_id = v_uid\n |      WHERE true\n
 * @mutate src/components/shops/ShopOrderCard.tsx | noShowStatusWords(missedAt, side) ?? orderStatusLabel | orderStatusLabel
 * @mutate src/components/shops/ShopOrderCard.tsx |       {missedAt && children}\n |
 * @mutate src/lib/shops/noShowStatus.ts | && !h.problem_at && !h.shop_confirmed_at ? | ?
 * @mutate supabase/migrations/20261105185006_shops_talk.sql |   buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, |   buyer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 * @mutate src/pages/info/legal/PrivacySection.tsx | are retained; everything else is removed. | are retained.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";
import type { ShopOrder } from "@/lib/shops/orders";
import { ensureLangLoaded, setLang, __resetLangForTests } from "@/lib/i18n/language";

const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  rpc: {} as Record<string, { data: unknown; error: unknown }>,
  calls: [] as [string, unknown][],
}));
vi.mock("@/integrations/supabase/client", () => {
  const read = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "or", "in", "order", "limit"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: db.tables[table] ?? [], error: null }).then(ok);
    return q;
  };
  return { supabase: {
    from: read,
    functions: { invoke: vi.fn() },
    rpc: async (name: string, args: unknown) => { db.calls.push([name, args]); return db.rpc[name] ?? { data: null, error: null }; },
  } };
});
const handover = vi.hoisted(() => ({ fetchHandovers: vi.fn(async () => new Map<string, unknown>()) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<object>()), ...handover }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));

import { fetchMyOrders } from "@/lib/shops/orders";
import { fetchShopHoursOn } from "@/lib/shops/pickupAddress";
import { ShopOrderCard } from "@/components/shops/ShopOrderCard";

const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const order = (o: Partial<ShopOrder> = {}) => ({
  id: "o1", buyer_id: "b1", seller_id: "s1", shop_id: "sh1", status: "accepted", close_reason: null, ready_date: "2026-12-24",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000,
  premium_cents: 170, tax_cents: 0, total_cents: 2170, created_at: ago(90), held_at: null, accept_by: null, accepted_at: ago(80),
  captured_at: ago(80), closed_at: null, handover_mode: "in_person", handed_over_at: null, fulfillment: "pickup",
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Lemon pie", kind: "home_food", unit_cents: 2000, quantity: 1, line_cents: 2000, at_buyer: false }],
  preorder_item_id: null, preorder_moved_at: null, ...o,
}) as unknown as ShopOrder;

beforeEach(() => { db.tables = {}; db.rpc = {}; db.calls = []; });
afterEach(() => { cleanup(); __resetLangForTests(); });

const HOURS = [{ weekday: 4, opens: "09:00:00", closes: "17:00:00" }, { weekday: 5, opens: "10:00:00", closes: "14:00:00" }];
const shopAnswer = { data: [{ order_id: "o1", shop_name: "Ruth's Bakery", hours: HOURS }], error: null };

describe("SELL-05: the buyer's order knows its shop", () => {
  it("a shop the buyer can't see any more is still named, from their own order", async () => {
    db.tables.shop_orders = [order({ shops: null }), order({ id: "o2", shops: { name: "Bayou Candles" } })];
    db.rpc.shops_my_order_shops = shopAnswer;
    expect((await fetchMyOrders("b1")).map((o) => o.shops?.name)).toEqual(["Ruth's Bakery", "Bayou Candles"]);
    // Only the order the shops table would not name is asked about.
    expect(db.calls).toEqual([["shops_my_order_shops", { p_order_ids: ["o1"] }]]);
  });

  it("asks nothing when every shop is readable, and an older server or a failed read keeps the orders", async () => {
    db.tables.shop_orders = [order({ shops: { name: "Bayou Candles" } })];
    await fetchMyOrders("b1");
    expect(db.calls).toEqual([]);
    db.tables.shop_orders = [order({ shops: null })];
    db.rpc.shops_my_order_shops = { data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_my_order_shops" } };
    expect(await fetchMyOrders("b1")).toHaveLength(1);
  });

  it("the ready day's hours come from the order too, before the card says none are listed", async () => {
    db.rpc.shops_my_order_shops = shopAnswer;
    expect(await fetchShopHoursOn("sh1", 4, "o1")).toEqual([{ opens: "09:00:00", closes: "17:00:00" }]);
    expect(await fetchShopHoursOn("sh1", 0, "o1")).toEqual([]);
    db.tables.shop_hours = [{ opens: "08:00:00", closes: "12:00:00" }];
    db.calls = [];
    expect(await fetchShopHoursOn("sh1", 4, "o1")).toEqual([{ opens: "08:00:00", closes: "12:00:00" }]);
    expect(db.calls).toEqual([]);
  });

  it("the server answers only for the caller's own orders, and gives the name and hours alone", () => {
    const fn = blankSqlComments(newestFunction("shops_my_order_shops").body).replace(/\s+/g, " ");
    expect(fn).toContain("WHERE o.buyer_id = v_uid AND o.id = ANY");
    expect(fn).not.toMatch(/owner_id|line1|hidden_at/);
  });
});

describe("SELL-06: a no-show to answer leads the order", () => {
  const draw = async (side: "buyer" | "shop", h: Record<string, unknown>) => {
    handover.fetchHandovers.mockResolvedValue(new Map([["o1", { order_id: "o1", ready_at: ago(30), confirmed_at: null, confirmed_how: null,
      problem_at: null, problem_withdrawn_at: null, shop_confirmed_at: null, no_show_at: null, ...h }]]));
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ul><ShopOrderCard order={order()} side={side} heading="Ruth's Bakery"><button type="button">I was there</button></ShopOrderCard></ul>
      </QueryClientProvider></MemoryRouter>,
    );
    const pill = () => screen.getByTestId("shop-order-status").textContent;
    await waitFor(() => expect(pill()).not.toMatch(/^(Accepted and paid|Aceptado y pagado)$/));
    return { pill: pill()!, buttonFirst: !!(screen.getByRole("button", { name: "I was there" }).compareDocumentPosition(screen.getByText(/Lemon pie/)) & Node.DOCUMENT_POSITION_FOLLOWING), buttons: screen.getAllByRole("button", { name: "I was there" }).length };
  };

  it("the buyer reads what happened and by when, with the button above the order's details", async () => {
    const at = ago(5);
    const r = await draw("buyer", { no_show_at: at });
    expect(r.pill).toMatch(/^The shop says you missed it\. Answer by .+\d/);
    expect(r.buttonFirst).toBe(true);
    expect(r.buttons).toBe(1);
  });
  it("the shop reads that it waits on the buyer", async () => {
    expect((await draw("shop", { no_show_at: ago(5) })).pill).toBe("No-show reported. Waiting for the buyer's answer");
  });
  it("an answered report, a later handover and an ordinary ready order keep their own words", async () => {
    expect((await draw("buyer", { no_show_at: ago(5), problem_at: ago(1) })).pill).toMatch(/^Problem reported/);
    cleanup();
    expect((await draw("buyer", { no_show_at: ago(5), shop_confirmed_at: ago(1) })).pill).toBe("The shop says you have it");
    cleanup();
    const plain = await draw("buyer", {});
    expect(plain.pill).toBe("Ready for pickup");
    expect(plain.buttonFirst).toBe(false);
  });
  it("in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect((await draw("shop", { no_show_at: ago(5) })).pill).toBe("Ausencia reportada. Esperando la respuesta del comprador");
  });
});

describe("SHO-401: a shopper's chats with shops go with their account, as the Privacy page says", () => {
  it("every rule on the chat's buyer deletes the chat, and the messages with it", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
    expect(files.length).toBeGreaterThan(1500);
    const about = files.map((f) => blankSqlComments(readFileSync(`supabase/migrations/${f}`, "utf8"))).filter((sql) => /\bshop_talks\b/.test(sql));
    expect(about.length).toBeGreaterThan(5);
    const table = (name: string) => about.flatMap((sql) => [...sql.matchAll(new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?public\\.${name} \\(([\\s\\S]*?)\\n\\);`, "g"))].map((m) => m[1]));
    expect(table("shop_talks")).toHaveLength(1);
    expect(table("shop_talks")[0]).toMatch(/\bbuyer_id uuid NOT NULL REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
    expect(table("shop_talk_messages")).toHaveLength(1);
    expect(table("shop_talk_messages")[0]).toMatch(/\btalk_id uuid NOT NULL REFERENCES public\.shop_talks\(id\) ON DELETE CASCADE/);
    // No later migration loosens either one: that is a change to what the Privacy page promises, so the owner's to make.
    const altered = about.flatMap((sql) => [...sql.matchAll(/ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(?:public\.)?shop_talk(?:s|_messages)\b[^;]*;/gi)].map((m) => m[0]));
    expect(altered.length).toBeGreaterThan(1);
    expect(altered.filter((a) => /\b(?:buyer_id|talk_id)\b|_(?:buyer|talk)_id_fkey/i.test(a))).toEqual([]);
  });
  it("and the page still makes that promise", () => {
    expect(readFileSync("src/pages/info/legal/PrivacySection.tsx", "utf8")).toContain("are retained; everything else is removed.");
  });
});
