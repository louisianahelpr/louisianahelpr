#!/usr/bin/env node
/**
 * PGlite proof for 20261228121439_the_database_restarted_tell_once (BDQ-01, BDQ-02).
 *
 *   node src/test/pglite/serverRestartTold.pglite.mjs
 *
 * PGlite has started just now, which is exactly the case: pg_postmaster_start_time() is a few seconds old. The rest of
 * the night is played around it: pg_cron's runs before it, the tagged requests, and the answers that survived or not.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = readFileSync(new URL("../../../supabase/migrations/20261228121439_the_database_restarted_tell_once.sql", import.meta.url).pathname, "utf8");

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA net; CREATE SCHEMA cron;
CREATE TABLE net._http_response (id bigint, created timestamptz);
CREATE TABLE cron.job_run_details (runid bigserial PRIMARY KEY, start_time timestamptz, status text);
CREATE TABLE cron.job (jobname text PRIMARY KEY, schedule text, command text, active boolean DEFAULT true);
CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO cron.job(jobname, schedule, command) VALUES (n, s, c) ON CONFLICT (jobname) DO UPDATE SET command = excluded.command RETURNING 1::bigint $$;
CREATE TABLE public.cron_work_expectations (jobname text PRIMARY KEY, expected_max_gap interval, note text, work_visibility text, work_exempt_reason text);
CREATE TABLE public.cron_http_requests (request_id bigint, jobname text, created_at timestamptz);
CREATE TABLE public.cron_run_log (jobname text, response_id bigint, occurred_at timestamptz);
CREATE TABLE public.error_logs (id uuid DEFAULT gen_random_uuid(), severity text, message text, tags jsonb, context jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.ops_alert_ledger (source text, status text, last_seen timestamptz, closed_at timestamptz, closed_evidence text, updated_at timestamptz);
CREATE TABLE public.asked (what text);
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.asked VALUES ('defect ' || $3) $$;
INSERT INTO cron.job(jobname, schedule, command) VALUES ('money-reconciliation', '20 8 * * *', 'INSERT INTO public.asked VALUES (''money-reconciliation'')'),
  ('process-scheduled-payouts', '*/20 * * * *', 'INSERT INTO public.asked VALUES (''PAYOUTS'')');
`);
for (let i = 0; i < 3; i++) await db.exec(`BEGIN;\n${MIG}\nCOMMIT;`);
// The same body on a clock this proof moves; the start itself is PGlite's own.
await installClock(db);
await db.exec(onFixedClock(newestFunction("sweep_server_restart").stmt));
await db.exec("ALTER TABLE public.error_logs ALTER COLUMN created_at SET DEFAULT public._probe_now()");
const START = Date.parse((await db.query("SELECT pg_postmaster_start_time() t")).rows[0].t);
const minutesAfterStart = (m) => setClock(db, new Date(START + m * 60_000).toISOString());
await minutesAfterStart(10);

let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${extra}`}`); };
const run = async () => (await db.query("SELECT public.sweep_server_restart() r")).rows[0].r;
const rows = async () => (await db.query("SELECT severity, message, tags, context FROM public.error_logs")).rows;
const asked = async () => (await db.query("SELECT what FROM public.asked")).rows.map((r) => r.what);

await db.exec(`
INSERT INTO cron.job_run_details(start_time, status) SELECT pg_postmaster_start_time() - make_interval(secs => 40 + 60 * g), 'succeeded' FROM generate_series(0, 90) g;
INSERT INTO public.cron_http_requests SELECT 1, 'money-reconciliation', pg_postmaster_start_time() - interval '2 minutes'
  UNION ALL SELECT 2, 'process-scheduled-payouts', pg_postmaster_start_time() - interval '2 minutes'
  UNION ALL SELECT 3, 'photo-clean', pg_postmaster_start_time() - interval '40 minutes';
INSERT INTO public.cron_run_log SELECT 'photo-clean', 3, pg_postmaster_start_time() - interval '40 minutes';
`);
// A clean shutdown keeps the answers.
await db.exec("INSERT INTO net._http_response SELECT 1, pg_postmaster_start_time() - interval '2 minutes'");
let r = await run();
check("a clean restart (Supabase's own maintenance) tells nobody", r.clean === true && (await rows()).length === 0, JSON.stringify(r));

await db.exec("TRUNCATE net._http_response; INSERT INTO net._http_response SELECT 9, pg_postmaster_start_time() + interval '1 minute'");
await minutesAfterStart(61);
r = await run();
check("a start more than an hour old is not judged any more (its answers may be gone for another reason)", r.restarted === false && (await rows()).length === 0, JSON.stringify(r));
await minutesAfterStart(59);
r = await run();
const [alert] = await rows();
check("an unclean stop is told", r.reported === true && alert?.severity === "error", JSON.stringify(r));
check("with how long, how often and what to do", /after about 1 minute\(s\); time 1 in 30 days/.test(alert.message) && /ask Supabase support why/.test(alert.message), alert.message);
check("naming the jobs that lost their answer, not the one whose answer was kept",
  JSON.stringify(alert.context.lost_answers) === JSON.stringify(["money-reconciliation", "process-scheduled-payouts"]), JSON.stringify(alert.context.lost_answers));
check("the daily money check, which only reads, is asked again; a payout job never is", (await asked()).join() === "money-reconciliation", (await asked()).join());
r = await run();
check("the next run says nothing more and asks nothing again", r.reported === false && (await rows()).length === 1 && (await asked()).length === 1);

await db.exec("INSERT INTO public.ops_alert_ledger(source, status, last_seen) VALUES ('db-restarted', 'open', now() - interval '8 days'), ('db-restarted', 'open', now()), ('other', 'open', now() - interval '8 days')");
await run();
check("the alert closes itself after 7 quiet days, a newer one and others stay open",
  (await db.query("SELECT count(*)::int n FROM public.ops_alert_ledger WHERE status = 'closed'")).rows[0].n === 1);
check("the job and its watch are registered once", (await db.query("SELECT count(*)::int n FROM cron.job WHERE jobname = 'sweep-server-restart'")).rows[0].n === 1
  && (await db.query("SELECT count(*)::int n FROM public.cron_work_expectations")).rows[0].n === 1);
check("nobody signed in or out may call it", (await db.query(`SELECT has_function_privilege('anon', 'public.sweep_server_restart()', 'execute')
  OR has_function_privilege('authenticated', 'public.sweep_server_restart()', 'execute') AS open`)).rows[0].open === false);
process.exit(failed ? 1 : 0);
