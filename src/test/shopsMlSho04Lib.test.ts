/**
 * Lane ml-sho-04 (12-16): SHO-308 the card's cancel line follows the shop's ready tap the way the server reads it
 * (shop_order_free_cancel_until), and SHO-312 the order_not_open words fit a cancel race too.
 *
 * @mutate src/lib/shops/orders.ts | if (rule === "ends_at_tap") return Math.min(readyStart, tap); | if (rule === "ends_at_tap") return readyStart;
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { orderCancelLine, refundCutoffMs, type ShopOrder } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";

const base = {
  status: "accepted", handed_over_at: null, preorder_item_id: null, cancel_policy: "until_handover",
  ready_tap_cancel: "ends_at_tap", ready_date: "2026-12-20",
} as Pick<ShopOrder, "status" | "handed_over_at" | "preorder_item_id" | "cancel_policy" | "ready_tap_cancel" | "ready_date">;
// Dec 18 noon Louisiana (CST, UTC-6).
const now = new Date("2026-12-18T18:00:00Z");

describe("SHO-308: the shop's ready tap ends the refund time on the card", () => {
  it("ends_at_tap: after the tap the card says the time has ended", () => {
    expect(orderCancelLine(base, now)).toBe("Cancel for a refund until the shop marks it ready.");
    expect(orderCancelLine(base, now, "2026-12-18T15:00:00Z")).toBe("The cancel-for-a-refund time has ended.");
  });
  it("from_day_before: a tap two days early only counts from the day before", () => {
    const o = { ...base, ready_tap_cancel: "from_day_before" as const };
    const early = "2026-12-17T15:00:00Z";
    expect(refundCutoffMs(o, early)).toBe(Date.parse("2026-12-19T06:00:00Z"));
    expect(orderCancelLine(o, now, early)).not.toBe("The cancel-for-a-refund time has ended.");
    expect(orderCancelLine(o, new Date("2026-12-19T07:00:00Z"), early)).toBe("The cancel-for-a-refund time has ended.");
  });
  it("never_shortens ignores the tap; no tap keeps the ready date", () => {
    const o = { ...base, ready_tap_cancel: "never_shortens" as const };
    expect(refundCutoffMs(o, "2026-12-18T15:00:00Z")).toBe(Date.parse("2026-12-20T06:00:00Z"));
    expect(refundCutoffMs(base)).toBe(Date.parse("2026-12-20T06:00:00Z"));
  });
  it("a preorder marked ready says it can't be cancelled any more", () => {
    const p = { ...base, preorder_item_id: "p1" };
    expect(orderCancelLine(p, now)).toBe("You can cancel until the shop marks it ready.");
    expect(orderCancelLine(p, now, "2026-12-18T15:00:00Z")).toBe("The shop marked it ready, so it can't be cancelled any more.");
  });
});

describe("SHO-312: order_not_open fits accept/decline and a cancel race", () => {
  it("says the order is closed or answered, never only 'waiting for an answer'", () => {
    expect(shopsErrorMessage(new Error("order_not_open"))).toBe("This order is already closed or answered. Refresh to see where it stands.");
  });
});

describe("SHO-320: Release on a two-charge refund says what to do", () => {
  it("admin_payout_release names two_charge_refund_by_hand", async () => {
    const { ADMIN_RPC_ERROR_COPY } = await import("@/components/admin/adminRpcErrorCopy");
    const copy = (ADMIN_RPC_ERROR_COPY as unknown as Record<string, Record<string, string>>).admin_payout_release;
    expect(copy.two_charge_refund_by_hand).toMatch(/both payments.*Mark settled by hand/);
  });
});

describe("SHO-326: a second tap on an ordered price", () => {
  it("quote_already_ordered says it is in the orders", () => {
    expect(shopsErrorMessage(new Error("quote_already_ordered"))).toBe("You already ordered this price. It's in your orders.");
  });
});
