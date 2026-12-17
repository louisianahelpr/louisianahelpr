#!/usr/bin/env node
/**
 * PGlite proof for 20261217110400_job156_roundup_recounts_live_applicants (Jobs deep audit 12-03, JOB-156).
 *
 *   node src/test/pglite/job156RoundupRecounts.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/job156RoundupRecounts.pglite.mjs # RED (the 20261025182522 roundup)
 *
 * net.http_post is stubbed to record each email body; vault.decrypted_secrets is a table.
 *   R1 (2026-12-16) a poster whose counter says 3 but whose job was filled gets no roundup, and is paced from the previous email
 *   R2 a poster whose counter says 3 but two of those withdrew reads "You have 1 more new applicant."
 *   R3 a poster with 2 live applicants on an open job reads "You have 2 more new applicants."
 *   R4 every claimed counter is reset to 0 either way
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217110400_job156_roundup_recounts_live_applicants.sql";
const PREV = "20261025182522_application_email_roundup.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const cutFn = (file, name) => {
  const sql = readFileSync(DIR + file, "utf8");
  const at = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(at));
  const start = at + open.index + open[0].length;
  return sql.slice(at, sql.indexOf(open[1], start) + open[1].length) + ";";
};
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [FILLED, WITHDREW, LIVE] = [1, 2, 3].map(id);
const H = (n) => id(100 + n);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA net; CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url', 'https://x'), ('service_role_key', 'k');
CREATE TABLE public.sent (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql
  AS $$ INSERT INTO public.sent VALUES (body); SELECT 1::bigint $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TYPE public.application_status AS ENUM ('pending','accepted','rejected');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status public.job_status);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid,
  status public.application_status DEFAULT 'pending', created_at timestamptz DEFAULT now());
CREATE TABLE public.application_email_state (user_id uuid PRIMARY KEY, last_emailed_at timestamptz,
  waiting integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());
`);
await db.exec(cutFn(PREV, "send_application_roundups"));
if (!skip) {
  const sql = readFileSync(DIR + THIS, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  console.log("migration applied 3x");
} else console.log("NEW_MIGRATION=skip: the 20261025182522 roundup");

// Each poster was emailed 4 hours ago; applicants since then (1-3 hours ago) are what the roundup reports.
await db.exec(`
INSERT INTO public.application_email_state (user_id, last_emailed_at, waiting) VALUES
  ('${FILLED}', now() - interval '4 hours', 3), ('${WITHDREW}', now() - interval '4 hours', 3), ('${LIVE}', now() - interval '4 hours', 2);
INSERT INTO public.jobs VALUES
  ('${id(11)}', '${FILLED}', '${H(9)}', 'accepted'), ('${id(12)}', '${WITHDREW}', NULL, 'open'), ('${id(13)}', '${LIVE}', NULL, 'open');
-- FILLED: three applied after the email, then the poster hired someone (the job is accepted; the others were turned down).
INSERT INTO public.applications (job_id, helper_id, status, created_at) VALUES
  ('${id(11)}', '${H(1)}', 'rejected', now() - interval '3 hours'), ('${id(11)}', '${H(2)}', 'rejected', now() - interval '2 hours'),
  ('${id(11)}', '${H(9)}', 'accepted', now() - interval '1 hour');
-- WITHDREW: three applied, two withdrew (a withdraw deletes the row); one is left. Plus one from before the email.
INSERT INTO public.applications (job_id, helper_id, status, created_at) VALUES
  ('${id(12)}', '${H(3)}', 'pending', now() - interval '2 hours'), ('${id(12)}', '${H(4)}', 'pending', now() - interval '5 hours');
-- LIVE: two pending on an open job.
INSERT INTO public.applications (job_id, helper_id, status, created_at) VALUES
  ('${id(13)}', '${H(5)}', 'pending', now() - interval '2 hours'), ('${id(13)}', '${H(6)}', 'pending', now() - interval '1 hour');
`);
await db.query("SELECT public.send_application_roundups(200)");

let failed = 0;
const ok = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : `  ${extra}`}`);
  if (!cond) failed++;
};
const sent = (await db.query("SELECT body FROM public.sent")).rows.map((r) => r.body);
const to = (u) => sent.filter((b) => b.user_id === u).map((b) => b.message);
const state = async (u) => (await db.query(`SELECT waiting, last_emailed_at < now() - interval '3 hours' AS paced_from_prev FROM public.application_email_state WHERE user_id = $1`, [u])).rows[0];

ok("R1 a filled job's poster gets no roundup", to(FILLED).length === 0, JSON.stringify(to(FILLED)));
ok("R1 and stays paced from the previous email", (await state(FILLED)).paced_from_prev === true, JSON.stringify(await state(FILLED)));
ok("R2 two withdrew: 'You have 1 more new applicant.'", JSON.stringify(to(WITHDREW)) === JSON.stringify(["You have 1 more new applicant."]), JSON.stringify(to(WITHDREW)));
ok("R3 two live: 'You have 2 more new applicants.'", JSON.stringify(to(LIVE)) === JSON.stringify(["You have 2 more new applicants."]), JSON.stringify(to(LIVE)));
for (const u of [FILLED, WITHDREW, LIVE]) ok(`R4 counter reset for ${u.slice(-1)}`, (await state(u)).waiting === 0);
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
