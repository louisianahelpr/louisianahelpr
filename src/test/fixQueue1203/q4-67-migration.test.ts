/**
 * Fix queue 1203, packet Q4-67, review follow-up: the database half, read from the migrations (comments blanked, the
 * newest definitions). Behaviour in real Postgres: src/test/pglite/q467ReviewFollowup.pglite.mjs (21 PASS; 7 FAIL with
 * NEW_MIGRATION=skip).
 *
 * JOB-050: jobs_location_rederives_place also runs BEFORE INSERT and fills a NULL parish from the job's ZIP.
 * JOB-298: notify_poster_on_status_change checks the Helpr's done before the status -> in_progress branch.
 * JOB-288: the Stuck jobs list and its open alert keep a job whose only stamp is the poster's, and the alert
 *          auto-release-payment files ("Approved before the Helpr marked it done") closes under 'stalled-job'.
 *
 * @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |   IF TG_OP = 'INSERT' THEN\n    IF NEW.parish IS NOT NULL THEN | IF TG_OP = 'NOPE' THEN\n    IF NEW.parish IS NOT NULL THEN
 * @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |   BEFORE INSERT OR UPDATE OF location ON public.jobs | BEFORE UPDATE OF location ON public.jobs
 * @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |       ('approved before the helpr marked it done',  'stalled-job') |       ('approved before the helpr marked it done',  'notice')
 * @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |         OR (j.status::text = 'in_progress' AND j.helper_completed_at IS NULL)) |         OR (j.status::text = 'in_progress' AND j.helper_completed_at IS NULL AND j.poster_completed_at IS NULL))
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs, migrationFiles } from "../helpers/effectiveFunctionDefs";
import { triggerInventory, triggersOn } from "../helpers/migrationTriggers";

const MIG = join(process.cwd(), "supabase", "migrations");
const files = migrationFiles(MIG);
const defs = effectiveDefs(MIG);
const flat = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const jobsTriggers = triggersOn(triggerInventory(files.map((name) => ({ name, sql: readFileSync(join(MIG, name), "utf8") }))), "jobs");

describe("Q4-67 review follow-up: the migration", () => {
  it("reads the newest definitions (inventory floor)", () => {
    expect(defs.size).toBeGreaterThan(100);
    for (const fn of ["jobs_location_rederives_place", "notify_poster_on_status_change", "admin_stalled_job_queue", "admin_queue_still_pending", "admin_alert_close_rule"]) {
      expect(flat(fn).length, fn).toBeGreaterThan(300);
    }
  });

  it("JOB-050: the parish trigger runs on INSERT too, and a new job's NULL parish comes from its ZIP", () => {
    const t = jobsTriggers.find((x) => x.name === "zzzzzz_jobs_location_rederives_place");
    expect(t?.timing).toBe("BEFORE");
    expect(t?.events).toMatch(/\bINSERT\b/);
    expect(t?.events).toMatch(/\bUPDATE OF LOCATION\b/);
    const body = flat("jobs_location_rederives_place");
    const ins = body.slice(body.indexOf("IF TG_OP = 'INSERT' THEN"), body.indexOf("IF NEW.location IS NOT DISTINCT FROM OLD.location"));
    expect(ins.length).toBeGreaterThan(50);
    expect(ins).toContain("IF NEW.parish IS NOT NULL THEN RETURN NEW;");
    expect(ins).toContain("SELECT z.parish INTO NEW.parish FROM public.louisiana_zip_parishes z WHERE z.zip_code = v_zip;");
  });

  it("JOB-298: the Helpr's done is checked before the status -> in_progress branch", () => {
    const body = flat("notify_poster_on_status_change");
    const done = body.indexOf("ELSIF NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at AND NEW.helper_completed_at IS NOT NULL THEN");
    const started = body.indexOf("ELSIF NEW.status = 'in_progress'::job_status AND OLD.status IS DISTINCT FROM 'in_progress'::job_status THEN");
    expect(done).toBeGreaterThan(-1);
    expect(started).toBeGreaterThan(-1);
    expect(done).toBeLessThan(started);
  });

  it("JOB-288: a poster-only stamp stays on the Stuck jobs list, its alert stays open, and the auto-release alert closes as stalled-job", () => {
    expect(flat("admin_stalled_job_queue")).toContain("OR (j.status::text = 'in_progress' AND j.helper_completed_at IS NULL))");
    expect(flat("admin_stalled_job_queue")).not.toContain("poster_completed_at IS NULL");
    const pending = flat("admin_queue_still_pending");
    const at = pending.indexOf("p_rule = 'stalled-job'");
    expect(pending.slice(at, pending.indexOf("ELSIF", at + 10))).not.toContain("poster_completed_at");
    expect(flat("admin_alert_close_rule")).toContain("('approved before the helpr marked it done', 'stalled-job')");
    // The title auto-release-payment writes, exactly.
    const edge = readFileSync(join(process.cwd(), "supabase/functions/auto-release-payment/index.ts"), "utf8");
    expect(edge).toContain('title: "Approved before the Helpr marked it done",');
  });
});
