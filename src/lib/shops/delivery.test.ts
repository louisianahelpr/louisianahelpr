/**
 * Shops Helpr delivery, $5 a package (owner 12-03: "5 per package delivery"; migration 20261203192728).
 * The TS mirrors in src/lib/shops/delivery.ts and helprTakeHomeCents (src/lib/declutter/delivery.ts) must agree with
 * the SQL the server charges: shop_helpr_delivery_price_cents, the v2 branch of shop_orders_premium_rule and
 * helpr_task_fee_cents_for. Behaviour is proved in src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs; this file
 * pins the TS side and reads the NEWEST SQL definitions (rewrites included) for the numbers they share.
 *
 * @mutate src/lib/shops/delivery.ts | export const SHOP_HELPR_FLAT_CENTS = 500; | export const SHOP_HELPR_FLAT_CENTS = 800;
 * @mutate src/lib/shops/delivery.ts | export const SHOP_HELPR_FLAT_MAX_MILES = 5; | export const SHOP_HELPR_FLAT_MAX_MILES = 3;
 * @mutate src/lib/shops/delivery.ts |   if (shopShips) return null; |   if (shopShips) return 600 + 150 * miles;
 * @mutate src/lib/declutter/delivery.ts |   if (opts.feeFree === true) return roundPayoutDownCents(pay); |   if (opts.feeFree === true) return roundPayoutDownCents(pay - 95);
 */
import { describe, expect, it, vi } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { SHOP_HELPR_FLAT_CENTS, SHOP_HELPR_FLAT_MAX_MILES, shopHelprBuyerFeeCents, shopHelprDeliveryPriceCents } =
  await import("./delivery");
const { deliveryPriceCents, helprTakeHomeCents } = await import("@/lib/declutter/delivery");

const DEFS = effectiveDefs("supabase/migrations");
const body = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "");

describe("Shops Helpr delivery: $5 a package (owner 12-03)", () => {
  it("is $5 flat up to 5 road miles, whatever the item count, shipping or not", () => {
    expect([SHOP_HELPR_FLAT_CENTS, SHOP_HELPR_FLAT_MAX_MILES]).toEqual([500, 5]);
    for (const miles of [0.2, 1, 2, 3, 4.9, 5]) {
      for (const extra of [0, 1, 4, 10]) {
        expect(shopHelprDeliveryPriceCents(miles, extra, false)).toBe(500);
        expect(shopHelprDeliveryPriceCents(miles, extra, true)).toBe(500);
      }
    }
  });

  it("past 5 miles: too far when the shop ships, today's per-mile price when it does not", () => {
    for (const miles of [5.1, 6, 15, 30, 50]) {
      expect(shopHelprDeliveryPriceCents(miles, 0, true)).toBeNull();
      // The same as Declutter's small-item price, which the server falls back to.
      expect(shopHelprDeliveryPriceCents(miles, 0, false)).toBe(deliveryPriceCents(miles, ["small"]));
    }
    expect(shopHelprDeliveryPriceCents(6, 0, false)).toBe(1500);
    expect(shopHelprDeliveryPriceCents(15, 3, false)).toBe(2850);
    expect(shopHelprDeliveryPriceCents(Number.NaN, 0, false)).toBeNull();
  });

  it("the buyer fee is 5% of items + delivery + 70c (the shipping rule)", () => {
    expect(shopHelprBuyerFeeCents(2000, 500)).toBe(195);
    expect(shopHelprBuyerFeeCents(1000, 500)).toBe(145);
    expect(shopHelprBuyerFeeCents(6100, 500)).toBe(400);
    expect(shopHelprBuyerFeeCents(150, 500)).toBe(103); // 32.5 rounds half up
  });

  it("the Helpr keeps the whole price on a $5 delivery; Declutter keeps its fee", () => {
    expect(helprTakeHomeCents(500, { feeFree: true })).toBe(500);
    expect(helprTakeHomeCents(1650, { feeFree: true })).toBe(1600); // the Jobs round-down still applies
    expect(helprTakeHomeCents(0, { feeFree: true })).toBe(0);
    expect(helprTakeHomeCents(1200)).toBe(1000);
    expect(helprTakeHomeCents(1200, { feeFree: false })).toBe(1000);
  });

  it("the SQL the server charges says the same numbers (newest definitions)", () => {
    const price = body("shop_helpr_delivery_price_cents");
    expect(price).toMatch(/WHEN\s+greatest\(p_miles,\s*1\)\s*<=\s*5\s+THEN\s+500\b/);
    expect(price).toMatch(/WHEN\s+COALESCE\(p_shop_ships,\s*false\)\s+THEN\s+NULL/);
    expect(price).toMatch(/ELSE\s+600\s*\+\s*150\s*\*\s*greatest\(p_miles,\s*1\)/);
    expect(price).not.toMatch(/p_extra_items\s*\*/); // extra items add nothing
    const feeFor = body("helpr_task_fee_cents_for");
    expect(feeFor).toMatch(/p_source_kind\s*=\s*'shop_delivery'[\s\S]*delivery_price_rule\s*=\s*'v2'[\s\S]*THEN\s+0\s+ELSE\s+public\.helpr_task_fee_cents\(p_pay\)/);
    expect(body("helpr_task_create")).toMatch(/public\.helpr_task_fee_cents_for\(p_kind,\s*p_source,\s*p_pay_cents\)/);
    const set = body("shop_set_order_helpr_delivery");
    expect(set).toMatch(/v_premium\s*:=\s*round\(\(o\.items_cents\s*\+\s*v_cents\)\s*\*\s*0\.05\)::integer\s*\+\s*70/);
    expect(set).toMatch(/shop_helpr_delivery_price_cents\(v_miles,\s*0,\s*false\)/);
    expect(body("shop_helpr_delivery_quote")).toMatch(/shop_helpr_delivery_price_cents\(v_miles,\s*0,\s*false\)/);
    // The raise sites read the task's own rule (a raise is only ever on a Declutter task).
    const raise = body("declutter_delivery_raise_paid");
    expect(raise.match(/helpr_task_fee_cents_for\(/g)?.length).toBe(2);
    expect(raise).toContain("the raise comes back with what you paid for delivery.");
  });
});
