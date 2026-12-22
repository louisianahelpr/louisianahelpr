/**
 * Shops deep audit 12-03, SHO-159 (lane ml-sho-04): a member and a shop owner who blocked each other read
 * each other's shop as not found, in all four reads that relied on shop_visible_to alone (Declutter's rule). Unfollow
 * stays open. Behaviour: src/test/pglite/shopsBlockedReadsNotFound.pglite.mjs (ALL PASS; 4 FAIL with NEW_MIGRATION=skip).
 * The member page already shows its "Shop not found" card for shop_not_found (SHO-157,
 * src/components/shops/shopsAuditMl1215Member.test.tsx).
 *
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql |   IF COALESCE(public.are_users_blocked(v_uid, (SELECT s.owner_id FROM public.shops s WHERE s.id = p_shop_id)), false) THEN\n    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';\n  END IF;\n  SELECT * INTO v_s | IF false THEN\n    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';\n  END IF;\n  SELECT * INTO v_s
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
const BLOCK = /IF COALESCE\(public\.are_users_blocked\(v_uid, \(SELECT s\.owner_id FROM public\.shops s WHERE s\.id = p_shop_id\)\), false\) THEN\s+RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';/;

describe("SHO-159: blocked reads as not found on the shop page", () => {
  it("reads four functions", () => {
    expect(defs.size).toBeGreaterThan(100);
  });
  it.each(["shops_get_shop", "shops_shop_items", "shops_shop_reviews", "shops_set_follow"])("%s's newest body refuses across a block, right after its visibility check", (fn) => {
    const sql = blankSqlComments(defs.get(fn)?.stmt ?? "");
    expect(sql, fn).toMatch(BLOCK);
    expect(sql.indexOf("public.shop_visible_to(p_shop_id, v_uid)"), fn).toBeLessThan(sql.search(BLOCK));
  });
  it("unfollow still comes before any visibility or block check", () => {
    const sql = blankSqlComments(defs.get("shops_set_follow")?.stmt ?? "");
    expect(sql.indexOf("DELETE FROM public.shop_follows")).toBeLessThan(sql.search(BLOCK));
  });
});
