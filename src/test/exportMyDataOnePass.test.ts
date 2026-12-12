/**
 * Q2805: "Download my data" builds its document in one pass.
 *
 * export_my_data used `v_out := v_out || jsonb_build_object('<section>', (...))` 200 times; jsonb `||` copies the whole
 * growing document each time, so the poster test account's 10 MB export took 13.5-14.8 s on prod (2026-11-29), with
 * the section queries themselves at 0.5 s. The stopgap was a 60 s statement_timeout (20261115014233, once guarded by
 * exportMyDataKeepsItsTimeout.test.ts). 20261130033223 gathers the sections in a jsonb[] (`v_out := v_out || v_t;
 * v_t := jsonb_build_object(...)`, an in-place append) and merges once: 607 ms, the same document (measured on prod
 * in pg_temp, jsonb-equal), and the timeout is gone.
 *
 * This guard reads the NEWEST definition (effectiveDefs: every migration in order, any dollar tag, comments blanked)
 * and fails if any section is written the copying way again, if v_out stops being an array, or if the timeout comes
 * back to hide a slow export. A new section copies the one-pass line.
 *
 * @mutate supabase/migrations/20261212132303_export_my_data_referral_credit_removals.sql |   v_out := v_out \|\| v_t; v_t := jsonb_build_object('app_installs', |   v_out := v_out \|\| jsonb_build_object('app_installs',
 * @mutate supabase/migrations/20261212132303_export_my_data_referral_credit_removals.sql |   v_out   jsonb[] := '{}'::jsonb[]; |   v_out   jsonb := '{}'::jsonb;
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const MIG = join(__dirname, "..", "..", "supabase", "migrations");
const COPYING = /\bv_out\s*:=\s*v_out\s*\|\|\s*jsonb_build_object\s*\(/g;
const ONE_PASS = /\bv_out\s*:=\s*v_out\s*\|\|\s*v_t\s*;\s*v_t\s*:=\s*jsonb_build_object\s*\(\s*'/g;

/** What is wrong with an export_my_data statement, or [] when it builds in one pass. */
export function onePassProblems(stmt: string): string[] {
  const code = blankSqlComments(stmt);
  const header = code.slice(0, /\bAS\s+\$[A-Za-z_]*\$/i.exec(code)?.index ?? code.length);
  const problems: string[] = [];
  const copying = code.match(COPYING)?.length ?? 0;
  if (copying > 0) problems.push(`${copying} section(s) copy the whole document (v_out := v_out || jsonb_build_object(...))`);
  if (!/\bv_out\s+jsonb\[\]/i.test(code)) problems.push("v_out is not a jsonb[] accumulator");
  if (/\bSET\s+statement_timeout\b/i.test(header)) problems.push("a statement_timeout is back on the function (Q2805 removed it)");
  return problems;
}

describe("Q2805: export_my_data builds its document in one pass", () => {
  const def = effectiveDefs(MIG).get("export_my_data");

  it("the newest definition is the one-pass shape, every section", () => {
    expect(def, "export_my_data is defined by the migrations").toBeTruthy();
    const stmt = def?.stmt ?? "";
    // Inventory floor: 200 sections on 2026-11-29.
    expect(blankSqlComments(stmt).match(ONE_PASS)?.length ?? 0).toBeGreaterThan(190);
    expect(onePassProblems(stmt), `newest in ${def?.file}`).toEqual([]);
  });

  it("can fail: the copying shape, a plain jsonb v_out, and the timeout are each caught", () => {
    const body = (decl: string, section: string, set = "") => `CREATE OR REPLACE FUNCTION public.export_my_data(p_user_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' ${set}
AS $function$ DECLARE ${decl} v_t jsonb; BEGIN ${section} RETURN NULL; END $function$;`;
    const good = body("v_out jsonb[] := '{}';", "v_out := v_out || v_t; v_t := jsonb_build_object('a', 1);");
    expect(onePassProblems(good)).toEqual([]);
    expect(onePassProblems(body("v_out jsonb[] := '{}';", "v_out := v_out || jsonb_build_object('a', 1);"))).toHaveLength(1);
    expect(onePassProblems(body("v_out jsonb;", "v_out := v_out || v_t; v_t := jsonb_build_object('a', 1);"))).toHaveLength(1);
    expect(onePassProblems(body("v_out jsonb[] := '{}';", "v_out := v_out || v_t; v_t := jsonb_build_object('a', 1);", "SET statement_timeout TO '60s'"))).toHaveLength(1);
    // A comment that mentions the old shape is not code.
    expect(onePassProblems(body("v_out jsonb[] := '{}';", "-- was v_out := v_out || jsonb_build_object('a', 1);\n v_out := v_out || v_t; v_t := jsonb_build_object('a', 1);"))).toEqual([]);
  });
});
