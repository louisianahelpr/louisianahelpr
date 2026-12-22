/**
 * SHO-213 (Shops deep audit 12-03): two order requests at once from the same buyer to the same seller (two tabs) each
 * inserted an awaiting_hold row (two payable pages), and the next request's UPDATE ... RETURNING ... INTO raised
 * "query returned more than one row". 20261216120900 restates the four requesters with a transaction advisory lock on
 * (buyer, seller) taken before the supersede, the same key in all four, and nothing else changed.
 *
 * Behaviour: src/test/pglite/shopsSameDayAfterClosing.pglite.mjs run with MIGRATION_PATH = its migration plus this
 * migration's shops_request_order (12 PASS, 2026-12-15): the locked body orders, supersedes and refuses as before in
 * real Postgres. PGlite is one connection, so the two-session wait itself is not shown there.
 *
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |   v_items := v_unit * p_quantity;\n  -- SHO-213 (deep audit 12-03): one buyer's requests to one seller run one at a time, so two tabs asking at the\n  -- same instant cannot each insert an unpaid order (two payable pages), and the next ask never meets two rows here\n  -- ("query returned more than one row"). The same key in all four requesters.\n  PERFORM pg_advisory_xact_lock(hashtextextended('shop_request:' \|\| v_uid::text \|\| ':' \|\| s.owner_id::text, 0)); |   v_items := v_unit * p_quantity;
 * @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql | ':' \|\| s.owner_id::text, 0));\n  UPDATE public.shop_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()\n   WHERE buyer_id = v_uid AND seller_id = s.owner_id AND status = 'awaiting_hold'\n  RETURNING stripe_checkout_session_id INTO v_old_session;\n  INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, ready_date, cancel_policy, note, | ':' \|\| v_uid::text, 0));\n  UPDATE public.shop_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()\n   WHERE buyer_id = v_uid AND seller_id = s.owner_id AND status = 'awaiting_hold'\n  RETURNING stripe_checkout_session_id INTO v_old_session;\n  INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, ready_date, cancel_policy, note,
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const MIG_DIR = join(process.cwd(), "supabase/migrations");
const DEFS = effectiveDefs(MIG_DIR);
const NEW = "20261216120900_shops_request_one_unpaid_order_per_pair.sql";
const FNS: Record<string, string> = {
  shops_request_order: "20261118055433_shops_same_day_after_closing.sql",
  shops_request_preorder: "20261108184654_shops_preorders.sql",
  shops_request_digital_order: "20261204084657_shops_orders_tab_name_in_notices.sql",
  shops_order_custom_quote: "20261206213618_shops_custom_price_ready_from.sql",
};
const LOCK = /PERFORM\s+pg_advisory_xact_lock\(hashtextextended\('shop_request:'\s*\|\|\s*v_uid::text\s*\|\|\s*':'\s*\|\|\s*s\.owner_id::text,\s*0\)\);/;
const SUPERSEDE = /UPDATE\s+public\.shop_orders\s+SET\s+status\s*=\s*'superseded'[\s\S]*?WHERE\s+buyer_id\s*=\s*v_uid\s+AND\s+seller_id\s*=\s*s\.owner_id\s+AND\s+status\s*=\s*'awaiting_hold'/;

/** The statement for `name` in one migration file (comments blanked, whitespace squeezed). */
function stmtIn(file: string, name: string): string {
  const sql = blankSqlComments(readFileSync(join(MIG_DIR, file), "utf8"));
  const start = sql.search(new RegExp(String.raw`CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.${name}\(`));
  expect(start, `${name} in ${file}`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf("$fn$;", sql.indexOf("$fn$", start) + 4);
  return sql.slice(start, end + 5).replace(/\s+/g, " ").trim();
}

describe("SHO-213: one unpaid Shops order per buyer and seller at a time", () => {
  it("reads the four requesters (floor)", () => {
    expect(Object.keys(FNS).filter((n) => DEFS.has(n))).toHaveLength(4);
  });

  it.each(Object.keys(FNS))("%s: the newest body takes the (buyer, seller) lock before the supersede", (name) => {
    const def = DEFS.get(name);
    // (train) shops_order_custom_quote is restated later by SHO-335 (20261217022201), which carries this lock too.
    // SHO-070 (20261222200306) restates every requester home food can come through; each keeps this lock.
    expect(def?.file).toBe(name === "shops_request_digital_order" ? NEW : "20261222200306_sho070_home_food_waits_for_the_year.sql");
    const body = blankSqlComments(def?.stmt ?? "");
    const lock = body.search(LOCK);
    expect(lock).toBeGreaterThan(0);
    expect(body.search(SUPERSEDE)).toBeGreaterThan(lock);
  });

  it.each(Object.entries(FNS))("%s: nothing else changed from %s", (name, prev) => {
    const now = stmtIn(NEW, name).replace(/ PERFORM pg_advisory_xact_lock\(hashtextextended\('shop_request:' \|\| v_uid::text \|\| ':' \|\| s\.owner_id::text, 0\)\);/, "");
    expect(now).toBe(stmtIn(prev, name));
  });

  it("grants stay as they were: no anon, no PUBLIC", () => {
    const sql = readFileSync(join(MIG_DIR, NEW), "utf8");
    for (const name of Object.keys(FNS)) {
      expect(sql).toMatch(new RegExp(String.raw`REVOKE ALL ON FUNCTION public\.${name}\([^)]*\) FROM PUBLIC, anon;`));
      expect(sql).toMatch(new RegExp(String.raw`GRANT EXECUTE ON FUNCTION public\.${name}\([^)]*\) TO authenticated, service_role;`));
    }
  });
});
