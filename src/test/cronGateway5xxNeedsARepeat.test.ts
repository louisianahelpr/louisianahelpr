/**
 * A one-off gateway 502 paged as a cron failure (2026-10-26 18:15Z:
 * "refund-request-sweep returned 502", "declutter-money returned 502").
 * Measured: both 502s were text/html with no function version and no
 * x-served-by: supabase-edge-runtime (function_edge_logs), no boot in
 * function_logs, and both jobs answered 200 on their next runs. The platform's
 * gateway answered; our code never ran.
 *
 * 20261027141932 gives such a 5xx the rule Q1690 gave a first-run 404: a
 * 502/503 that is text/html WITHOUT the edge runtime's stamp (header names in
 * any case; no headers = no proof), on a job listed as a catch-up sweep, is
 * skipped only once a later 2xx of the same job proves the platform answered
 * again; under 30 minutes old it waits for the next sweep; otherwise it is
 * filed. A function's own 5xx, a 504 (a function past its time limit gets one
 * too) and every unlisted job are filed as before.
 *
 * Behaviour: src/test/pglite/cronGateway5xxNeedsARepeat.pglite.mjs (ALL PASS
 * with the migration applied 3x; 5 FAIL on main). This guard pins, from the
 * NEWEST definition, that the grace stays narrow.
 *
 * Q2798 (20261115032241): a Cloudflare 520 page (error_logs e0add5d4, 2026-11-11 18:30Z, stuck-payment-check) is the
 * same gateway blip, and stuck-payment-check is a catch-up sweep (each run reads every unpaid job aged 5 min to 24 h),
 * so 520 joins 502/503 and the job joins the list; proof src/test/pglite/cronGateway520StuckPaymentCheck.pglite.mjs
 * (14 PASS applied 3x, 6 FAIL on main).
 *
 * JOB-479 (20261217110620, Q2873): Envoy's text/plain "upstream connect error" 502/503 is the same gateway blip; text/plain
 * counts only with that body, so a function's own text/plain 5xx is still filed.
 *
 * JOB-439 (20261221203120, Q2874): auto-expire-jobs joins the list (each step acts on whatever is past its deadline now)
 * and runs every 30 minutes; proof src/test/pglite/cronGatewayAutoExpire.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |            (resp.status_code IN (502, 503, 520)\n |           (resp.status_code >= 500\n
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |             AND tag.jobname = ANY (ARRAY['declutter-money', 'refund-request-sweep', 'stuck-payment-check', 'auto-expire-jobs'])\n |            AND true\n
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |             AND resp.headers IS NOT NULL\n |            AND true\n
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |                                     AND ltrim(coalesce(resp.content::text, '')) ILIKE 'upstream connect error%'))) |                                    AND true)))
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |             AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(resp.headers) h\n                             WHERE lower(h.key) IN ('x-served-by', 'x-deno-execution-id'))) AS gateway_5xx, |            AND true) AS gateway_5xx,
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |       IF r.gateway_5xx AND r.later_success THEN | IF r.gateway_5xx THEN
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |       ELSIF r.gateway_5xx AND r.created > now() - interval '30 minutes' THEN |       ELSIF r.gateway_5xx THEN
 * @mutate supabase/migrations/20261221203120_auto_expire_gateway_retry.sql |                             'gateway_5xx_skipped', v_gw, |                             'gateway_5xx_skipped_x', v_gw,
 */
import { describe, it, expect } from "vitest";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MIG = join(__dirname, "..", "..", "supabase", "migrations");
const defs = effectiveDefs(MIG);
const body = () => blankSqlComments(defs.get("sweep_cron_http_failures")!.stmt).replace(/\s+/g, " ");

describe("a gateway 5xx that never reached the function needs a repeat to page", () => {
  it("reads the real, newest definition (floor)", () => {
    expect(defs.size).toBeGreaterThan(400);
    expect(defs.get("sweep_cron_http_failures")?.file).toBe("20261221203120_auto_expire_gateway_retry.sql");
  });

  it("the candidate is a text/html 502/503/520 WITHOUT the edge runtime's stamp, on a listed catch-up sweep, and nothing wider", () => {
    expect(body()).toContain(
      "(resp.status_code IN (502, 503, 520) AND tag.jobname = ANY (ARRAY['declutter-money', 'refund-request-sweep', 'stuck-payment-check', 'auto-expire-jobs']) AND resp.headers IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_each_text(resp.headers) h WHERE lower(h.key) = 'content-type' AND (lower(h.value) LIKE 'text/html%' OR (lower(h.value) LIKE 'text/plain%' AND resp.status_code IN (502, 503) AND ltrim(coalesce(resp.content::text, '')) ILIKE 'upstream connect error%'))) AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(resp.headers) h WHERE lower(h.key) IN ('x-served-by', 'x-deno-execution-id'))) AS gateway_5xx",
    );
    // Exactly the jobs measured as catch-up sweeps (every RPC they call is a *_due / *_sweep reader; stuck-payment-check reads every unpaid job aged 5 min to 24 h).
    const list = /tag\.jobname = ANY \(ARRAY\[([^\]]*)\]\)/.exec(body())?.[1] ?? "";
    expect(list.split(",").map((x) => x.trim())).toEqual(["'declutter-money'", "'refund-request-sweep'", "'stuck-payment-check'", "'auto-expire-jobs'"]);
  });

  it("JOB-439: auto-expire-jobs is re-timed to every half hour, by name", () => {
    const sql = blankSqlComments(readFileSync(join(MIG, "20261221203120_auto_expire_gateway_retry.sql"), "utf8"));
    expect(sql).toMatch(/\('auto-expire-jobs',\s+'0,28 \* \* \* \*'\)/);
    expect(sql).toContain("cron.alter_job(job_id := v_jobid, schedule := v_target.schedule)");
  });

  it("skipped only after a later success; young ones wait 30 minutes; the rest are filed", () => {
    const b = body();
    expect(b).toMatch(/AND ok\.created > resp\.created AND ok\.status_code BETWEEN 200 AND 299\) AS later_success/);
    expect(b).toMatch(
      /IF r\.gateway_5xx AND r\.later_success THEN v_gw := v_gw \+ 1;[^]*?CONTINUE; ELSIF r\.gateway_5xx AND r\.created > now\(\) - interval '30 minutes' THEN CONTINUE; END IF;/,
    );
    // The skip is counted in the sweep's own result (cron_run_log), never silent.
    expect(b).toContain("'gateway_5xx_skipped', v_gw,");
    expect(b).toContain("'gateway_5xx_jobs', to_jsonb(v_gw_names)");
  });
});
