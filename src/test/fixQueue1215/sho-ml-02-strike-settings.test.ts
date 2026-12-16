/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15). SHO-090 server half: at 3 Shops strikes every setting was refused, so
 * an owner could not even fix the pickup address of accepted orders. Five settings now use a check without the strike
 * block; everything else still uses shops_assert_owner_eligible. Behaviour: src/test/pglite/shopsSettingsAtStrikeLimit
 * .pglite.mjs (ALL PASS; NEW_MIGRATION=skip 7 failed; planted defect 2 failed).
 *
 * @mutate supabase/migrations/20261215194800_shops_settings_open_at_strike_limit.sql |   -- No strike check: a shop at its strike limit can still change settings that start nothing new (SHO-090).\n |   IF public.shop_active_strike_count(v_uid) >= 3 THEN RAISE EXCEPTION 'shop_strikes_blocked'; END IF;\n
 * @mutate supabase/migrations/20261215194800_shops_settings_open_at_strike_limit.sql | REVOKE ALL ON FUNCTION public.shops_assert_owner_settings_eligible() FROM PUBLIC, anon, authenticated; | REVOKE ALL ON FUNCTION public.shops_assert_owner_settings_eligible() FROM PUBLIC, anon;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SQL = readFileSync("supabase/migrations/20261215194800_shops_settings_open_at_strike_limit.sql", "utf8");
const code = SQL.replace(/--[^\n]*/g, "");
const fnBody = (fn: string) => {
  const at = code.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  return code.slice(at, code.indexOf("$f", code.indexOf("AS $f", at) + 5));
};

describe("SHO-090: settings stay open at the strike limit; nothing else does", () => {
  it("the settings check keeps sign-in, ban and 18+, and drops only the strike block", () => {
    const b = fnBody("shops_assert_owner_settings_eligible");
    expect(b).toContain("RAISE EXCEPTION 'not_authenticated'");
    expect(b).toContain("RAISE EXCEPTION 'account_restricted'");
    expect(b).toContain("RAISE EXCEPTION 'under_18'");
    expect(b).not.toContain("shop_active_strike_count");
    expect(code).toContain("REVOKE ALL ON FUNCTION public.shops_assert_owner_settings_eligible() FROM PUBLIC, anon, authenticated;");
  });
  it("exactly the five named settings use it", () => {
    for (const fn of ["shops_set_cancel_policy", "shops_set_ready_tap_cancel", "shops_set_handover_mode", "shops_set_daily_order_cap", "shops_save_my_pickup_address"]) {
      expect(fnBody(fn), fn).toContain("v_uid := public.shops_assert_owner_settings_eligible();");
    }
    expect(code.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(6);
    expect(code).not.toContain("shops_assert_owner_eligible()");
  });
});
