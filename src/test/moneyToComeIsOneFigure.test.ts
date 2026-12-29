/**
 * W-MONEY3 (walk 12-29): one member's money to come read $367.00 on Home, $367.28 on Money and $402 on Declutter
 * Selling. Home left out a shop order; Selling counted a sale with a problem open. A problem
 * holds the money, before or after the handover (the payout row stays 'pending'), so no screen counts it.
 * One member with every kind of sale money: Home and Money give one figure and count, and Selling gives the same for
 * the Declutter part.
 *
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts | [{ fetchMyEarnedSalePayouts }, | [{ fetchMySalePayouts: fetchMyEarnedSalePayouts },
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx | if (!toSend \|\| openProblems.includes(p.order_id)) continue; | if (!toSend) continue;
 * @mutate src/components/profile/earningsTab/salesComing.ts | rows.filter((r) => saleStillToSend(r) && !openProblems.includes(r.order_id)) | rows.filter(saleStillToSend)
 * @mutate src/components/declutter/declutterSaleMoney.ts | hasRow.has(l.order_id) \|\| openProblems.includes(l.order_id) | hasRow.has(l.order_id)
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { CartLine } from "@/lib/declutter/api";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";

const row = (order_id: string, cents: number, over: Partial<SalePayout> = {}) =>
  ({ order_id, items_cents: cents, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: cents, status: "pending", attempts: 0, executed_at: null, title: order_id, items: [order_id], ...over }) as SalePayout;
const line = (order_id: string, cents: number, order_status: string) =>
  ({ my_side: "seller", status: "paid", order_status, order_id, price_cents: cents, item_title: order_id, checkout_by: "2026-12-20T00:00:00Z", handover: "pickup", delivery_cents: 0 }) as unknown as CartLine;

const OWN = [row("sent", 900, { status: "succeeded" }), row("waiting", 4000), row("gave-up", 700, { status: "failed", attempts: 12 }), row("held-after", 1500), row("shop-gave-up", 90, { attempts: 12, shop: true })];
/** The orders with an open problem: one handed over (its row stays 'pending'), one paid and not handed over yet. */
const OPEN = ["held-after", "held-before"];
const SHOP = row("shop-order", 28, { shop: true });
const CART = [line("waiting", 4000, "handed_over"), line("before-1", 30000, "paid"), line("before-2", 2700, "paid"), line("held-after", 1500, "handed_over"), line("held-before", 3500, "paid")];

vi.mock("@/lib/declutter/salePayouts", () => ({ fetchMySalePayouts: async () => OWN, fetchMyEarnedSalePayouts: async () => [...OWN, SHOP] }));
const problems = vi.hoisted(() => ({ read: async (): Promise<string[]> => [] }));
vi.mock("@/lib/declutter/openProblemOrders", () => ({ fetchOpenProblemOrders: () => problems.read(), openProblemOrdersKey: ["x"] }));
vi.mock("@/components/money/payoutProblems", () => ({ fetchFeesOwed: async () => [] }));

import { fetchSalesToSend } from "@/pages/home/homeDashboard/homeSalesToSend";
import { salesBeforeHandoverNet, withSalesComing } from "@/components/profile/earningsTab/salesComing";
import { declutterMoneyWaiting } from "@/components/declutter/SellerPayoutPrompt";
import { declutterPromptAmounts, declutterSalesBeforeHandover } from "@/components/declutter/declutterSaleMoney";

describe("money to come is one figure on every screen", () => {
  it("Home, You › Money and Declutter Selling agree", async () => {
    problems.read = async () => OPEN;
    const home = await fetchSalesToSend("u1", false, CART, true);
    const money = withSalesComing({ coming: null } as unknown as HomeMoney, [...OWN, SHOP], true, salesBeforeHandoverNet(CART, OWN, [], [], OPEN), OPEN).coming!;
    expect(home).toEqual(money.sales);
    expect(home).toMatchObject({ cents: 4000 + 28 + 32700, count: 4, afterHandoverCents: 32700 });
    expect(money.cents).toBe(home.cents);

    const selling = declutterPromptAmounts(declutterMoneyWaiting(CART, OWN, OPEN).cents, declutterSalesBeforeHandover(CART, OWN, OPEN), 0, 0);
    expect(selling).toEqual({ total: home.cents - SHOP.amount_cents, ready: 4000, later: 32700 });
    expect(declutterMoneyWaiting(CART, OWN, OPEN).titles.filter((x) => x.startsWith("held"))).toEqual([]);
  });

  it("a failed read of the problems shows no figure, never one that counts held money", async () => {
    problems.read = async () => { throw new Error("offline"); };
    await expect(fetchSalesToSend("u1", false, CART, true)).rejects.toThrow("offline");
    const none = { coming: null } as unknown as HomeMoney;
    expect(withSalesComing(none, OWN, true, null, undefined)).toBe(none);
    expect(readFileSync("src/components/declutter/SellerPayoutPrompt.tsx", "utf8")).toContain("if (!cart.data || !payouts.data || !problems.data) return null;");
  });

  it("a shop payout past its last try is known as one: the read asks for its tries", () => {
    expect(readFileSync("src/lib/declutter/salePayouts.ts", "utf8")).toMatch(/from\("shop_payouts"\)\.select\("[^"]*\battempts"\)[\s\S]*attempts: r\.attempts/);
  });
});
