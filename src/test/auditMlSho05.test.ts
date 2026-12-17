/**
 * Shops deep audit lane sho-05 (20261217021244): the SQL side is proven by src/test/pglite/auditMlSho05.pglite.mjs.
 * Here: the new price notice reads in Spanish (SHO-348), and the migration keeps its pieces.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { noticeInSpanish } from "../../supabase/functions/_shared/noticeEs";

const MIG = readFileSync("supabase/migrations/20261217021244_shops_audit_ml_sho05.sql", "utf8");

describe("Shops audit lane sho-05", () => {
  it("SHO-348: the price notice says when it ends, in Spanish too", () => {
    expect(noticeInSpanish("Bayou Cakes sent a price of $40.00 for your custom order, ready from December 18. Order it by December 23 at 3:10 PM in Shops > Orders."))
      .toBe("Bayou Cakes le mandó un precio de $40.00 por su pedido personalizado, listo desde el 18 de diciembre. Pídalo antes del 23 de diciembre a las 3:10 PM en Tiendas > Pedidos.");
    expect(noticeInSpanish("Bayou Cakes sent a price of $40.00 for your custom order. Order it by January 2 at 11:05 AM in Shops > Orders."))
      .toBe("Bayou Cakes le mandó un precio de $40.00 por su pedido personalizado. Pídalo antes del 2 de enero a las 11:05 AM en Tiendas > Pedidos.");
    expect(MIG).not.toMatch(/It stands for 7 days\.', s\.name/);
  });
  it("SHO-340: one unpaid order per buyer and shop", () => {
    expect(MIG).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS shop_orders_one_awaiting_hold_per_pair\s+ON public\.shop_orders \(buyer_id, seller_id\) WHERE status = 'awaiting_hold';/);
  });
  it("SHO-366: clearing options brings back the item's own price (proof: auditMlSho05.pglite.mjs), and the dialog says so", () => {
    expect(MIG).toContain("NEW.price_cents := COALESCE(NEW.base_price_cents, NEW.price_cents);");
    const ui = readFileSync("src/components/shops/ShopItemOptionsEditor.tsx", "utf8");
    expect(ui).toContain("The item goes back to the price it had before you added options.");
  });
});
