#!/usr/bin/env node
/**
 * PGlite proof for 20261203220648_arrival_without_job_pin_needs_poster.sql (JOB-253): on a job with no map
 * coordinates, an arrival with a phone fix is recorded as a CLAIM (verified false, basis 'no_job_coordinates',
 * poster_confirmation_required true, arrival_established false) and helper_arrival_verified_at stays NULL, for the
 * solo Helpr (mark_helper_arrival) and for a crew member (rpc_group_member_mark_arrival). A fix within 500 ft of a
 * pinned job still verifies; grants stay authenticated/service_role only.
 *
 *   node src/test/pglite/arrivalWithoutJobPinNeedsPoster.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/arrivalWithoutJobPinNeedsPoster.pglite.mjs  # RED: verified from anywhere
 *
 * World: both functions from their newest earlier migrations, then this migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261203220648_arrival_without_job_pin_needs_poster.sql";
const NEW = process.env.MIGRATION_PATH ?? `${dir}${MIG}`;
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
const H = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled');
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid,
  status public.job_status default 'accepted', latitude numeric, longitude numeric,
  helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
  helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer);
CREATE TABLE public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
  helper_confirmed_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer);
CREATE FUNCTION public.group_member_slot(p_job uuid, p_uid uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.group_job_helpers WHERE job_id = p_job AND helper_id = p_uid LIMIT 1 $$;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null,
  message text not null, type text, link text, job_id uuid);
`);
await db.exec(newestBefore("mark_helper_arrival", MIG));
await db.exec(newestBefore("rpc_group_member_mark_arrival", MIG));
await db.exec(`GRANT EXECUTE ON FUNCTION public.mark_helper_arrival(uuid, numeric, numeric) TO anon;`);

if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const as = (uid) => db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid]);

// Solo: a job that never geocoded, the Helpr taps from somewhere far away.
const J1 = "00000000-0000-0000-0000-000000000001";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id) VALUES ($1, 'Feed the cats', $2, $3)`, [J1, P, H]);
await as(H);
let v = (await db.query(`SELECT public.mark_helper_arrival($1, 29.95, -90.07) AS v`, [J1])).rows[0].v;
let row = (await db.query(`SELECT helper_arrived_at, helper_arrival_verified_at, status::text AS status FROM jobs WHERE id = $1`, [J1])).rows[0];
check("no job pin: basis stays no_job_coordinates", v.basis === "no_job_coordinates", v);
check("no job pin: not verified", v.verified === false, v);
check("no job pin: the poster still confirms", v.poster_confirmation_required === true && v.poster_can_confirm === true, v);
check("no job pin: arrival not established", v.arrival_established === false, v);
check("no job pin: the arrival is recorded", row.helper_arrived_at !== null && row.status === "in_progress", row);
check("no job pin: helper_arrival_verified_at stays NULL", row.helper_arrival_verified_at === null, row);

// A retry from the same place does not upgrade it either.
v = (await db.query(`SELECT public.mark_helper_arrival($1, 29.95, -90.07) AS v`, [J1])).rows[0].v;
row = (await db.query(`SELECT helper_arrival_verified_at FROM jobs WHERE id = $1`, [J1])).rows[0];
check("no job pin: a retry is still a claim", v.verified === false && row.helper_arrival_verified_at === null, { v, row });

// Pinned job, fix at the door: still verified (the 10-08 rule is unchanged).
const J2 = "00000000-0000-0000-0000-000000000002";
await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, latitude, longitude) VALUES ($1, 'Walk the dog', $2, $3, 30.2241, -92.0198)`, [J2, P, H]);
v = (await db.query(`SELECT public.mark_helper_arrival($1, 30.2241, -92.0198) AS v`, [J2])).rows[0].v;
check("pinned job, at the door: still gps_verified", v.basis === "gps_verified" && v.verified === true && v.arrival_established === true, v);

// Crew member on a job with no pin.
const J3 = "00000000-0000-0000-0000-000000000003";
await db.query(`INSERT INTO jobs (id, title, customer_id) VALUES ($1, 'Move a couch', $2)`, [J3, P]);
await db.query(`INSERT INTO group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES ($1, $2, now())`, [J3, C]);
await as(C);
v = (await db.query(`SELECT public.rpc_group_member_mark_arrival($1, 29.95, -90.07) AS v`, [J3])).rows[0].v;
row = (await db.query(`SELECT helper_arrived_at, helper_arrival_verified_at FROM group_job_helpers WHERE job_id = $1`, [J3])).rows[0];
check("crew, no job pin: not verified", v.verified === false && v.basis === "no_job_coordinates", v);
check("crew, no job pin: verified_at stays NULL, arrival recorded", row.helper_arrival_verified_at === null && row.helper_arrived_at !== null, row);

for (const fn of ["mark_helper_arrival", "rpc_group_member_mark_arrival"]) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.a ?? "";
  check(`${fn}: anon cannot execute, authenticated can`, !/\banon=/.test(acl) && /\bauthenticated=X/.test(acl), acl);
}

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
