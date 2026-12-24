/**
 * The small business sign-up form closed on 2026-11-29 and its app code is gone (2026-12-24). The table and its
 * database functions stay, so the rules on them stay guarded: the table is closed to browsers, the public read never
 * returns the contact email or a pending row, the admin functions check the admin role, the write is service role only.
 *
 * @mutate supabase/migrations/20261120152039_sbs_featured_local.sql | WHERE s.status = 'approved' | WHERE s.status <> 'rejected'
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankSqlComments } from "./helpers/blankNonCode";

describe("the migration", () => {
  const sql = blankSqlComments(readFileSync(resolve(__dirname, "../../supabase/migrations/20261120152039_sbs_featured_local.sql"), "utf8"));
  const fn = (name: string) => {
    const i = sql.indexOf(`FUNCTION public.${name}(`);
    expect(i, name).toBeGreaterThan(0);
    return sql.slice(i, sql.indexOf("$function$;", i));
  };
  it("closes the table to browsers", () => {
    expect(sql).toMatch(/ALTER TABLE public\.sbs_featured_submissions ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON TABLE public\.sbs_featured_submissions FROM PUBLIC, anon, authenticated/);
    expect(sql).not.toMatch(/CREATE POLICY[^;]*sbs_featured_submissions/);
  });
  it("public read: approved rows only, never the contact email", () => {
    const body = fn("sbs_public_featured");
    expect(body).toMatch(/s\.status = 'approved'/);
    expect(body).not.toMatch(/contact_email'/);
    expect(body).toMatch(/is_seed_email/);
  });
  it("admin functions check the admin role; the write is service role only", () => {
    for (const f of ["sbs_admin_list", "sbs_admin_review"]) expect(fn(f)).toMatch(/has_role\(\(SELECT auth\.uid\(\)\), 'admin'/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.sbs_service_create\(jsonb\) FROM PUBLIC, anon, authenticated;\s*GRANT EXECUTE ON FUNCTION public\.sbs_service_create\(jsonb\) TO service_role;/);
    expect(fn("sbs_service_create")).toMatch(/louisiana_zip_parishes/);
    expect(fn("sbs_service_create")).toMatch(/motels\?\|inns\?\|motor \(lodge\|inn\)/);
    expect(fn("sbs_service_create")).toMatch(/p_row->>'deal'/);
  });
});
