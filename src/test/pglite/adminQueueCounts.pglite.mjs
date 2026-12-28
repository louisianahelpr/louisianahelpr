#!/usr/bin/env node
/**
 * PGlite proof for admin_queue_counts (JOB-583; newest text 20261228093307, ADM-08): one read gives an admin every queue's open count,
 * test subjects left out; a member and anon are refused; one source that breaks is null for itself only.
 *
 *   npx tsx src/test/pglite/adminQueueCounts.pglite.mjs
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const SQL = readFileSync(new URL("../../../supabase/migrations/20261228093307_admin_fraud_count_reads_its_list.sql", import.meta.url), "utf8");
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, REAL, REAL2, TEST, JOB, SEEDJOB, JOB3, ITEM, SEEDITEM] = [1, 2, 3, 4, 11, 12, 13, 21, 22].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}' $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u IS NOT DISTINCT FROM '${TEST}'::uuid $$;
CREATE TABLE public.reports (id serial, reported_type text, reported_id uuid, reporter_id uuid, status text, reason text, description text);
CREATE TABLE public.applications (id uuid, job_id uuid, helper_id uuid);
CREATE TABLE public.reviews (id uuid, job_id uuid, reviewer_id uuid);
CREATE TABLE public.messages (id uuid, job_id uuid, sender_id uuid);
CREATE TABLE public.rental_listings (id uuid, owner_id uuid);
CREATE TABLE public.jobs (id uuid, status text, is_seed boolean);
CREATE TABLE public.disputes (job_id uuid, status text, execution_status text);
CREATE TABLE public.user_violations (user_id uuid, action_taken text);
CREATE TABLE public.verification_exceptions (user_id uuid, status text);
CREATE TABLE public.fraud_flags (user_id uuid, resolved boolean);
CREATE TABLE public.ban_evasion_matches (user_id uuid, matched_on text, auto_banned boolean, resolved boolean);
CREATE TABLE public.profiles (id uuid, idv_status text, is_seed boolean);
CREATE FUNCTION public.admin_stalled_job_queue(b boolean) RETURNS TABLE(customer_id uuid, helper_id uuid) LANGUAGE sql STABLE AS $$ VALUES ('${REAL}'::uuid, '${REAL2}'::uuid), ('${TEST}', '${REAL}') $$;
CREATE FUNCTION public.admin_approval_escalation_queue(b boolean) RETURNS TABLE(customer_id uuid, helper_id uuid, still_waiting boolean) LANGUAGE sql STABLE AS $$ VALUES ('${REAL}'::uuid, '${REAL2}'::uuid, true), ('${REAL}', '${REAL2}', false) $$;
CREATE FUNCTION public.get_pending_credentials() RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE AS $$ VALUES ('${REAL}'::uuid), ('${TEST}') $$;
-- ADM-08: ONE jsonb list, as the real function answers; a stand-in that returned rows kept the broken read green.
CREATE FUNCTION public.admin_ban_settlement_reviews() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '[{"user_id":"${REAL}"},{"user_id":"${TEST}"}]'::jsonb $$;
CREATE FUNCTION public.admin_support_queue(s text) RETURNS TABLE(reporter_id uuid) LANGUAGE sql STABLE AS $$ VALUES ('${REAL}'::uuid), ('${TEST}'), (NULL) $$;
CREATE FUNCTION public.admin_payouts_held_for_review() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '[{"payee_id":"${REAL}"},{"payee_id":"${TEST}"},{"payee_id":"${REAL2}"}]'::jsonb $$;
CREATE FUNCTION public.admin_job_payout_holds() RETURNS TABLE(job_id uuid, is_seed boolean) LANGUAGE sql STABLE AS $$ VALUES ('${JOB}'::uuid, false), ('${SEEDJOB}', true) $$;
CREATE FUNCTION public.declutter_admin_open_problems(a boolean, b boolean) RETURNS TABLE(id int) LANGUAGE sql STABLE AS $$ VALUES (1), (2) $$;
CREATE FUNCTION public.declutter_admin_flagged_sales(a boolean) RETURNS TABLE(problem_open boolean) LANGUAGE sql STABLE AS $$ VALUES (true), (false), (NULL) $$;
CREATE FUNCTION public.declutter_admin_pending_items(a boolean) RETURNS TABLE(id int) LANGUAGE sql STABLE AS $$ VALUES (1) $$;
CREATE FUNCTION public.declutter_admin_ship_claims_due() RETURNS TABLE(seller_id uuid) LANGUAGE sql STABLE AS $$ VALUES ('${REAL}'::uuid), ('${TEST}') $$;
CREATE FUNCTION public.shops_admin_queue() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"problems":[{"is_seed":true},{"is_seed":false}],
  "refunds":[{"status":"failed","attempts":11},{"status":"failed","attempts":12},{"status":"held_for_review","attempts":0},{"status":"failed","attempts":12,"is_seed":true}],
  "payouts":[{"status":"failed","attempts":2,"on_hold":false},{"status":"failed","attempts":3,"on_hold":false},{"status":"pending","attempts":0,"on_hold":true},{"status":"held_for_review","attempts":0,"on_hold":false,"is_seed":true}]}'::jsonb $$;
CREATE FUNCTION public.admin_flagged_job_count() RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 5 $$;
CREATE FUNCTION public.shops_admin_pending_items() RETURNS TABLE(is_seed boolean) LANGUAGE sql STABLE AS $$ VALUES (false), (true) $$;
CREATE FUNCTION public.shops_admin_paperwork() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"permits":[{"is_seed":false}],"registrations":[{}, {"is_seed":true}]}'::jsonb $$;
CREATE FUNCTION public.declutter_admin_reported_items(p uuid[]) RETURNS TABLE(item_id uuid, is_seed boolean) LANGUAGE sql STABLE AS $$ SELECT x, x = '${SEEDITEM}' FROM unnest(p) x $$;
INSERT INTO public.jobs VALUES ('${JOB}', 'disputed', false), ('${SEEDJOB}', 'disputed', true), ('${JOB3}', 'completed', NULL);
INSERT INTO public.disputes VALUES ('${JOB3}', 'decided', 'pending'), ('${JOB3}', 'decided', 'executed'), ('${JOB}', 'open', NULL);
INSERT INTO public.user_violations VALUES ('${REAL}', 'pending_ban_review'), ('${REAL}', 'pending_ban_review'), ('${TEST}', 'pending_ban_review'), ('${REAL2}', 'warned');
INSERT INTO public.verification_exceptions VALUES ('${REAL}', 'open'), ('${REAL}', 'closed'), ('${TEST}', 'open');
INSERT INTO public.fraud_flags VALUES ('${REAL}', false), ('${REAL}', true), ('${TEST}', false);
INSERT INTO public.ban_evasion_matches VALUES ('${REAL}', 'name', false, false), ('${REAL}', 'device', false, false), ('${TEST}', 'phone', false, false);
INSERT INTO public.profiles VALUES ('${REAL}', 'manual_review', false), ('${TEST}', 'manual_review', true);
INSERT INTO public.reports (reported_type, reported_id, reporter_id, status, reason) VALUES
  ('user', '${REAL}', '${REAL2}', 'new', 'rude'), ('user', '${REAL}', '${TEST}', 'new', 'x'), ('job', '${JOB}', '${REAL}', 'pending', 'spam'),
  ('job', '${SEEDJOB}', '${REAL}', 'pending', 'spam'), ('user', '${REAL}', '${REAL2}', 'resolved', 'x'), ('support', NULL, '${REAL}', 'new', 'help'),
  ('user', '${REAL}', '${REAL2}', 'new', 'E2E run 5'), ('declutter_item', '${ITEM}', '${REAL}', 'new', 'fake'), ('declutter_item', '${SEEDITEM}', '${REAL}', 'new', 'fake');
`);
for (let i = 0; i < 3; i += 1) await db.exec(SQL);

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
async function counts(who, role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    const r = await db.query("SELECT public.admin_queue_counts() AS c");
    await db.exec("COMMIT;");
    return { c: r.rows[0].c, err: "" };
  } catch (e) {
    await db.exec("ROLLBACK;");
    return { c: null, err: String(e.message ?? e) };
  }
}
const want = {
  stalled: 2, banreview: 1, credentials: 1, exceptions: 1, fraud: 3, idvreview: 1, disputes: 2, support: 2, reports: 3, payouts: 3,
  declutter_problems: 2, declutter_flagged: 2, declutter_held: 1, declutter_ship_claims: 1, shops: 8, jobs: 5,
};
const got = await counts(ADMIN);
check(got.err === "", `an admin gets the counts ${got.err}`);
for (const [k, n] of Object.entries(want)) check(got.c?.[k] === n, `${k} is ${n} (got ${got.c?.[k]})`);
check(Object.keys(got.c ?? {}).length === Object.keys(want).length, "nothing else is in the answer");
check(/admin_only/.test((await counts(REAL)).err), "a member is refused");
check(/permission denied/.test((await counts(REAL, "anon")).err), "anon cannot call it");
await db.exec("DROP FUNCTION public.shops_admin_paperwork(); DROP FUNCTION public.declutter_admin_reported_items(uuid[]);");
const broken = await counts(ADMIN);
check(broken.c?.shops === null, "a source that breaks is null, never 0");
check(broken.c?.stalled === 2 && broken.c?.payouts === 3, "the other counts still answer");
check(broken.c?.reports === 4, "a failed test-item lookup leaves its reports counted");
console.log(fails ? `${fails} FAIL` : "ALL PASS");
process.exit(fails ? 1 : 0);
