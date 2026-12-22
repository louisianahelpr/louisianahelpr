#!/usr/bin/env node
/**
 * PGlite proof for 20261221201001_admin_flagged_job_count.sql (JOB-582): the server counts live real jobs with an
 * unreviewed moderation flag; test, finished, reviewed and clean jobs are left out; only an admin may ask.
 *
 *   node src/test/pglite/adminFlaggedJobCount.pglite.mjs   # GREEN (migration 3x)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, MEMBER] = [1, 2].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}' $$;
CREATE FUNCTION public.job_payment_is_listed(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT p IN ('escrow','payout_pending','released','held') $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, description text, budget numeric, estimated_hours numeric, status text,
  payment_status text, is_seed boolean, created_at timestamptz DEFAULT now() - interval '1 day');
CREATE TABLE public.admin_job_flag_reviews (job_id uuid PRIMARY KEY);
`);
for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + "20261221201001_admin_flagged_job_count.sql", "utf8"));

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
let n = 10;
const OK = { title: "Move a couch", description: "Two flights of stairs, bring a dolly please.", budget: 80, estimated_hours: 2, status: "open", payment_status: "escrow", is_seed: false };
async function add(over) {
  const r = { ...OK, ...over }; const jid = id(++n);
  await db.query(`INSERT INTO public.jobs (id,title,description,budget,estimated_hours,status,payment_status,is_seed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [jid, r.title, r.description, r.budget, r.estimated_hours, r.status, r.payment_status, r.is_seed]);
  return jid;
}
async function count(who = ADMIN, role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    const r = await db.query("SELECT public.admin_flagged_job_count() AS n"); await db.exec("COMMIT;"); return r.rows[0].n;
  } catch (e) { await db.exec("ROLLBACK;"); return String(e.message); }
}
await add({});
check(await count() === 0, "a clean job is not counted");
let want = 0;
let last;
for (const [what, over] of [
  ["an off-app payment word", { description: "I will pay you with a Gift Card when done" }],
  ["a phone number", { description: "Please ring 337-555-0100 before coming" }],
  ["an email", { description: "Write to someone@example.com before coming" }],
  ["a description too short", { description: "help" }],
  ["shouting", { description: "PLEASE COME AND MOVE THIS COUCH TODAY" }],
  ["low pay for long hours", { budget: 10, estimated_hours: 5 }],
  ["open with no money behind it", { payment_status: "unpaid" }],
]) {
  last = await add(over);
  check(await count() === ++want, `counts ${what}`);
}
await add({ description: "help", status: "completed" });
await add({ description: "help", is_seed: true });
check(await count() === want, "a finished job and a test job are left out");
await db.query("INSERT INTO public.admin_job_flag_reviews VALUES ($1)", [last]);
check(await count() === want - 1, "a reviewed flag leaves the count");
check(/admin_only/.test(await count(MEMBER)), "a member is refused");
check(/permission denied/.test(await count(MEMBER, "anon")), "a signed-out caller cannot execute it");
process.exit(fails ? 1 : 0);
