/**
 * Owner 12-10: "on my helpr account all my sold things should show on my profile." The profile's "Sold" grid
 * (declutter_seller_sold_items, 20261210211744) lists the seller's Declutter sales AND the items they marked sold
 * elsewhere; "N sold" (declutter_seller_sold_count) counts the same rows. Here, on the NEWEST definitions (comments
 * blanked):
 *   1. the count counts sold-elsewhere items too;
 *   2. the list uses the count's gates and both of the count's WHERE clauses, word for word, so the two can't drift;
 *   3. the list returns only public-safe columns: no buyer, order, address or amount paid; the price is the listed one;
 *   4. the list is behind the switch, signed-in only (REVOKE ... FROM PUBLIC, anon), and capped.
 * Behaviour in real Postgres (both kinds shown, count == list, nothing private, blocks/bans/test data out):
 * src/test/pglite/declutterSoldItemsOnProfile.pglite.mjs (RED with NEW_MIGRATION=skip, GREEN applied 3x).
 * UI: src/components/declutter/declutterProfileSection.test.tsx ("owner 12-10: the Sold grid").
 */
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |        + (SELECT count(*)::integer |        - (SELECT count(*)::integer
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |           WHERE i.seller_id = p_seller_id AND i.status = 'sold_elsewhere' AND i.current_price_cents > 0\n             AND i.is_seed IS NOT TRUE\n             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL\n                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))\n      ) s |           WHERE i.seller_id = p_seller_id AND i.status = 'sold_elsewhere'\n             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL\n                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))\n      ) s
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |         SELECT COALESCE(c.item_id, c.id) AS item_id, COALESCE(i.title, c.item_title) AS title, | SELECT COALESCE(c.item_id, c.id) AS item_id, o.buyer_id::text AS title,
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |                COALESCE(i.current_price_cents, c.list_price_cents) AS price_cents, |                c.price_cents AS price_cents,
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql | REVOKE ALL ON FUNCTION public.declutter_seller_sold_items(uuid, integer) FROM PUBLIC, anon; | REVOKE ALL ON FUNCTION public.declutter_seller_sold_items(uuid, integer) FROM PUBLIC;
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |      LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200); |      LIMIT p_limit;
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |                  WHERE (b.blocker_id = v_uid AND b.blocked_id = p_seller_id)\n                    OR (b.blocker_id = p_seller_id AND b.blocked_id = v_uid)) THEN\n    RETURN;\n | WHERE false) THEN\n    RETURN;\n
// @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql |   v_dc_sold := coalesce(v_dc_sold, 0) + (SELECT count(*)::integer | v_dc_sold := coalesce(v_dc_sold, 0) + 0 * (SELECT count(*)::integer
// @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql |              AND i.seller_id = v_p.user_id AND i.status = 'sold_elsewhere' AND i.current_price_cents > 0\n             AND i.is_seed IS NOT TRUE | AND i.seller_id = v_p.user_id AND i.status = 'sold_elsewhere'
// @mutate supabase/migrations/20261210211744_declutter_sold_items_on_profile.sql |              AND i.is_seed IS NOT TRUE\n             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL\n                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))\n      ) s |              AND i.is_seed IS NOT TRUE\n      ) s
// @mutate supabase/migrations/20261210225145_declutter_sold_elsewhere_keeps_photos_u_sold_count.sql |              AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL\n                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))\n             AND NOT EXISTS ( |              AND NOT EXISTS (
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const DIR = resolve(__dirname, "../../supabase/migrations");
const DEFS = effectiveDefs(DIR);
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const count = flat("declutter_seller_sold_count");
const list = flat("declutter_seller_sold_items");

/** Every grant/revoke statement on the list, newest file last (comments blanked). */
const grants = migrationFiles(DIR).flatMap((f) =>
  (blankSqlComments(readFileSync(resolve(DIR, f), "utf8")).match(/(?:REVOKE|GRANT)[^;]*FUNCTION public\.declutter_seller_sold_items\([^)]*\)[^;]*;/gi) ?? [])
    .map((s) => s.replace(/\s+/g, " ")));

/** The count's two WHERE clauses: Declutter sales (from WHERE to the closing refund check) and sold elsewhere. */
const SALES_CLAUSE = /WHERE o\.seller_id = p_seller_id AND o\.status = 'handed_over' AND c\.price_cents > 0 .*?>= public\.declutter_full_refund_cents\(o\.id\)\)/;
const ELSEWHERE_CLAUSE = /WHERE i\.seller_id = p_seller_id AND i\.status = 'sold_elsewhere' AND i\.current_price_cents > 0 AND i\.is_seed IS NOT TRUE AND NOT EXISTS \(SELECT 1 FROM public\.declutter_item_private pv WHERE pv\.item_id = i\.id AND pv\.ai_flag_reason IS NOT NULL AND \(i\.admin_approved_at IS NULL OR pv\.ai_checked_at IS NULL OR i\.admin_approved_at < pv\.ai_checked_at\)\)/;
/** The count's gates (test seller, ban/suspension/under 13, block), as one span from the seed check to the block check. */
const GATES = /AND public\.seed_hidden_for\(v_uid\) THEN RETURN;? ?0?;? END IF; IF NOT EXISTS \(SELECT 1 FROM public\.profiles p .*?\(b\.blocker_id = p_seller_id AND b\.blocked_id = v_uid\)\) THEN/;

describe("owner 12-10: the profile's Sold grid and N sold are the same rows", () => {
  it("reads both newest definitions (floor)", () => {
    expect(count.length).toBeGreaterThan(1200);
    expect(list.length).toBeGreaterThan(1500);
    expect(grants.length).toBeGreaterThan(1);
  });

  it("N sold counts the Declutter sales plus the items marked sold elsewhere", () => {
    expect(count).toMatch(/\+ \(SELECT count\(\*\)::integer FROM public\.declutter_items i WHERE i\.seller_id = p_seller_id AND i\.status = 'sold_elsewhere'/);
  });

  it("the list uses the count's gates and both WHERE clauses word for word", () => {
    const sales = SALES_CLAUSE.exec(count)?.[0];
    const elsewhere = ELSEWHERE_CLAUSE.exec(count)?.[0];
    expect(sales?.length ?? 0).toBeGreaterThan(300);
    expect(elsewhere).toBeTruthy();
    expect(list).toContain(sales!);
    expect(list).toContain(elsewhere!);
    expect(list).toMatch(/UNION ALL SELECT i\.id, i\.title, i\.current_price_cents, i\.updated_at FROM public\.declutter_items i/);
    // The gates: the same span in both, with only "RETURN 0" (count) vs "RETURN" (list).
    const norm = (s: string) => s.replace(/RETURN 0;/g, "RETURN;");
    const gCount = GATES.exec(norm(count))?.[0];
    expect(gCount?.length ?? 0).toBeGreaterThan(400);
    expect(norm(list)).toContain(gCount!);
  });

  it("the list returns only public-safe columns, and the listed price", () => {
    expect(list).toContain("RETURNS TABLE (item_id uuid, title text, price_cents integer, sold_at timestamptz, cover_path text)");
    expect(list).toContain("SELECT COALESCE(c.item_id, c.id) AS item_id, COALESCE(i.title, c.item_title) AS title, COALESCE(i.current_price_cents, c.list_price_cents) AS price_cents, COALESCE(o.handed_over_at, o.closed_at, o.created_at) AS sold_at");
    // Nothing private is selected into a row (the WHERE clauses may read buyer_id to leave test buyers out).
    const selects = list.split(/\bWHERE\b/)[0] + " " + [...list.matchAll(/SELECT ([^;]*?) FROM/g)].map((m) => m[1]).join(" ");
    for (const bad of ["buyer_id AS", "o.buyer_id,", "total_cents", "items_cents", "pickup_address", "pickup_lat", "c.price_cents AS", "full_name"]) {
      expect(selects, bad).not.toContain(bad);
    }
  });

  // Lead 12-10: /u/<handle> shows the same "N sold" as /user/:id. public_profile_by_handle can't call the count (guests
  // read /u; the count needs a signed-in caller), so its clauses are held to the count's text here.
  it("/u's N sold (public_profile_by_handle) counts the same rows as declutter_seller_sold_count", () => {
    const u = flat("public_profile_by_handle");
    expect(u.length).toBeGreaterThan(5000);
    const elsewhere = ELSEWHERE_CLAUSE.exec(count)?.[0] ?? "";
    expect(elsewhere.length).toBeGreaterThan(50);
    const asU = elsewhere.replace("WHERE i.seller_id = p_seller_id AND", "WHERE v_declutter AND i.seller_id = v_p.user_id AND");
    expect(u).toContain(`v_dc_sold := coalesce(v_dc_sold, 0) + (SELECT count(*)::integer FROM public.declutter_items i ${asU}`);
    for (const clause of ["AND o.status = 'handed_over' AND c.price_cents > 0", "AND o.is_seed IS NOT TRUE", "AND o.buyer_id IS NOT NULL",
      "AND NOT public.is_test_member(o.buyer_id)", "AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)",
      "rr.status = 'agreed' AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)"]) {
      expect(count, clause).toContain(clause.replace(/^AND o\.status/, "o.status"));
      expect(u, clause).toContain(clause);
    }
  });

  it("behind the switch, signed-in only, and capped at 200 rows", () => {
    expect(list).toMatch(/BEGIN PERFORM public\.require_feature\('declutter'\);/);
    expect(list).toContain("RAISE EXCEPTION 'not_authenticated'");
    expect(list).toContain("SET search_path TO 'public', 'pg_temp'");
    expect(list).toContain("LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200);");
    const revokes = grants.filter((g) => /^REVOKE/i.test(g));
    const last = revokes[revokes.length - 1] ?? "";
    expect(last).toMatch(/FROM PUBLIC, anon;$/);
    expect(grants.some((g) => /^GRANT .* TO .*\banon\b/i.test(g))).toBe(false);
  });
});
