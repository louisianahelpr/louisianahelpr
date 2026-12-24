/**
 * JOB-590: an admin's client insert into admin_audit_log must name the caller (admin_id = auth.uid()); the old policy
 * checked only has_role, so a row could name another admin as the actor. PGlite proof:
 * src/test/pglite/adminAuditLogStampsSelf.pglite.mjs.
 *
 * @mutate supabase/migrations/20261217110020_admin_audit_log_insert_stamps_self.sql | 'admin') AND admin_id = (select auth.uid())); | 'admin'));
 */
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const POLICY = /CREATE POLICY "Admins can insert audit log" ON public\.admin_audit_log[\s\S]*?;/g;

describe("JOB-590: the admin_audit_log insert policy stamps the caller", () => {
  it("the newest insert policy requires admin_id = auth.uid()", () => {
    let newest = "";
    const files = readdirSync(DIR).filter((x) => x.endsWith(".sql")).sort();
    expect(files.length).toBeGreaterThan(2000);
    for (const f of files) {
      for (const m of readFileSync(`${DIR}/${f}`, "utf8").matchAll(POLICY)) newest = m[0];
    }
    expect(newest).toMatch(/WITH CHECK \(public\.has_role\(\(select auth\.uid\(\)\), 'admin'\) AND admin_id = \(select auth\.uid\(\)\)\)/);
  });

  it("logAdminAction sends the signed-in user's id", () => {
    expect(readFileSync("src/lib/adminAudit.ts", "utf8")).toMatch(/admin_id: user\.id,/);
  });
});
