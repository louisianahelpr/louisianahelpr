/**
 * Shops deep audit 12-03, Medium/Low lane 06: the words and rules under the Shops screens.
 *
 * SHO-229  Accept's refusals (out of stock, day full, home-kitchen limit) speak to the SHOP, not the buyer.
 * SHO-231  the time left to answer and the no-name buyer read in Spanish.
 * SHO-232  Home's Shops chip tells the shop's side from the orders the member placed, and opens the Shop tab.
 * SHO-245  an order closed because the card couldn't be charged says so on both sides (en and es).
 * SHO-247  which refusals mean the order already moved on (the dialog closes) and which the member can fix.
 * SHO-265  a deposit order's ready photo before the rest is charged, and the buyer's "I got it" with the rest unpaid.
 * SHO-241  a custom request waiting for the shop's answer is a to-do (Home and the badge), seeded by the one badge read.
 *
 * @mutate src/lib/shops/orders.ts | at.toLocaleString(getLang() === "es" ? "es-US" : "en-US", { | at.toLocaleString(undefined, {
 * @mutate src/lib/shops/errors.ts |   if (key) { |   if (false) {
 * @mutate src/lib/shops/orders.ts |   return left === null ? null : tr("sho.left.toAnswer", { left }); |   return left === null ? null : `${left} left to answer`;
 * @mutate src/lib/shops/orders.ts | r.first_name === SERVER_NO_NAME ? tr("sho.aShopper") : r.first_name | r.first_name
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts |     path: shopTodos > 0 \|\| toDo > 0 ? "/shops?tab=shop" : null, |     path: null,
 * @mutate src/pages/home/homeDashboard/useHomeSummary.ts |   const toDo = shopOrders.filter((o) => o.status === "accepted").length; |   const toDo = 0;
 * @mutate src/lib/shops/handover.ts |   if (error) rpcFail(error, balanceNotPaid(error) ? wordsOr("sho.ho.photoAfterRestErr") : rpcErrorMessage("shops_mark_ready", error)); |   if (error) rpcFail(error, rpcErrorMessage("shops_mark_ready", error));
 * @mutate src/lib/shops/handover.ts |   if (error) rpcFail(error, balanceNotPaid(error) ? wordsOr("sho.ho.payRestFirst") : pickupWords(rpcErrorMessage("shops_confirm_pickup", error))); |   if (error) rpcFail(error, pickupWords(rpcErrorMessage("shops_confirm_pickup", error)));
 * @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   for (const r of i.shopRequests ?? []) { |   for (const r of [] as typeof i.shopRequests & []) {
 * @mutate src/lib/badgeReads.ts |       return shopRequestsKey(uid); |       return ["shops", "requests", uid];
 * @mutate src/pages/home/homeDashboard/useNeedsYouTodos.ts |   if (shopsSwitch.on) sections.push("shop_requests"); |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { trackedFiles } from "@/test/helpers/trackedFiles";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));

import "@/lib/i18n/enShopOrders";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopWords";
import "@/lib/i18n/enHome";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { orderMovedOn, shopAcceptErrorMessage, shopsErrorMessage, SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { answerByLine, fetchShopOrderBuyerNames, orderStatusLabel, timeLeftText } from "@/lib/shops/orders";
import { confirmPickup, markReady } from "@/lib/shops/handover";
import { shopsChip } from "@/pages/home/homeDashboard/useHomeSummary";

const NOW = Date.parse("2026-10-19T15:00:00Z");
const inMin = (m: number) => new Date(NOW + m * 60_000).toISOString();

beforeEach(() => { __resetLangForTests(); h.rpc.mockReset(); });
afterEach(() => __resetLangForTests());

describe("SHO-229: Accept's refusals in the shop's words", () => {
  it("out of stock, day full and the home-kitchen limit say what the shop can do; anything else is the usual words", () => {
    expect(shopAcceptErrorMessage({ message: "out_of_stock" })).toBe("You don't have enough left for this order. Decline it so the buyer's hold is released, or add stock and accept.");
    expect(shopAcceptErrorMessage({ message: "day_full" })).toBe("You already accepted your most orders for that day. Decline it, or raise your daily limit in Shop settings.");
    expect(shopAcceptErrorMessage({ message: "cottage_limit_reached" })).toMatch(/^Your home kitchen has reached its yearly sales limit/);
    expect(shopsErrorMessage({ message: "out_of_stock" })).toBe(SHOPS_ERROR_COPY.out_of_stock);
    expect(shopAcceptErrorMessage({ message: "order_expired" })).toBe(shopsErrorMessage({ message: "order_expired" }));
  });
});

describe("SHO-247: refusals that mean the order moved on", () => {
  it("close the dialog only when tapping again can only fail", () => {
    for (const m of ["order_not_open", "order_not_found", "order_expired", "order_accepted"]) expect(orderMovedOn(new Error(m)), m).toBe(true);
    expect(orderMovedOn(Object.assign(new Error("x"), { code: "order_not_open" }))).toBe(true);
    expect(orderMovedOn(Object.assign(new Error("The reason does not allow contact details in Shops."), { code: "23514" }))).toBe(false);
    expect(orderMovedOn(new Error("invalid_reason"))).toBe(false);
    expect(orderMovedOn(null)).toBe(false);
  });
});

describe("SHO-231 / SHO-233: the time to answer", () => {
  it("reads '23h 12m' in both languages; the answer-by line turns urgent in the last 2 hours", async () => {
    expect(timeLeftText(inMin(23 * 60 + 12), NOW)).toBe("23h 12m left to answer");
    expect(timeLeftText(inMin(-1), NOW)).toBeNull();
    expect(answerByLine(inMin(121), NOW)?.urgent).toBe(false);
    const late = answerByLine(inMin(119), NOW);
    expect(late?.urgent).toBe(true);
    expect(late?.text).toMatch(/^Answer by .+ · 1h 59m left, or it drops$/);
    setLang("es");
    await ensureLangLoaded();
    expect(timeLeftText(inMin(23 * 60 + 12), NOW)).toBe("Quedan 23h 12m para responder");
    expect(answerByLine(inMin(30), NOW)?.text).toMatch(/^Responda antes del .+ · quedan 30m, o se cancela$/);
    // SSH-11 (12-29): the day is in the app's language, not the phone's (the locale is passed, never undefined).
    const day = (tag: string) => new Date(inMin(30)).toLocaleString(tag, { timeZone: "America/Chicago", weekday: "short" });
    expect(day("es-US")).not.toBe(day("en-US"));
    expect(answerByLine(inMin(30), NOW)?.text).toContain(`antes del ${day("es-US")}`);
    for (const f of trackedFiles().filter((x) => /^src\/(lib|components)\/shops\//.test(x) && /\.tsx?$/.test(x) && !x.includes(".test."))) {
      expect(blankComments(readFileSync(f, "utf8")), f).not.toMatch(/toLocale(?:Date|Time)?String\((?:undefined|\[\]|\))|DateTimeFormat\((?:undefined|\))/);
    }
  });

  it("the server's 'A shopper' reads in the member's language", async () => {
    h.rpc.mockResolvedValue({ data: [{ order_id: "o1", first_name: "A shopper" }, { order_id: "o2", first_name: "Ana" }], error: null });
    expect(await fetchShopOrderBuyerNames(["o1", "o2"])).toEqual({ o1: "A shopper", o2: "Ana" });
    setLang("es");
    await ensureLangLoaded();
    expect(await fetchShopOrderBuyerNames(["o1", "o2"])).toEqual({ o1: "Un cliente", o2: "Ana" });
  });
});

describe("SHO-245: the card couldn't be charged", () => {
  it("both close reasons say so on each side, in English and Spanish", async () => {
    for (const close_reason of ["hold_lost", "capture_gave_up"]) {
      const o = { status: "cancelled" as const, close_reason, captured_at: null };
      expect(orderStatusLabel(o, "shop")).toBe("Cancelled: the buyer's card couldn't be charged. Don't make it.");
      expect(orderStatusLabel(o, "buyer")).toBe("Cancelled: your card couldn't be charged (nothing charged)");
    }
    setLang("es");
    await ensureLangLoaded();
    expect(orderStatusLabel({ status: "cancelled", close_reason: "hold_lost", captured_at: null }, "shop")).toBe("Cancelado: no se pudo cobrar la tarjeta del comprador. No lo prepare.");
  });
});

describe("SHO-232: Home's Shops chip", () => {
  it("names the shop's side and the member's own orders apart, and opens the Shop tab when the shop has something to do", () => {
    const shop = [{ status: "held" }, { status: "accepted" }, { status: "accepted" }, { status: "handed_over" }];
    const bought = [{ status: "held" }, { status: "declined" }];
    expect(shopsChip(1, shop, bought)).toEqual({ line: "1 to answer · 2 to do · 1 you ordered", path: "/shops?tab=shop" });
    expect(shopsChip(0, [], bought)).toEqual({ line: "1 you ordered", path: null });
    expect(shopsChip(0, [], [])).toEqual({ line: null, path: null });
    const home = blankComments(readFileSync(join(process.cwd(), "src/pages/home/HomeDashboard.tsx"), "utf8"));
    expect(home).toContain('onClick={() => navigate(s.key === "shops" && summary.shopsPath ? summary.shopsPath : s.path)}');
  });
});

describe("SHO-265: a deposit order with the rest not charged yet", () => {
  const refused = { data: null, error: { message: "balance_not_paid", code: "55000" } };
  it("the shop's ready photo and the buyer's I got it each read their own step, never 'We've asked the buyer'", async () => {
    h.rpc.mockResolvedValue(refused);
    await expect(markReady("o1", "u/shops/handover/o1/p.jpg")).rejects.toMatchObject({ userMessage: "The rest of this order is charged on its ready date. You can add the ready photo once it's paid." });
    await expect(confirmPickup("o1")).rejects.toMatchObject({ userMessage: "Pay the rest first (button above), then tap I got it." });
  });
});

describe("SHO-241: a custom request waiting for the shop is a to-do", () => {
  it("each waiting request is one Shops to-do that opens the dashboard, with when it ends", async () => {
    const { deriveNeedsYouTodos } = await import("@/pages/home/homeDashboard/needsYouTodos");
    const due = new Date(Date.now() + 3 * 3600_000).toISOString();
    const todos = deriveNeedsYouTodos({
      postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(),
      shopRequests: [{ id: "r1", created_at: new Date().toISOString(), wanted_date: null, due, description: "A cake" }],
    });
    const mine = todos.filter((t) => t.id === "sr-r1");
    expect(mine).toHaveLength(1);
    expect(mine[0].section).toBe("shops");
    expect(mine[0].to).toBe("/shops/dashboard");
    expect(mine[0].title).toBe("Answer a custom order request");
    expect(mine[0].meta).toMatch(/^Your shop · /);
  });

  it("the badge read seeds them into the key Home reads, and Home asks for them", async () => {
    const { badgeSectionKey } = await import("@/lib/badgeReads");
    expect(badgeSectionKey("shop_requests", "u1")).toEqual(["shops", "requests-awaiting", "u1"]);
    const hook = blankComments(readFileSync(join(process.cwd(), "src/pages/home/homeDashboard/useNeedsYouTodos.ts"), "utf8"));
    expect(hook).toContain('queryKey: ["shops", "requests-awaiting", uid]');
    expect(hook).toContain('sections.push("shop_requests")');
    expect(hook).toContain("shopRequests: shopRequestRows");
  });
});
