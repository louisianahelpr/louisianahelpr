/**
 * Audit 12-03 Shops, lane sho-02 (12-16).
 * SHO-269: the status pill read "Accepted and paid" from accept until the order finished, through ready, the shop's
 * "Handed over" and a reported problem.
 *
 * @mutate src/lib/shops/orders.ts |       if (o.captured_at && stage) { |       if (o.captured_at && stage && false) {
 * @mutate src/components/shops/ShopOrderCard.tsx | handover.data?.confirmed_how, order.status === "accepted" ? handover.data : null)} /> | handover.data?.confirmed_how)} />
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { orderStatusLabel, type ShopOrder } from "@/lib/shops/orders";

const order = (over: Record<string, unknown> = {}, kind = "made") => ({
  status: "accepted", close_reason: null, captured_at: "2026-12-10T10:00:00Z", preorder_item_id: null,
  handover_mode: "in_person", fulfillment: "pickup", helpr_unfilled_at: null,
  shop_order_lines: [{ id: "l1", title: "x", quantity: 1, kind }], ...over,
}) as unknown as ShopOrder;
const h = (over: Record<string, unknown> = {}) => ({ ready_at: null, shop_confirmed_at: null, problem_at: null, ...over });

describe("SHO-269: the pill follows the handover", () => {
  it("accepted, then ready, then handed over, with a problem first", () => {
    expect(orderStatusLabel(order(), "buyer", null, h())).toBe("Accepted and paid");
    expect(orderStatusLabel(order(), "buyer", null, h({ ready_at: "x" }))).toBe("Ready for pickup");
    expect(orderStatusLabel(order({ handover_mode: "porch" }), "buyer", null, h({ ready_at: "x" }))).toBe("Left out for you");
    expect(orderStatusLabel(order(), "shop", null, h({ ready_at: "x" }))).toBe("Ready. Waiting for the buyer");
    expect(orderStatusLabel(order({ fulfillment: "shop_delivers" }), "buyer", null, h({ ready_at: "x" }))).toBe("Ready for delivery");
    expect(orderStatusLabel(order(), "buyer", null, h({ ready_at: "x", shop_confirmed_at: "y" }))).toBe("The shop says you have it");
    expect(orderStatusLabel(order(), "shop", null, h({ ready_at: "x", shop_confirmed_at: "y" }))).toBe("Handed over. Paid in 48 hours unless there's a problem");
    expect(orderStatusLabel(order({}, "service"), "buyer", null, h({ shop_confirmed_at: "y" }))).toBe("The shop says it's done");
    expect(orderStatusLabel(order({}, "service"), "shop", null, h({ shop_confirmed_at: "y" }))).toBe("Marked done. Paid in 48 hours unless there's a problem");
    expect(orderStatusLabel(order(), "buyer", null, h({ ready_at: "x", shop_confirmed_at: "y", problem_at: "z" }))).toBe("Problem reported. Money on hold");
    expect(orderStatusLabel(order(), "shop", null, h({ problem_at: "z" }))).toBe("Buyer reported a problem. Money on hold");
  });

  it("an order not yet charged keeps its words", () => {
    expect(orderStatusLabel(order({ captured_at: null }), "buyer", null, h({ ready_at: "x" }))).toBe("Accepted (charging your card)");
  });

  it("the card passes the handover row of an accepted order", () => {
    const src = readFileSync("src/components/shops/ShopOrderCard.tsx", "utf8");
    expect(src).toContain('orderStatusLabel(order, side, handover.data?.confirmed_how, order.status === "accepted" ? handover.data : null)');
  });

  it("every new pill has its Spanish", () => {
    const es = readFileSync("src/lib/i18n/esShopWords.ts", "utf8");
    for (const k of ["problem_reported_money_on_hold", "ready_for_pickup", "left_out_for_you", "ready_waiting_for_the_buyer", "the_shop_says_you_have_it"]) {
      expect(es).toContain(`"shw.${k}":`);
    }
  });
});
