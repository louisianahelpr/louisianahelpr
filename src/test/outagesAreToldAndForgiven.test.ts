/**
 * BDQ-01, BDQ-02, BDQ-06, BDQ-09: after an outage the right person hears it once, and nobody loses a job or gets a strike
 * for it. The behaviour is proven in PGlite: serverRestartTold.pglite.mjs, deadlinesWaitAfterOutage.pglite.mjs and
 * testAlertsNeverMuteReal.pglite.mjs. This pins the NEWEST definitions to what those proofs ran.
 *
 * @mutate supabase/migrations/20261228121439_the_database_restarted_tell_once.sql |   IF v_oldest < v_start THEN |   IF false THEN
 * @mutate supabase/migrations/20261228121439_the_database_restarted_tell_once.sql |                 AND e.context ->> 'started_at' = v_start::text) THEN |                 AND false) THEN
 * @mutate supabase/migrations/20261228154117_one_confirm_deadline.sql | CASE WHEN s.due > o.down_from AND s.due < o.back_at + interval '1 hour' | CASE WHEN false
 * @mutate supabase/migrations/20261228121440_deadlines_wait_after_an_outage.sql |                             WHERE d.status = 'succeeded' ORDER BY | ORDER BY
 * @mutate supabase/migrations/20261228121440_deadlines_wait_after_an_outage.sql |   FROM (SELECT public.declutter_outage_grace() OFFSET 0) AS g(given); | ;
 * @mutate supabase/migrations/20261228121441_test_alerts_never_mute_a_real_one.sql |     AND NOT public.error_log_is_seed(e.tags)\n | \n
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const ROOT = resolve(__dirname, "../..");
const MIGRATIONS = join(ROOT, "supabase/migrations");
const defs = effectiveDefs(MIGRATIONS);
const body = (fn: string) => {
  const d = defs.get(fn);
  if (!d) throw new Error(`no migration defines public.${fn}`);
  return blankSqlComments(d.stmt);
};
/** The command the newest cron.schedule() gives a job. */
function cronCommand(job: string): string {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort().reverse();
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(join(MIGRATIONS, f), "utf8"));
    const at = sql.lastIndexOf(`cron.schedule('${job}'`);
    if (at >= 0) return sql.slice(at, sql.indexOf(";$c$", at) > 0 ? sql.indexOf(";$c$", at) : at + 400);
  }
  throw new Error(`no migration schedules ${job}`);
}

describe("an outage is told once and forgiven", () => {
  it("reads the real migrations (inventory floor)", () => {
    expect(defs.size).toBeGreaterThan(1_000);
  });

  it("a stop is reported once per start, only when it was not clean", () => {
    const sql = body("sweep_server_restart");
    expect(sql).toMatch(/IF v_oldest < v_start THEN\s+RETURN/);
    expect(sql).toMatch(/context ->> 'started_at' = v_start::text\) THEN\s+RETURN/);
    expect(cronCommand("sweep-server-restart")).toContain("cron_record_work('sweep-server-restart'");
  });

  it("the only job it runs again is the money check, which never writes", () => {
    expect(body("sweep_server_restart")).toContain("j.jobname = 'money-reconciliation' AND j.jobname = ANY (v_lost)");
    const fn = readFileSync(join(ROOT, "supabase/functions/money-reconciliation/index.ts"), "utf8");
    expect(fn).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });

  it("the sweeps that take something away read the outage first", () => {
    // 20261228154117: the sweep and every notice ask one rule, which gives the hour (oneConfirmDeadline.pglite.mjs).
    expect(body("sweep_confirm_reminders_and_repost")).toContain("FROM public.job_confirm_rule(r.id)");
    expect(body("job_confirm_rule")).toContain("public.job_confirm_rule_at(p_job_id, NULL)");
    expect(body("job_confirm_rule_at")).toMatch(/CASE WHEN s\.due > o\.down_from AND s\.due < o\.back_at \+ interval '1 hour'\s+THEN LEAST\(s\.starts_at, o\.back_at \+ interval '1 hour'\) ELSE s\.due END AS due/);
    expect(cronCommand("declutter-deadlines")).toMatch(/to_jsonb\(public\.declutter_deadline_sweep\(\)\)\)\s+FROM \(SELECT public\.declutter_outage_grace\(\) OFFSET 0\)/);
    expect(body("declutter_outage_grace")).toContain("FROM public.recent_outage()");
    expect(body("recent_outage")).toMatch(/d\.status = 'succeeded'/);
  });

  it("a test row never counts as the alert that was already sent", () => {
    expect(body("notify_slack_on_error_log")).toContain("AND NOT public.error_log_is_seed(e.tags)");
  });

  it("the proofs exist", () => {
    for (const p of ["serverRestartTold", "deadlinesWaitAfterOutage", "testAlertsNeverMuteReal"]) {
      expect(existsSync(join(ROOT, `src/test/pglite/${p}.pglite.mjs`)), p).toBe(true);
    }
  });
});
