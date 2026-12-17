/**
 * SHO-102: the Helpr-delivery price in the shop owner's and the buyer's words comes from src/lib/shops/delivery.ts, and
 * those constants match what the server charges (the NEWEST declutter_delivery_price_cents, and the 50-mile limit in
 * shop_helpr_delivery_quote and shop_set_order_helpr_delivery). SHO-101: the miles hint says it measures from the area pin.
 *
 * @mutate src/lib/shops/delivery.ts | export const SHOP_HELPR_DELIVERY_PER_MILE_CENTS = 150; | export const SHOP_HELPR_DELIVERY_PER_MILE_CENTS = 175;
 * @mutate src/lib/i18n/enShopsBrowse.ts | delivers it within {miles} miles. The buyer pays {base} plus {perMile} a mile; | delivers it within 50 miles. The buyer pays $6 plus $1.50 a mile;
 * @mutate src/lib/i18n/enShopOrders.ts | {base} plus {perMile} a mile, within {miles} miles. | $6 plus $1.50 a mile, within 50 miles.
 */
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { SHOP_HELPR_DELIVERY_BASE_CENTS, SHOP_HELPR_DELIVERY_MAX_MILES, SHOP_HELPR_DELIVERY_PER_MILE_CENTS, shopHelprDeliveryWords } from "./delivery";
import { en } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/esShopsBrowse";
import "@/lib/i18n/enShopOrders";
import "@/lib/i18n/esShopOrders";
import { t } from "@/lib/i18n/language";

const defs = effectiveDefs("supabase/migrations");
const body = (name: string) => {
  const d = defs.get(name);
  if (!d) throw new Error(`no definition of ${name}`);
  return blankSqlComments(d.stmt);
};

describe("SHO-102: the shop Helpr-delivery price words follow one price source", () => {
  it("the client constants equal the server's formula and limit", () => {
    const price = body("declutter_delivery_price_cents");
    const m = price.match(/SELECT\s+(\d+)\s*\+\s*(\d+)\s*\*\s*greatest/i);
    expect(m, "declutter_delivery_price_cents keeps its base + per-mile shape").not.toBeNull();
    expect(Number(m?.[1])).toBe(SHOP_HELPR_DELIVERY_BASE_CENTS);
    expect(Number(m?.[2])).toBe(SHOP_HELPR_DELIVERY_PER_MILE_CENTS);
    for (const fn of ["shop_helpr_delivery_quote", "shop_set_order_helpr_delivery"]) {
      const b = body(fn);
      expect(b, `${fn} prices by declutter_delivery_price_cents`).toMatch(/declutter_delivery_price_cents\s*\(/);
      expect(b, `${fn} refuses past the limit`).toMatch(new RegExp(`v_miles\\s*>\\s*${SHOP_HELPR_DELIVERY_MAX_MILES}\\b`));
    }
  });

  it("no dictionary types the price; every line reads it from the constants", () => {
    for (const key of ["shb.set.helprSub", "sho.sheet.helprAbout"] as const) {
      const raw = en[key];
      expect(raw, key).toContain("{base}");
      expect(raw, key).toContain("{perMile}");
      expect(raw, key).toContain("{miles}");
      expect(raw, key).not.toMatch(/\$\d/);
    }
    const w = shopHelprDeliveryWords();
    expect(w).toEqual({ base: "$6", perMile: "$1.50", miles: 50 });
    expect(t("shb.set.helprSub", w)).toContain("$6 plus $1.50 a mile");
    expect(t("sho.sheet.helprAbout", w)).toContain("within 50 miles");
  });

  it("SHO-101: the shop's own delivery miles say they count from the area pin", () => {
    expect(en["shb.set.milesHelp"]).toMatch(/area pin, not your exact address/);
  });
});
