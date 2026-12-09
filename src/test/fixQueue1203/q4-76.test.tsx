/**
 * Fix queue 12-03 Q4-76 (Shops: ready, handover, the shop's settings and its dashboard).
 *
 * @mutate src/lib/shops/orders.ts |     if (words) throw Object.assign(err as Error, { userMessage: wordInLang(`shw.accept.${code}`, words) }); |     if (words) throw err;
 * @mutate src/lib/shops/orders.ts |     base().in("status", ["held", "accepted"]).order("created_at", { ascending: false }).limit(1000), |     base().order("created_at", { ascending: false }).limit(100),
 * @mutate src/lib/shops/orders.ts |         const now = stageWords(o, side, stage); |         const now = null;
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const sb = vi.hoisted(() => ({
  invoke: vi.fn(),
  calls: [] as Array<{ inStatus: boolean; limit: number | null }>,
  open: [] as Array<Record<string, unknown>>,
  recent: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const builder = () => {
    const call = { inStatus: false, limit: null as number | null };
    sb.calls.push(call);
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "not", "or", "order"]) b[m] = () => b;
    b.in = () => { call.inStatus = true; return b; };
    b.limit = (n: number) => { call.limit = n; return b; };
    b.then = (res: (v: unknown) => unknown) => res({ data: call.inStatus ? sb.open : sb.recent, error: null });
    return b;
  };
  return { supabase: { functions: { invoke: sb.invoke }, from: builder, rpc: vi.fn() } };
});
const hours = vi.hoisted(() => ({ rows: [] as Array<{ weekday: number; opens: string; closes: string }> }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchShopHoursForOrder: async () => hours.rows,
}));

import {
  acceptOrder, buyerNameInLang, CANCEL_POLICY_TEXT, CUSTOM_ORDER_TEXT, fetchShopOrderBuyerNames, fetchShopOrders, orderStatusLabel, timeLeftText, type ShopOrder,
} from "@/lib/shops/orders";
import { HANDOVER_MODE_TEXT } from "@/lib/shops/handover";
import { deliveryFeeProblem } from "@/lib/shops/delivery";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWordKey, shopWords } from "@/lib/shops/shopWords";
import { enShopWords } from "@/lib/i18n/enShopWords";
import { esShopWords } from "@/lib/i18n/esShopWords";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { __resetLangForTests, ensureLangLoaded, setLang, t } from "@/lib/i18n/language";
import ShopOrderPickupHours, { pickupHoursLine } from "@/components/shops/ShopOrderPickupHours";

const EN: Record<string, string> = enShopWords;
const ES: Record<string, string> = esShopWords;
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });
const src = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8");

afterEach(() => {
  cleanup();
  __resetLangForTests();
  vi.useRealTimers();
  sb.invoke.mockReset();
  sb.calls.length = 0;
});

describe("Q4-76", () => {
  it("SHO-079: each cancel rule tells the shop when buyers get money back and when the shop is still paid", () => {
    const a = CANCEL_POLICY_TEXT.until_24h_before_ready.shop;
    expect(a.label).toBe("Refund until the day before the ready date (default)");
    expect(a.hint).toContain("until 12:00 AM the day before their ready date");
    expect(a.hint).toContain("You aren't paid for an order cancelled in time.");
    expect(a.hint).toContain("you're still paid");
    expect(CANCEL_POLICY_TEXT.until_accept.shop.hint).toBe("Buyers can cancel for free until you accept. After you accept, a cancel gets no refund and you're still paid.");
    const c = CANCEL_POLICY_TEXT.until_handover.shop;
    expect(c.label).toBe("Refund until the ready date");
    expect(c.hint).toContain("until 12:00 AM on their ready date");
    expect(c.hint).not.toContain("Below");
    expect((enShopsBrowse as Record<string, string>)["shb.set.cancelSub"]).toBe("How long buyers can cancel and get their money back. Buyers see it before they pay. A change applies to new orders only.");
    // The buyer's words are untouched.
    expect(CANCEL_POLICY_TEXT.until_24h_before_ready.label).toBe("Cancel for a refund until 24 hours before the ready date");
    for (const p of Object.values(CANCEL_POLICY_TEXT)) {
      for (const s of [p.shop.label, p.shop.hint]) {
        expect(EN[shopWordKey(s)], s).toBe(s);
        expect(ES[shopWordKey(s)], s).toBeTruthy();
      }
    }
    // The default rule's Spanish hint keeps the day-before cutoff and never borrows the handover sentence.
    const defaultEs = ES[shopWordKey(CANCEL_POLICY_TEXT.until_24h_before_ready.shop.hint)];
    expect(defaultEs).toContain("del día antes");
    expect(defaultEs).not.toContain("Luego");
  });

  it("SHO-078: the custom-order and handover choices and the delivery fee checks read in Spanish", async () => {
    const english = [
      ...Object.values(CUSTOM_ORDER_TEXT).flatMap((x) => [x.label, x.hint]),
      ...Object.values(HANDOVER_MODE_TEXT).flatMap((x) => [x.label, x.detail]),
      deliveryFeeProblem(150) ?? "", deliveryFeeProblem(20_000) ?? "",
    ];
    for (const s of english) expect(EN[shopWordKey(s)], s).toBe(s);
    expect(src("src/components/shops/ShopCustomOrdersPicker.tsx")).toContain("label: shopWords(CUSTOM_ORDER_TEXT[m].label), sub: shopWords(CUSTOM_ORDER_TEXT[m].hint)");
    expect(src("src/components/shops/ShopHandoverModePicker.tsx")).toContain("label: shopWords(HANDOVER_MODE_TEXT[m].label), sub: shopWords(HANDOVER_MODE_TEXT[m].detail)");
    await spanish();
    for (const s of english.slice(0, -2)) expect(shopWords(s), s).not.toBe(s);
    expect(deliveryFeeProblem(150)).toBe("Use dólares enteros.");
    expect(deliveryFeeProblem(20_000)).toBe("Póngalo gratis, o de $5 a $150.");
  });

  it("SHO-231: the time left to answer and a no-name buyer read in Spanish", async () => {
    const now = Date.parse("2026-12-01T10:00:00Z");
    expect(timeLeftText("2026-12-01T12:05:00Z", now)).toBe("2 h 5 min left to answer");
    expect(timeLeftText("2026-12-01T10:30:00Z", now)).toBe("30 min left to answer");
    expect(buyerNameInLang("A shopper")).toBe("A shopper");
    await spanish();
    expect(timeLeftText("2026-12-01T12:05:00Z", now)).toBe("Quedan 2 h 5 min para responder");
    expect(timeLeftText("2026-12-01T10:30:00Z", now)).toBe("Quedan 30 min para responder");
    expect(buyerNameInLang("A shopper")).toBe("Un cliente");
    expect(buyerNameInLang("Ann")).toBe("Ann");
    expect(buyerNameInLang(null)).toBeUndefined();
  });

  it("SHO-229: Accept's out-of-stock, full-day and home-food refusals tell the shop what it can do", async () => {
    const refuse = (body: Record<string, unknown>) => {
      const context = new Response(JSON.stringify(body), { status: 409, headers: { "Content-Type": "application/json" } });
      sb.invoke.mockResolvedValueOnce({ data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { context }) });
    };
    refuse({ error: "out_of_stock", code: "55000", hint: "You have 2 of \"Pralines\" left; this order needs 3." });
    const stock = await acceptOrder("o1").catch((e: unknown) => e);
    expect(shopsErrorMessage(stock)).toBe("You don't have enough left for this order. Decline it so the buyer's hold is released, or add stock and accept.");
    expect((stock as { hint?: string }).hint).toContain("Pralines");
    refuse({ error: "day_full", code: "55000", hint: "You already accepted your most orders for that day." });
    expect(shopsErrorMessage(await acceptOrder("o1").catch((e: unknown) => e))).toBe("You already accepted your most orders for that day. Decline it, or raise your daily limit in Shop settings.");
    refuse({ error: "cottage_limit_reached", code: "55000" });
    expect(shopsErrorMessage(await acceptOrder("o1").catch((e: unknown) => e))).toContain("yearly home-food sales limit");
    // Another refusal keeps its own words; the decline's contact filter and the rate limit stay sentences, never "Check your connection".
    refuse({ error: "order_expired", code: "55000" });
    expect(shopsErrorMessage(await acceptOrder("o1").catch((e: unknown) => e))).not.toContain("decline");
    refuse({ error: "Too many requests. Please try again later." });
    expect(shopsErrorMessage(await acceptOrder("o1").catch((e: unknown) => e))).toBe("Too many requests. Please try again later.");
    await spanish();
    refuse({ error: "day_full", code: "55000" });
    expect(shopsErrorMessage(await acceptOrder("o1").catch((e: unknown) => e))).toBe(ES["shw.accept.day_full"]);
  });

  it("SHO-230: the dashboard reads every open order with no cut, plus the newest 100", async () => {
    const o = (id: string, status: string, created_at: string) => ({ id, status, created_at });
    sb.open = [o("old-accepted", "accepted", "2026-10-01T00:00:00Z"), o("both", "held", "2026-12-01T00:00:00Z")];
    sb.recent = [o("both", "held", "2026-12-01T00:00:00Z"), o("new-done", "declined", "2026-12-02T00:00:00Z")];
    const rows = await fetchShopOrders("u1");
    expect(rows.map((r) => r.id)).toEqual(["new-done", "both", "old-accepted"]);
    expect(sb.calls.find((c) => c.inStatus)?.limit).toBe(1000);
    expect(sb.calls.find((c) => !c.inStatus)?.limit).toBe(100);
    const mig = src("supabase/migrations/20261209171217_shops_badge_reads_open_orders_uncapped.sql");
    expect(mig).toContain("AND (so.status IN ('held', 'accepted')");
  });

  it("SHO-230: buyer names are asked for every order in chunks of 100, so an older open order keeps its name", async () => {
    const { supabase } = await import("@/integrations/supabase/client");
    const rpc = vi.mocked(supabase.rpc);
    rpc.mockReset();
    rpc.mockImplementation(((_fn: string, args: { p_order_ids: string[] }) =>
      Promise.resolve({ data: args.p_order_ids.map((id) => ({ order_id: id, first_name: `N-${id}` })), error: null })) as never);
    const ids = Array.from({ length: 230 }, (_, i) => `o${i}`);
    const names = await fetchShopOrderBuyerNames(ids);
    expect(rpc.mock.calls.map((c) => (c[1] as { p_order_ids: string[] }).p_order_ids.length)).toEqual([100, 100, 30]);
    expect(names.o229).toBe("N-o229");
    expect(Object.keys(names)).toHaveLength(230);
    rpc.mockReset();
  });

  it("SHO-269: the status pill follows the order through ready, handed over and a problem", () => {
    const base = { status: "accepted", close_reason: null, captured_at: "2026-12-01T00:00:00Z", fulfillment: "pickup", handover_mode: "in_person", shop_order_lines: [{ kind: "made" }] } as unknown as ShopOrder;
    expect(orderStatusLabel(base, "buyer")).toBe("Accepted and paid");
    expect(orderStatusLabel(base, "buyer", null, { ready_at: "x" })).toBe("Ready for pickup");
    expect(orderStatusLabel(base, "shop", null, { ready_at: "x" })).toBe("Ready. Waiting for the buyer");
    expect(orderStatusLabel({ ...base, handover_mode: "porch" }, "buyer", null, { ready_at: "x" })).toBe("Left out for you");
    expect(orderStatusLabel(base, "buyer", null, { ready_at: "x", shop_confirmed_at: "y" })).toBe("The shop says you have it");
    expect(orderStatusLabel(base, "shop", null, { ready_at: "x", shop_confirmed_at: "y" })).toBe("Handed over. Paid in 48 hours unless there's a problem");
    expect(orderStatusLabel(base, "shop", null, { shop_confirmed_at: "y", problem_at: "z", problemByBuyer: true })).toBe("Buyer reported a problem. Money on hold");
    expect(orderStatusLabel(base, "buyer", null, { problem_at: "z" })).toBe("Problem reported. Money on hold");
    const service = { ...base, shop_order_lines: [{ kind: "service" }] } as unknown as ShopOrder;
    expect(orderStatusLabel(service, "buyer", null, { shop_confirmed_at: "y" })).toBe("The shop says it's done");
    expect(src("src/components/shops/ShopOrderCard.tsx")).toContain("orderStatusLabel(order, side, h?.confirmed_how, stage)");
  });

  it("SHO-274: the buyer's pickup card says when the shop is open", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T15:00:00Z")); // Thursday in Louisiana; 2026-12-05 is a Saturday
    const tt = (k: string, v?: Record<string, string>) => t(k as Parameters<typeof t>[0], v);
    const week = [{ weekday: 6, opens: "09:00:00", closes: "17:00:00" }, { weekday: 4, opens: "08:00:00", closes: "12:30:00" }];
    expect(pickupHoursLine(week, "2026-12-05", false, tt)).toMatch(/^Open \S+ 9 AM to 5 PM$/);
    expect(pickupHoursLine(week, "2026-12-05", true, tt)).toBe("Open today 8 AM to 12:30 PM");
    expect(pickupHoursLine([], "2026-12-05", false, tt)).toBe("No hours listed. Message the shop to pick a time.");
    hours.rows = week;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ShopOrderPickupHours shopId="s1" readyDate="2026-12-05" ready={false} />
      </QueryClientProvider>,
    );
    expect((await screen.findByTestId("shop-order-pickup-hours")).textContent).toMatch(/9 AM to 5 PM/);
    expect(src("src/components/shops/ShopOrderCard.tsx")).toContain("<ShopOrderPickupHours shopId={order.shop_id}");
  });
});
