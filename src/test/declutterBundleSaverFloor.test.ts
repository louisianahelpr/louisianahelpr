/**
 * DEC-080 (owner Q2 pick A, 2026-12-15): every bundle read uses the saver floor (a lowest the seller never chose reads
 * as none), so the discount takes money off and Browse's "Bundle deal" chip shows only where it does. Reads the
 * definitions the migrations leave (effectiveDefs, comments blanked). Behaviour:
 * src/test/pglite/declutterBundleSaverFloor.pglite.mjs (red on the previous definitions).
 *
 * @mutate supabase/migrations/20261215200747_declutter_bundle_discount_follows_saver_floor.sql |            public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct) AS floor |            p.floor_price_cents AS floor
 * @mutate supabase/migrations/20261215200747_declutter_bundle_discount_follows_saver_floor.sql |   RETURN COALESCE((\n    SELECT array_agg(DISTINCT r.seller_id ORDER BY r.seller_id)\n      FROM public.declutter_bundle_rules r\n     WHERE r.seller_id = ANY (p_seller_ids)\n       AND EXISTS ( |   RETURN COALESCE((\n    SELECT array_agg(DISTINCT r.seller_id ORDER BY r.seller_id)\n      FROM public.declutter_bundle_rules r\n     WHERE r.seller_id = ANY (p_seller_ids)\n       AND true OR EXISTS (
 */
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
const SAVER = "public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct)";

describe("DEC-080 the bundle discount follows the seller's own floor rule", () => {
  const targets = flat("declutter_bundle_targets");
  const applies = flat("declutter_bundle_applies");
  const sellers = flat("declutter_bundle_sellers");
  const coverage = flat("declutter_bundle_coverage");

  it("inventory floor: all four definitions are read", () => {
    for (const b of [targets, applies, sellers, coverage]) expect(b.length).toBeGreaterThan(300);
  });

  it("checkout's line prices, the item page and the seller's count all use the saver floor", () => {
    expect(targets).toContain(`${SAVER} AS floor`);
    expect(targets).not.toMatch(/p\.floor_price_cents AS floor/);
    expect(applies).toContain(`i.current_price_cents > GREATEST(100, COALESCE(${SAVER}, 100))`);
    expect(coverage).toContain(`i.current_price_cents > GREATEST(100, COALESCE(${SAVER}, 100))`);
  });

  it("Browse lists a seller only with a live listing the discount can lower", () => {
    expect(sellers).toMatch(/WHERE r\.seller_id = ANY \(p_seller_ids\) AND EXISTS \( SELECT 1 FROM public\.declutter_items i .* i\.status = 'live' .* i\.current_price_cents > GREATEST\(100, COALESCE\(public\.declutter_saver_floor/);
  });
});
