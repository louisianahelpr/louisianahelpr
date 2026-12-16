/**
 * SHO-368 (fix queue 12-15, Shops audit 12-03): the shop's line on a download read "Your price: $10.00, 72 hours after
 * the sale unless ..." (never saying what happens at 72 hours), and its pill read "Sold. Paid out 72 hours after the
 * sale" before anything was paid. The line now names the day the money comes (captured_at + 72 h) and the pill speaks
 * in the future tense. Screen: src/test/fixQueue1203/q1-24.test.tsx ("with no report the shop still reads ...").
 *
 * @mutate src/components/shops/ShopDigitalOrder.tsx |   const at = new Date(new Date(capturedAt).getTime() + 72 * 60 * 60 * 1000); |   const at = new Date(capturedAt);
 * @mutate src/lib/shops/orders.ts | "Sold. Pays out 72 hours after the sale" | "Sold. Paid out 72 hours after the sale"
 */
import { describe, expect, it } from "vitest";
import { digitalPayoutWhen } from "@/components/shops/ShopDigitalOrder";
import { orderStatusLabel } from "@/lib/shops/orders";
import { enShopWords } from "@/lib/i18n/enShopWords";
import { esShopWords } from "@/lib/i18n/esShopWords";

describe("SHO-368: a download's words on the shop's side", () => {
  it("names the day and time 72 hours after the sale", () => {
    const sold = new Date(2026, 11, 3, 15, 10).toISOString(); // Thu Dec 3, 3:10 PM local
    expect(digitalPayoutWhen(sold)).toBe("Sun, Dec 6 at 3:10 PM");
  });

  it("the pill never says paid out before it is", () => {
    const words = orderStatusLabel({ status: "accepted", close_reason: null, captured_at: "2026-12-03T10:00:00Z", is_digital: true }, "shop");
    expect(words).toBe("Sold. Pays out 72 hours after the sale");
    expect(enShopWords["shw.sold_pays_out_72_hours_after_the_sale"]).toBe(words);
    expect(esShopWords["shw.sold_pays_out_72_hours_after_the_sale"]).toBeTruthy();
  });
});
