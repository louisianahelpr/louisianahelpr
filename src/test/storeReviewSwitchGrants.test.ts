/**
 * SHO-508 (Shops deep audit 12-03; owner 12-03 #3 A): the Apple reviewer (store_review_accounts) could never be shown
 * a 'testers' switch, so Shops could not be described to App Review before it opens on the website. Migration
 * 20261215232433 adds store_review_switch_grants and admin_set_store_review_grant: a reviewer sees a testers switch
 * only when its key is granted; every other account keeps the testers rule exactly.
 *
 * Behaviour on a real Postgres: src/test/pglite/storeReviewSwitchGrants.pglite.mjs (31 PASS, migration applied 3x;
 * NEW_MIGRATION=skip and PLANT=grant_any|no_admin|off_opens each go RED). This guard reads the NEWEST effective
 * definitions, so a later restatement of feature_enabled_for_user that drops the per-key grant fails here.
 *
 * @mutate supabase/migrations/20261215232433_store_review_switch_grants.sql | THEN EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = s.key) | THEN true
 * @mutate supabase/migrations/20261215232433_store_review_switch_grants.sql |   IF v_admin IS NULL OR NOT COALESCE(public.has_role(v_admin, 'admin'::public.app_role), false) THEN |   IF false THEN
 * @mutate supabase/migrations/20261215232433_store_review_switch_grants.sql |     INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)\n    VALUES (v_admin, 'set_store_review_grant' |     PERFORM (v_admin, 'set_store_review_grant'
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";

const DIR = join(process.cwd(), "supabase", "migrations");
const defs = effectiveDefs(DIR);
const body = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("SHO-508: a testers switch reaches App Review only when granted", () => {
  it("feature_enabled_for_user gives a store review account a testers switch only for a granted key", () => {
    expect(defs.size).toBeGreaterThan(500);
    const fn = body("feature_enabled_for_user");
    expect(fn).toContain("WHEN EXISTS (SELECT 1 FROM public.store_review_accounts r WHERE r.user_id = p_user_id) THEN EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = s.key)");
    // Everyone else keeps the testers rule: admin, test account, or the switch's member list.
    expect(fn).toMatch(/ELSE COALESCE\(public\.has_role\(p_user_id, 'admin'::app_role\), false\) OR EXISTS \(SELECT 1 FROM public\.test_accounts t WHERE t\.user_id = p_user_id\) OR EXISTS \(SELECT 1 FROM public\.feature_switch_members m WHERE m\.key = s\.key AND m\.user_id = p_user_id\)/);
    // The grant lives only in the testers branch: 'off' (ELSE false) never reads it.
    expect(fn.match(/store_review_switch_grants/g)?.length).toBe(1);
    expect(fn).toContain("ELSE false END");
  });

  it("only an admin writes a grant, and each change is audited", () => {
    const fn = body("admin_set_store_review_grant");
    expect(fn).toContain("IF v_admin IS NULL OR NOT COALESCE(public.has_role(v_admin, 'admin'::public.app_role), false) THEN RAISE EXCEPTION 'not_admin'");
    expect(fn).toContain("INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details) VALUES (v_admin, 'set_store_review_grant'");
  });

  it("no client role can read or write the grants table, and anon cannot call the admin function", () => {
    const files = migrationFiles(DIR).filter((f) => /store_review_switch_grants/.test(readFileSync(join(DIR, f), "utf8")));
    expect(files.length).toBeGreaterThan(0);
    // Any migration may be newest (a later one can only index the table), so read them all.
    const sql = files.map((f) => blankSqlComments(readFileSync(join(DIR, f), "utf8")).replace(/\s+/g, " ")).join(" ");
    expect(sql).toContain("REVOKE ALL ON TABLE public.store_review_switch_grants FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.admin_set_store_review_grant(text, boolean) FROM PUBLIC, anon;");
    expect(sql).not.toMatch(/GRANT [^;]*ON TABLE public\.store_review_switch_grants TO [^;]*\b(anon|authenticated)\b/);
  });
});
