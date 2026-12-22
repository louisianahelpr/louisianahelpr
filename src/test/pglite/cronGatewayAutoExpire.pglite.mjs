#!/usr/bin/env node
/**
 * PGlite proof for 20261221203080_auto_expire_gateway_retry (JOB-439, Q2874).
 *
 *   node src/test/pglite/cronGatewayAutoExpire.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/cronGatewayAutoExpire.pglite.mjs   # RED: the state on main
 *
 * The 2026-12-02 03:00Z auto-expire-jobs 503 (the gateway never reached the function) is not filed once the next run
 * succeeds; the function's own 5xx and a gateway that stays down still are. The cron runs at :00 and :28.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const PREV = readFileSync(`${MIG}20261217110620_cron_gateway_envoy_text_plain.sql`, "utf8");
const NEW = readFileSync(`${MIG}20261221203080_auto_expire_gateway_retry.sql`, "utf8");
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the state on main (expect FAILs)`);

function cut(file, name) {
  const sql = readFileSync(MIG + file, "utf8");
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA net; CREATE SCHEMA cron; CREATE SCHEMA vault;
  CREATE TABLE net._http_response (id bigint PRIMARY KEY, status_code int, timed_out boolean, error_msg text,
    created timestamptz, content text, headers jsonb);
  CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
  CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
  CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, jobname text, command text, active boolean DEFAULT true, schedule text);
  CREATE FUNCTION cron.alter_job(job_id bigint, schedule text) RETURNS void LANGUAGE sql AS $$ UPDATE cron.job SET schedule = $2 WHERE jobid = $1 $$;
  INSERT INTO cron.job (jobname, command, schedule) VALUES ('auto-expire-jobs', 'SELECT public.cron_http_tag(''auto-expire-jobs'', net.http_post(''x''))', '0 * * * *');
  CREATE TABLE public.cron_http_requests (request_id bigint, jobname text, created_at timestamptz);
  CREATE TABLE public.cron_catchup_runs (jobname text, slot timestamptz, request_id bigint, decided_at timestamptz,
    action text, http_checked_at timestamptz, http_status int, detail text);
  CREATE TABLE public.error_logs (id uuid DEFAULT gen_random_uuid(), severity text, message text, tags jsonb,
    context jsonb, created_at timestamptz DEFAULT now());
  CREATE TABLE public.cron_job_first_seen (jobname text PRIMARY KEY, first_seen timestamptz NOT NULL DEFAULT now());
`);
await db.exec(cut("20261027141932_cron_gateway_5xx_needs_a_repeat.sql", "sweep_cron_http_failures"));
await db.exec(PREV);
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(NEW);

const RT = `'{"x-served-by":"supabase-edge-runtime","x-deno-execution-id":"e1","content-type":"application/json"}'::jsonb`;

const sweep = async () => (await db.query(`SELECT public.sweep_cron_http_failures() AS r`)).rows[0].r;
const filed = async (rid) => Number((await db.query(`SELECT count(*)::int n FROM public.error_logs WHERE context->>'response_id' = '${rid}'`)).rows[0].n);

// One scenario = one job's responses, oldest first: [status, minutesAgo, headersSql].
let nextId = 1;
async function scenario(job, rows) {
  await db.exec(`DELETE FROM net._http_response; DELETE FROM public.cron_http_requests; DELETE FROM public.error_logs;
    INSERT INTO cron.job (jobname, command) SELECT '${job}', 'SELECT public.cron_http_tag(''${job}'', net.http_post(''x''))'
      WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = '${job}');
    INSERT INTO public.cron_job_first_seen VALUES ('${job}', '-infinity') ON CONFLICT DO NOTHING;`);
  const ids = [];
  for (const [status, ago, headers, body = ""] of rows) {
    const id = nextId++;
    ids.push(id);
    await db.exec(`INSERT INTO net._http_response VALUES (${id}, ${status}, false, NULL, now() - interval '${ago} minutes', '${body.replace(/'/g, "''")}', ${headers});
                   INSERT INTO public.cron_http_requests VALUES (${id}, '${job}', now() - interval '${ago} minutes');`);
  }
  return { ids, r: await sweep() };
}

const ENVOY = `'{"server":"envoy","content-type":"text/plain"}'::jsonb`;
const ENVOY_BODY = "upstream connect error or disconnect/reset before headers. reset reason: connection timeout";

check("the cron runs every half hour", (await db.query(`SELECT schedule FROM cron.job WHERE jobname = 'auto-expire-jobs'`)).rows[0].schedule === "0,28 * * * *");

let s = await scenario("auto-expire-jobs", [[503, 45, ENVOY, ENVOY_BODY], [200, 15, RT]]);
check("2026-12-02 shape: a gateway 503, then the next run's 200, is not filed", (await filed(s.ids[0])) === 0, `${await filed(s.ids[0])} row(s)`);
check("  and the sweep counts it", Number(s.r.gateway_5xx_skipped) === 1, JSON.stringify(s.r));

s = await scenario("auto-expire-jobs", [[503, 20, ENVOY, ENVOY_BODY]]);
check("before the next run it waits", (await filed(s.ids[0])) === 0);

s = await scenario("auto-expire-jobs", [[503, 40, ENVOY, ENVOY_BODY]]);
check("no success since: filed", (await filed(s.ids[0])) === 1);

s = await scenario("auto-expire-jobs", [[500, 45, RT, '{"defects":1}'], [200, 15, RT]]);
check("the function's own 500 is filed even after a later 200", (await filed(s.ids[0])) === 1);

s = await scenario("daily-report", [[503, 45, ENVOY, ENVOY_BODY], [200, 15, RT]]);
check("an unlisted job is filed as before", (await filed(s.ids[0])) === 1);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
