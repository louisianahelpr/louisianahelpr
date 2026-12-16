/**
 * SHO-366 (fix queue 12-15, Shops audit 12-03): removing all options leaves the item on its rolled-up price (the
 * lowest active combination's) and stock (their sum, or none when any is made to order): shop_items_variant_rollup
 * returns early once option_names is empty. The confirm said only "The item goes back to one price", so a $20 candle
 * with Small $12 / Large $25 quietly became $12. The confirm now names the price and stock it keeps.
 * Not done here: storing a base price to restore (a migration on the rollup); this only makes the result plain.
 *
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |   const priceCents = Math.min(...active.map((v) => v.price_cents)); |   const priceCents = active[0].price_cents;
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |         description={clearKeeps\n |         description={null\n
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { keptAfterClear } from "@/components/shops/ShopItemOptionsEditor";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";

const v = (price: number, stock: number | null, active = true) => ({ id: `${price}-${stock}`, values: ["x"], price_cents: price, stock_count: stock, active });

describe("SHO-366: the remove-all confirm names what the item keeps", () => {
  it("the lowest active price and the summed stock, as the rollup set them", () => {
    expect(keptAfterClear({ item_id: "i", option_names: ["Size"], variants: [v(2500, 2), v(1200, 3), v(800, 9, false)] }))
      .toEqual({ priceCents: 1200, stock: 5 });
    expect(keptAfterClear({ item_id: "i", option_names: ["Size"], variants: [v(2500, 2), v(1200, null)] }))
      .toEqual({ priceCents: 1200, stock: null });
    expect(keptAfterClear(undefined)).toBeNull();
  });

  it("the confirm uses it, in both languages", () => {
    const src = readFileSync(resolve(__dirname, "../components/shops/ShopItemOptionsEditor.tsx"), "utf8");
    expect(src).toContain("const clearKeeps = keptAfterClear(initial);");
    expect(src).toContain('wordInLang("sed.io.confirmKeeps"');
    expect(enShopEdit["sed.io.confirmKeeps"]).toContain("{price}");
    expect(esShopEdit["sed.io.confirmKeeps"]).toContain("{price}");
    expect(esShopEdit["sed.io.confirmKeepsMade"]).toContain("{price}");
  });
});
