/**
 * DEC-586 part 2 (Declutter deep audit 12-03): the admin screens' own test filters (seedRows.ts fetchSeedUserIds /
 * withoutTestPeople, the rail badges, and the Reports hydration) read profiles.is_seed only, while the admin alerts use
 * is_test_subject (also test_accounts rows and fixture emails). They now ask admin_test_user_ids, an admin-only RPC
 * over is_test_subject. Behaviour on a real database: src/test/pglite/dec586AdminTestUserIds.pglite.mjs (3x;
 * NEW_MIGRATION=skip red). fetchSeedUserIds behaviour: src/components/admin/seedRows.test.ts.
 *
 * @mutate supabase/migrations/20261215194754_dec586_admin_test_user_ids.sql |    WHERE public.is_test_subject(u.id); |    WHERE public.is_test_member(u.id);
 * @mutate supabase/migrations/20261215194754_dec586_admin_test_user_ids.sql |   IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN | IF false THEN
 * @mutate src/components/admin/adminReports/fetchReports.ts |       for (const id of await fetchSeedUserIds(userIds)) seedIds.add(id); |       void fetchSeedUserIds;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(process.cwd());
const MIG = resolve(ROOT, "supabase/migrations");
const FILE = "20261215194754_dec586_admin_test_user_ids.sql";
const DEFS = effectiveDefs(MIG);
const src = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8")).replace(/\s+/g, " ");

describe("DEC-586: the admin screens' test filters use the alerts' test-account rule", () => {
  it("admin_test_user_ids is admin-only and answers by is_test_subject", () => {
    expect(DEFS.get("admin_test_user_ids")?.file).toBe(FILE);
    const body = blankSqlComments(DEFS.get("admin_test_user_ids")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body).toContain("IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN RAISE EXCEPTION 'not_admin'");
    expect(body).toContain("WHERE public.is_test_subject(u.id);");
    const file = blankSqlComments(readFileSync(resolve(MIG, FILE), "utf8")).replace(/\s+/g, " ");
    expect(file).toContain("REVOKE ALL ON FUNCTION public.admin_test_user_ids(uuid[]) FROM PUBLIC, anon;");
  });

  it("fetchSeedUserIds asks it, and the Reports hydration adds its answer to the test set", () => {
    expect(src("src/components/admin/seedRows.ts")).toContain('await supabase.rpc("admin_test_user_ids", { p_user_ids: ids })');
    const reports = src("src/components/admin/adminReports/fetchReports.ts");
    expect(reports).toContain("for (const id of await fetchSeedUserIds(userIds)) seedIds.add(id);");
  });
});
