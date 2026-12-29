/**
 * W-MONEY3 (walk 12-29): one member's money to come read $367.00 on Home, $367.28 on Money and $402 on Declutter
 * Selling. Home left out a shop order; Selling counted, as "ready to send", a handed-over sale whose problem is still
 * open (no payout row: the server writes one at the handover, or when the problem is settled).
 * One member with every kind of sale money: Home and Money give one figure and count, and Selling gives the same for
 * the Declutter part.
 *
 * @mutate src/pages/home/homeDashboard/homeSalesToSend.ts | [{ fetchMyEarnedSalePayouts }, | [{ fetchMySalePayouts: fetchMyEarnedSalePayouts },
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx | \|\| waitsOnAnswer) continue; | \|\| false) continue;
 */
import { describe, expect, it, vi } from "vitest";
import type { CartLine } from "@/lib/declutter/api";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";

const row = (order_id: string, cents: number, over: Partial<SalePayout> = {}) =>
  ({ order_id, items_cents: cents, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: cents, status: "pending", attempts: 0, executed_at: null, title: order_id, items: [order_id], ...over }) as SalePayout;
const line = (order_id: string, cents: number, order_status: string) =>
  ({ my_side: "seller", status: "paid", order_status, order_id, price_cents: cents, item_title: order_id, checkout_by: "2026-12-20T00:00:00Z", handover: "pickup", delivery_cents: 0 }) as unknown as CartLine;

const OWN = [row("sent", 900, { status: "succeeded" }), row("waiting", 4000), row("gave-up", 700, { status: "failed", attempts: 12 })];
const SHOP = row("shop-order", 28, { shop: true });
const CART = [line("waiting", 4000, "handed_over"), line("before-1", 30000, "paid"), line("before-2", 2700, "paid"), line("problem-open", 3500, "handed_over")];

vi.mock("@/lib/declutter/salePayouts", () => ({ fetchMySalePayouts: async () => OWN, fetchMyEarnedSalePayouts: async () => [...OWN, SHOP] }));
vi.mock("@/components/money/payoutProblems", () => ({ fetchFeesOwed: async () => [] }));

import { fetchSalesToSend } from "@/pages/home/homeDashboard/homeSalesToSend";
import { salesBeforeHandoverNet, withSalesComing } from "@/components/profile/earningsTab/salesComing";
import { declutterMoneyWaiting } from "@/components/declutter/SellerPayoutPrompt";
import { declutterPromptAmounts, declutterSalesBeforeHandover } from "@/components/declutter/declutterSaleMoney";

describe("money to come is one figure on every screen", () => {
  it("Home, You › Money and Declutter Selling agree", async () => {
    const home = await fetchSalesToSend("u1", false, CART, true);
    const money = withSalesComing({ coming: null } as unknown as HomeMoney, [...OWN, SHOP], true, salesBeforeHandoverNet(CART, OWN, [], [])).coming!;
    expect(home).toEqual(money.sales);
    expect(home).toMatchObject({ cents: 4000 + 28 + 32700, count: 4, afterHandoverCents: 32700 });
    expect(money.cents).toBe(home.cents);

    const selling = declutterPromptAmounts(declutterMoneyWaiting(CART, OWN).cents, declutterSalesBeforeHandover(CART, OWN), 0, 0);
    expect(selling).toEqual({ total: home.cents - SHOP.amount_cents, ready: 4000, later: 32700 });
    expect(declutterMoneyWaiting(CART, OWN).titles).not.toContain("problem-open");
  });
});
