/**
 * JOB-026: open_jobs_browse hides a poster on either side of a block, server-side (a direct REST read too), as
 * get_ranked_open_jobs and get_open_jobs_for_map do. The newest view definition carries the clause; the PGlite proof
 * (src/test/pglite/openJobsBrowseHidesBlocked.pglite.mjs) runs it.
 *
 * @mutate supabase/migrations/20261217110150_open_jobs_browse_hides_blocked.sql |       WHERE (b.blocker_id = auth.uid() AND b.blocked_id = jobs.customer_id)\n         OR (b.blocker_id = jobs.customer_id AND b.blocked_id = auth.uid()))); |       WHERE (b.blocker_id = auth.uid() AND b.blocked_id = jobs.customer_id)));
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DIR = resolve(__dirname, "../../supabase/migrations");

describe("open_jobs_browse hides blocked members (JOB-026)", () => {
  it("the newest view definition filters user_blocks both ways", () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();
    const newest = files.filter((f) => /CREATE (?:OR REPLACE )?VIEW public\.open_jobs_browse\b/.test(readFileSync(resolve(DIR, f), "utf8"))).pop()!;
    const sql = readFileSync(resolve(DIR, newest), "utf8");
    const view = sql.slice(sql.lastIndexOf("CREATE OR REPLACE VIEW public.open_jobs_browse"));
    const stmt = view.slice(0, view.indexOf(";"));
    expect(stmt).toMatch(/b\.blocker_id = auth\.uid\(\) AND b\.blocked_id = jobs\.customer_id/);
    expect(stmt).toMatch(/b\.blocker_id = jobs\.customer_id AND b\.blocked_id = auth\.uid\(\)/);
    expect(sql).toContain("GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;");
    expect(stmt).toContain("security_invoker = false");
  });
});
