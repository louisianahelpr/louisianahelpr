#!/usr/bin/env node
/**
 * PGlite proof for 20261217005627_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql (audit ml lane job-12, 2026-12-16):
 *   JOB-526  the poster can no longer PATCH a crew member's roster row: the policy "Job owner can update group helpers"
 *            is gone and authenticated / anon hold no UPDATE on public.group_job_helpers.
 *   JOB-527  rpc_group_member_mark_arrival refuses on_the_way_required when the member never tapped On my way; after
 *            On my way it records the arrival as before.
 *
 *   node src/test/pglite/crewRosterUpdateRevokedArrivalOrder.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/crewRosterUpdateRevokedArrivalOrder.pglite.mjs  # RED
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261217005627_crew_roster_update_revoked_and_arrival_needs_on_the_way.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}

const P = "11111111-1111-1111-1111-111111111111";
const A = "22222222-2222-2222-2222-222222222222";
const J = "00000000-0000-0000-0000-000000000001";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TABLE public.profiles (user_id uuid primary key, full_name text);
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, status public.job_status default 'accepted',
  latitude numeric, longitude numeric);
CREATE TABLE public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
  status text default 'accepted', joined_at timestamptz default now(),
  helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
  helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
  helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null,
  message text not null, type text, link text, job_id uuid);
ALTER TABLE public.group_job_helpers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_job_helpers TO authenticated, anon;
CREATE POLICY "Job owner can update group helpers" ON public.group_job_helpers FOR UPDATE
  USING (auth.uid() IN (SELECT j.customer_id FROM public.jobs j WHERE j.id = group_job_helpers.job_id))
  WITH CHECK (auth.uid() IN (SELECT j.customer_id FROM public.jobs j WHERE j.id = group_job_helpers.job_id));
CREATE FUNCTION public.group_member_slot(p_job uuid, p_uid uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.group_job_helpers WHERE job_id = p_job AND helper_id = p_uid LIMIT 1 $$;
INSERT INTO public.profiles VALUES ('${P}', 'Paula Poster'), ('${A}', 'Ann Arceneaux');
INSERT INTO public.jobs (id, title, customer_id, status, latitude, longitude) VALUES ('${J}', 'Move a couch', '${P}', 'accepted', 30.2241, -92.0198);
INSERT INTO public.group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES ('${J}', '${A}', now());
`);
for (const fn of ["member_display_name", "rpc_group_member_mark_arrival"]) await db.exec(newestBefore(fn, MIG));

if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const as = (uid) => db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid]);
const call = async (sql, args) => { try { return { v: (await db.query(sql, args)).rows[0]?.v }; } catch (e) { return { err: String(e.message) }; } };

// JOB-526
const pol = (await db.query(`SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'group_job_helpers' AND cmd = 'UPDATE'`)).rows[0].n;
check("JOB-526 no UPDATE policy left on group_job_helpers", pol === 0, pol);
const priv = (await db.query(`SELECT has_table_privilege('authenticated', 'public.group_job_helpers', 'UPDATE') AS a,
  has_table_privilege('anon', 'public.group_job_helpers', 'UPDATE') AS b,
  has_column_privilege('authenticated', 'public.group_job_helpers', 'status', 'UPDATE') AS c`)).rows[0];
check("JOB-526 authenticated and anon hold no UPDATE (table or status column)", !priv.a && !priv.b && !priv.c, priv);
await as(P);
await db.exec(`SET ROLE authenticated`);
const patch = await call(`UPDATE public.group_job_helpers SET status = 'removed' WHERE job_id = $1 RETURNING 1 AS v`, [J]);
await db.exec(`RESET ROLE`);
const st = (await db.query(`SELECT status FROM group_job_helpers WHERE job_id = $1`, [J])).rows[0].status;
check("JOB-526 the poster's direct PATCH of a member's status is refused", !!patch.err && st === "accepted", { patch, st });

// JOB-527
await as(A);
let r = await call(`SELECT public.rpc_group_member_mark_arrival($1, 30.2241, -92.0198) AS v`, [J]);
check("JOB-527 arrival before On my way: on_the_way_required", /on_the_way_required/.test(r.err ?? ""), r);
const arrived = (await db.query(`SELECT helper_arrived_at FROM group_job_helpers WHERE job_id = $1`, [J])).rows[0].helper_arrived_at;
check("JOB-527 nothing written", arrived === null, arrived);
await db.query(`UPDATE group_job_helpers SET helper_on_the_way_at = now() WHERE job_id = $1`, [J]);
r = await call(`SELECT public.rpc_group_member_mark_arrival($1, 30.2241, -92.0198) AS v`, [J]);
check("JOB-527 after On my way: arrival recorded (gps_verified)", r.v?.arrival_recorded === true && r.v?.basis === "gps_verified", r);

if (fails) { console.log(skip ? `RED as expected: ${fails} failing` : `${fails} FAILED`); process.exit(skip ? 0 : 1); }
console.log(skip ? "UNEXPECTED: all passed without the migration" : "ALL PASS");
if (skip) process.exit(1);
