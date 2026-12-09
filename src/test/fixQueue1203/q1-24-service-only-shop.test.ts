/**
 * Fix queue 12-03, packet Q1-24, SHO-353 follow-up: a shop whose items are all done at the buyer's place (lawn care,
 * plumbing, a DJ) needs no pickup address. Before, trg_shop_orders_need_pickup_address (BEFORE INSERT on shop_orders,
 * before the lines exist), shop_takes_orders and shop-checkout all refused it with pickup_address_missing.
 *   - SQL (20261209051000): the trigger is a deferred constraint trigger and passes an order whose every line is
 *     at_buyer; shop_takes_orders is true for a shop whose live items are all at-home services. PGlite:
 *     src/test/pglite/shopsServiceOnlyNoPickupAddress.pglite.mjs (applied 3x: 17 PASS; NEW_MIGRATION=skip: 7 FAIL).
 *   - shop-checkout reads the at-home items before the pickup address and lets an at-home order go on without one
 *     (taxed at the service address); behaviour in src/test/edge/shop-checkout.test.ts ("SHO-353: ...").
 *
 * @mutate supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql |                       WHERE l.order_id = NEW.id AND NOT COALESCE(l.at_buyer, false)) THEN |                       WHERE l.order_id = NEW.id) THEN
 * @mutate supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql |                              AND NOT (i.kind = 'service' AND COALESCE(i.at_buyer, false)))); |                              AND NOT (i.kind = 'service'))));
 * @mutate supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql |   DEFERRABLE INITIALLY DEFERRED\n |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { latestFunctionDefs } from "@/test/helpers/rpcErrorInventory";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const ROOT = resolve(import.meta.dirname, "../../..");
const MIG = resolve(ROOT, "supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql");
const defs = latestFunctionDefs(resolve(ROOT, "supabase/migrations"));
const body = (fn: string) => blankSqlComments(defs.get(fn)?.body ?? "").replace(/\s+/g, " ");
const EDGE = blankComments(readFileSync(resolve(ROOT, "supabase/functions/shop-checkout/index.ts"), "utf8"));

describe("SHO-353: a service-only shop needs no pickup address", () => {
  it("SHO-353: reads the newest definitions (floors)", () => {
    expect(defs.get("shop_orders_need_pickup_address")?.file).toMatch(/20261209051000/);
    expect(defs.get("shop_takes_orders")?.file).toMatch(/20261209051000/);
    expect(body("shop_orders_need_pickup_address").length).toBeGreaterThan(200);
  });

  it("SHO-353: the order trigger passes only when every line is at the buyer's place, and still refuses otherwise", () => {
    const b = body("shop_orders_need_pickup_address");
    expect(b).toMatch(/EXISTS \(SELECT 1 FROM public\.shop_pickup_addresses a WHERE a\.shop_id = NEW\.shop_id\)/);
    expect(b).toMatch(/EXISTS \(SELECT 1 FROM public\.shop_order_lines l WHERE l\.order_id = NEW\.id\) AND NOT EXISTS \(SELECT 1 FROM public\.shop_order_lines l WHERE l\.order_id = NEW\.id AND NOT COALESCE\(l\.at_buyer, false\)\)/);
    expect(b).toMatch(/RAISE EXCEPTION 'pickup_address_missing' USING ERRCODE = '55000'/);
    const sql = blankSqlComments(readFileSync(MIG, "utf8")).replace(/\s+/g, " ");
    expect(sql).toMatch(/CREATE CONSTRAINT TRIGGER trg_shop_orders_need_pickup_address AFTER INSERT ON public\.shop_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.shop_orders_need_pickup_address\(\) FROM PUBLIC, anon, authenticated/);
  });

  it("SHO-353: shop_takes_orders says yes for a shop whose live items are all at-home services", () => {
    const b = body("shop_takes_orders");
    expect(b).toMatch(/AND NOT \(i\.kind = 'service' AND COALESCE\(i\.at_buyer, false\)\)/);
    expect(b).toMatch(/i\.status = 'live'/);
  });

  it("SHO-353: shop-checkout reads the at-home items before the pickup address and lets an at-home order go on", () => {
    const at = EDGE.indexOf("atHomeAsked = ((atRows");
    const pickup = EDGE.indexOf("const addr = await pickupTaxAddress(admin, shopId);");
    expect(at).toBeGreaterThan(0);
    expect(pickup).toBeGreaterThan(at);
    expect(EDGE).toMatch(/if \(addr === "missing"\) \{\s*if \(!atHomeAsked\) return json\(\{ error: "pickup_address_missing" \}, 409\);/);
    expect(EDGE).toMatch(/if \(!calcAddress\) \{\s*await closeFrozen\("the shop has no pickup address"\);\s*return json\(\{ error: "pickup_address_missing" \}, 409\);/);
  });
});
