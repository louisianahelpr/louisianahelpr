/**
 * SHO-351 (fix queue 12-15, Shops audit 12-03): ready_date_too_soon said "for these items" (wrong on a custom order,
 * which has none) and invalid_custom_orders said "three choices" while the picker shows two. Both reach the member
 * (shopsErrorMessage prefers SHOPS_ERROR_COPY), in English and in Spanish.
 *
 * @mutate src/lib/shops/errors.ts | ready_date_too_soon: "That date is too soon. Pick a later day.", | ready_date_too_soon: "That date is too soon for these items. Pick a later day.",
 * @mutate src/lib/shops/errors.ts | invalid_custom_orders: "Pick one of the choices for custom orders.", | invalid_custom_orders: "Pick one of the three choices for custom orders.",
 */
import { describe, expect, it } from "vitest";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { enShopWords } from "@/lib/i18n/enShopWords";
import { esShopWords } from "@/lib/i18n/esShopWords";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";

describe("SHO-351: the custom order refusals read right", () => {
  it("too soon names no items, and the custom-order choice names no count", () => {
    expect(SHOPS_ERROR_COPY.ready_date_too_soon).toBe("That date is too soon. Pick a later day.");
    expect(SHOPS_ERROR_COPY.invalid_custom_orders).toBe("Pick one of the choices for custom orders.");
    expect(enShopWords["she.ready_date_too_soon"]).toBe(SHOPS_ERROR_COPY.ready_date_too_soon);
    expect(enShopEdit["she.invalid_custom_orders"]).toBe(SHOPS_ERROR_COPY.invalid_custom_orders);
    expect(esShopWords["she.ready_date_too_soon"]).not.toMatch(/artículos/);
    expect(esShopEdit["she.invalid_custom_orders"]).not.toMatch(/tres/);
  });
});
