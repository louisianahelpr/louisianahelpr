/**
 * Shops Helpr delivery, $5 a package (owner 12-03: "5 per package delivery"; migration 20261203192728).
 * The TS mirrors in src/lib/shops/delivery.ts must agree with the SQL the server charges: shop_helpr_delivery_price_cents, the v2 branch of shop_orders_premium_rule and
 * helpr_task_fee_cents_for. Behaviour is proved in src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs; this file
 * pins the TS side and reads the NEWEST SQL definitions (rewrites included) for the numbers they share.
 *
 * @mutate src/lib/shops/delivery.ts | export const SHOP_HELPR_FLAT_CENTS = 500; | export const SHOP_HELPR_FLAT_CENTS = 800;
 * @mutate src/lib/shops/delivery.ts | export const SHOP_HELPR_FLAT_MAX_MILES = 5; | export const SHOP_HELPR_FLAT_MAX_MILES = 3;
 * @mutate src/lib/shops/delivery.ts |   if (shopShips) return null; |   if (shopShips) return 600 + 150 * miles;
 *
 * Reviews of P1 (12-03): a delivery nobody made gives back the delivery price on both rules (the whole fee stays taxed
 * like the items, lead 12-03: no sales-tax change without the owner's OK); the price is said on the screens that state
 * it, in English and Spanish; helpr_too_far reads in the member's language.
 * @mutate src/lib/shops/errors.ts |   helpr_too_far: "shb.err.helprTooFar", |
 * @mutate src/components/shops/ShopDeliveryPicker.tsx | t("shb.set.helprSub5") | t("shb.set.helprSub")
 * @mutate src/components/shops/ShopOrderSheet.tsx | tr("shb.ord.helprAbout") | tr("shb.set.helprSub")
 *
 * Second review of P1 (12-03, 20261203230657): each notice sent with a delivery refund names the refund row's amount
 * and says it is coming back "for the delivery", never "the $X you paid for delivery". Behaviour:
 * shopsHelprDelivery.pglite.mjs part 15.
 * @mutate supabase/migrations/20261203230657_shops_helpr_delivery_notice_says_refund.sql |                to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(o)) / 100.0, 'FM999990.00')),\n        '/shops/orders', o.seller_id);\n      PERFORM public.declutter_notify(o.seller_id | to_char(o.delivery_cents / 100.0, 'FM999990.00')),\n        '/shops/orders', o.seller_id);\n      PERFORM public.declutter_notify(o.seller_id
 * @mutate supabase/migrations/20261203230657_shops_helpr_delivery_notice_says_refund.sql | to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(NEW)) / 100.0 | to_char(NEW.delivery_cents / 100.0
 * @mutate supabase/migrations/20261203230657_shops_helpr_delivery_notice_says_refund.sql | No Helpr delivered your order, so $%s is coming back to your card for the delivery.',\n                 to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(o)) / 100.0 | No Helpr delivered your order, so $%s is coming back to your card for the delivery.',\n                 to_char(o.delivery_cents / 100.0
 * @mutate supabase/migrations/20261203230657_shops_helpr_delivery_notice_says_refund.sql | No Helpr had picked up your order, so $%s is coming back to your card for the delivery.', | No Helpr had picked up your order, so the $%s you paid for delivery is coming back to your card.',
 * @mutate supabase/migrations/20261203192728_shops_helpr_delivery_5_flat.sql |               ELSE o.delivery_cents END;\n$fn$; |               WHEN o.delivery_price_rule = 'v2' THEN o.delivery_cents + 25\n              ELSE o.delivery_cents END;\n$fn$;
 */
import { readFileSync } from "node:fs";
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

  it("Declutter's take-home mirror is untouched (a Shops Helpr's $5 comes from the server's take_home_cents)", () => {
    // Review of P1 (12-03): no Shops option on Declutter's helper; the Helpr pay screens show take_home_cents
    // (pay - fee_cents, fee 0 on a v2 shop task: shopsHelprDelivery.pglite.mjs pins $5.00).
    expect(helprTakeHomeCents.length).toBe(1);
    expect(helprTakeHomeCents(1200)).toBe(1000);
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

describe("Shops Helpr delivery: what the review of P1 fixed (12-03)", () => {
  it("a delivery nobody made gives back the delivery price on both rules, one source (newest SQL)", () => {
    // Lead 12-03: no sales-tax change. The whole v2 fee (its 5% on the delivery included) is taxed like the items, so a
    // delivery refund returns only the untaxed delivery; the fee and its tax go back only through the order's refund.
    const amount = body("shop_delivery_refund_cents");
    expect(amount).toMatch(/SELECT\s+CASE\s+WHEN\s+o\.fulfillment\s+IS\s+DISTINCT\s+FROM\s+'helpr_delivers'\s+OR\s+COALESCE\(o\.delivery_cents,\s*0\)\s*<=\s*0\s+THEN\s+0\s+ELSE\s+o\.delivery_cents\s+END;/);
    expect(amount).not.toMatch(/premium_cents|delivery_price_rule/);
    // shop_refund_amounts keeps the Q2111 taxed base (paid - tax - delivery), not restated by this slice.
    const refundAmountsFile = DEFS.get("shop_refund_amounts")?.file ?? "";
    expect(refundAmountsFile).toMatch(/\.sql$/);
    expect(refundAmountsFile).not.toMatch(/^20261203/);
    expect(body("shop_delivery_refund")).toMatch(/VALUES\s*\(o\.id,\s*o\.stripe_payment_intent_id,\s*p_reason,\s*public\.shop_delivery_refund_cents\(o\)\)/);
    expect(body("shop_delivery_reserved_cents").match(/public\.shop_delivery_refund_cents\(o\)/g)?.length).toBe(2);
    expect(body("shops_order_cancel_quote").match(/public\.shop_delivery_refund_cents\(o\)/g)?.length).toBe(2);
  });

  it("the screens that state the price say $5 within 5 miles, in English and Spanish; the old key stays (append-only)", async () => {
    const { enShopsBrowse } = await import("@/lib/i18n/enShopsBrowse");
    const { esShopsBrowse } = await import("@/lib/i18n/esShopsBrowse");
    for (const key of ["shb.ord.helprAbout", "shb.set.helprSub5"] as const) {
      expect(enShopsBrowse[key], key).toMatch(/\$5 within 5 miles/);
      expect(enShopsBrowse[key], key).toMatch(/\$6 plus \$1\.50 for every mile of the trip/);
      expect(enShopsBrowse[key], key).not.toMatch(/\u2014/); // no em dashes
      expect(esShopsBrowse[key], key).toMatch(/\$5 hasta 5 millas/);
      expect(esShopsBrowse[key], key).not.toMatch(/a menos de 5 millas/);
      expect(esShopsBrowse[key], key).toMatch(/\$6 más \$1\.50 por cada milla del viaje/);
    }
    // Third review (12-03): "farther out" comes first, so nobody reads $1.50 as only the miles past 5.
    expect(enShopsBrowse["shb.set.helprSub5"]).toMatch(/\$5 within 5 miles\. Farther out it's \$6 plus \$1\.50 for every mile of the trip, up to 50 miles\./);
    expect(enShopsBrowse["shb.set.helprSub"]).toBeTruthy();
    const sheet = readFileSync("src/components/shops/ShopOrderSheet.tsx", "utf8");
    expect(sheet).toContain('tr("shb.ord.helprAbout")');
    expect(sheet).not.toMatch(/\$6 plus \$1\.50 a mile, within 50 miles/);
    expect(readFileSync("src/components/shops/ShopDeliveryPicker.tsx", "utf8")).toContain('t("shb.set.helprSub5")');
  });

  it("helpr_too_far reads in the member's language (English, then Spanish)", async () => {
    const { shopsErrorMessage, SHOPS_ERROR_COPY } = await import("./errors");
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    const { esShopsBrowse } = await import("@/lib/i18n/esShopsBrowse");
    expect(SHOPS_ERROR_COPY.helpr_too_far).toBe("Too far for a Helpr to bring. Choose shipping instead.");
    expect(shopsErrorMessage(new Error("helpr_too_far"))).toBe("Too far for a Helpr to bring. Choose shipping instead.");
    try {
      setLang("es");
      await ensureLangLoaded();
      expect(shopsErrorMessage(new Error("helpr_too_far"))).toBe("Muy lejos para que un Helpr lo lleve. Elija envío.");
      expect(esShopsBrowse["shb.err.helprTooFar"]).toBe("Muy lejos para que un Helpr lo lleve. Elija envío.");
    } finally {
      __resetLangForTests();
    }
  });

  it("each notice sent with a delivery refund names the refund row's amount, coming back for the delivery", () => {
    const sites: Array<[string, RegExp]> = [
      ["shop_delivery_on_task_event", /No Helpr took the delivery of your order\. \$%s is coming back to your card for the delivery\. Pick it up at the shop instead\.',\s*to_char\(COALESCE\(v_refund_cents, public\.shop_delivery_refund_cents\(o\)\)/],
      ["shop_orders_close_helpr_task", /No Helpr had picked up your order, so \$%s is coming back to your card for the delivery\.',\s*to_char\(COALESCE\(v_refund_cents, public\.shop_delivery_refund_cents\(NEW\)\)/],
      ["shop_complete_handover", /No Helpr delivered your order, so \$%s is coming back to your card for the delivery\.',\s*to_char\(COALESCE\(v_refund_cents, public\.shop_delivery_refund_cents\(o\)\)/],
    ];
    for (const [fn, re] of sites) {
      const def = blankSqlComments(DEFS.get(fn)?.stmt ?? "");
      expect(def.length, fn).toBeGreaterThan(500);
      expect(def, fn).toMatch(re);
      // The amount is the row shop_delivery_refund wrote for this order (one per order).
      expect(def, fn).toMatch(/SELECT d\.refund_cents INTO v_refund_cents FROM public\.shop_delivery_refunds d WHERE d\.(order_id = (o\.id|NEW\.id)|id = v_refund)/);
    }
  });
});
