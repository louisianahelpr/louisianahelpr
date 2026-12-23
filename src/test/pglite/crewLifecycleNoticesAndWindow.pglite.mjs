#!/usr/bin/env node
/**
 * PGlite proof for 20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql (fix queue Q1-29):
 *   JOB-494  a crew member's GPS-verified arrival is established (poster_confirmation_required false,
 *            arrival_established true), on the first tap and on the 'already_verified' retry; the poster's notice
 *            names the member and asks for the tap only for a claim.
 *   JOB-497  the poster hears a member's confirm, on the way and done by name (once each); the part that finishes
 *            the crew sends "Your crew finished" with an approve-by time; the member hears the poster's confirm.
 *   JOB-498  crew "I'm on my way" refuses on_the_way_too_early before start minus 2 hours (no start time: before
 *            the day), seed posters exempt; once one member set out, another who has not can still leave the crew;
 *            a member who set out cannot.
 *
 *   node src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs  # RED
 *
 * World: the six functions from their newest earlier migrations, their helpers loaded or stubbed, then this
 * migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql";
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

const P = "11111111-1111-1111-1111-111111111111"; // poster
const A = "22222222-2222-2222-2222-222222222222"; // crew member Ann
const B = "33333333-3333-3333-3333-333333333333"; // crew member Bo
const SEEDP = "44444444-4444-4444-4444-444444444444"; // seed poster
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested');
CREATE TABLE public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false);
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid,
  status public.job_status default 'accepted', latitude numeric, longitude numeric, payment_status text default 'escrow',
  date_needed date, start_time time, helpers_needed int default 2, is_group_job boolean default true,
  helper_completed_at timestamptz, helper_confirmed_at timestamptz, parent_job_id uuid, recurrence_days int[]);
CREATE TABLE public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
  status text default 'accepted',
  helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
  helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz, poster_confirmed_working_at timestamptz,
  helper_completed_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft integer);
CREATE TABLE public.job_tracking (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text,
  latitude double precision, longitude double precision, created_at timestamptz default now(), updated_at timestamptz);
CREATE TABLE public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE TABLE public.crew_confirm_pending (slot_id uuid primary key, job_id uuid, helper_id uuid);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null,
  message text not null, type text, link text, job_id uuid, created_at timestamptz default clock_timestamp());
CREATE FUNCTION public.group_member_slot(p_job uuid, p_uid uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT id FROM public.group_job_helpers WHERE job_id = p_job AND helper_id = p_uid LIMIT 1 $$;
CREATE FUNCTION public.helper_accept_block_reason(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.helper_accept_missing(p uuid) RETURNS text[] LANGUAGE sql AS $$ SELECT '{}'::text[] $$;
CREATE FUNCTION public.crew_completes_when_hired_done() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.apply_job_denial_consequence(p_user uuid, p_job uuid, p_reason text) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('action', 'strike') $$;
CREATE FUNCTION public.series_release_dates(a uuid, b uuid, c date[], d text, e text, f uuid) RETURNS date[] LANGUAGE sql AS $$ SELECT '{}'::date[] $$;
INSERT INTO public.profiles (user_id, full_name, is_seed) VALUES
  ('${P}', 'Paula Poster', false), ('${A}', 'Ann Arceneaux', false), ('${B}', 'Bo Broussard', false), ('${SEEDP}', 'Seed Poster', true);
`);
for (const fn of ["member_display_name", "is_late_cancellation", "job_posted_by_seed",
  "rpc_group_member_mark_arrival", "rpc_group_member_on_the_way", "rpc_group_member_confirm",
  "rpc_group_member_mark_done", "rpc_poster_confirm_member_arrival", "helper_cancel_booking"]) {
  await db.exec(newestBefore(fn, MIG));
}
// The newest earlier grants on these were authenticated + service_role; give anon one so the restated REVOKE is tested.
await db.exec(`GRANT EXECUTE ON FUNCTION public.rpc_group_member_on_the_way(uuid, double precision, double precision) TO anon;`);

if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
const as = (uid) => db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid]);
const call = async (sql, args) => {
  try { return { v: (await db.query(sql, args)).rows[0]?.v }; } catch (e) { return { err: String(e.message) }; }
};
const notices = async (uid, job) => (await db.query(
  `SELECT title, message, type, link, job_id FROM notifications WHERE user_id = $1 AND job_id = $2 ORDER BY created_at`, [uid, job])).rows;
// A job starting `hours` from now, in Louisiana time.
const startsIn = (hours) => `((now() + interval '${hours} hours') AT TIME ZONE 'America/Chicago')`;

// ── JOB-494: GPS-verified crew arrival is established ─────────────────────────────────────────────────────────
const J1 = "00000000-0000-0000-0000-000000000001";
await db.query(`INSERT INTO jobs (id, title, customer_id, status, latitude, longitude, date_needed, start_time)
  VALUES ($1, 'Move a couch', $2, 'in_progress', 30.2241, -92.0198, ${startsIn(-1)}::date, ${startsIn(-1)}::time)`, [J1, P]);
await db.query(`INSERT INTO group_job_helpers (job_id, helper_id, helper_confirmed_at, helper_on_the_way_at) VALUES ($1, $2, now(), now()), ($1, $3, now(), now())`, [J1, A, B]);
await as(A);
let r = await call(`SELECT public.rpc_group_member_mark_arrival($1, 30.2241, -92.0198) AS v`, [J1]);
check("JOB-494 verified arrival: basis gps_verified", r.v?.basis === "gps_verified", r);
check("JOB-494 verified arrival: no poster tap needed", r.v?.poster_confirmation_required === false, r);
check("JOB-494 verified arrival: arrival established", r.v?.arrival_established === true, r);
r = await call(`SELECT public.rpc_group_member_mark_arrival($1, 30.30, -92.10) AS v`, [J1]);
check("JOB-494 already_verified retry: still established, no tap", r.v?.basis === "already_verified" && r.v?.poster_confirmation_required === false && r.v?.arrival_established === true, r);
let n = await notices(P, J1);
check("JOB-494 verified notice names the member and asks nothing", n.length >= 1 && n[0].title === "Ann A. has arrived" && !/Confirm/.test(n[0].message), n);
// Bo taps from far away: a claim.
await as(B);
r = await call(`SELECT public.rpc_group_member_mark_arrival($1, 31.5, -93.5) AS v`, [J1]);
check("JOB-494 too far: still a claim (tap needed)", r.v?.basis === "too_far" && r.v?.poster_confirmation_required === true && r.v?.arrival_established === false, r);
n = (await notices(P, J1)).filter((x) => /Bo B\./.test(x.title));
check("JOB-494 claim notice names Bo and asks for the tap", n.length === 1 && n[0].title === "Is Bo B. at the door?" && /Confirm they've arrived/.test(n[0].message), n);

// ── JOB-497: the poster confirms Bo's arrival; Bo hears it, once ───────────────────────────────────────────────
await as(P);
r = await call(`SELECT public.rpc_poster_confirm_member_arrival($1, $2) AS v`, [J1, B]);
r = await call(`SELECT public.rpc_poster_confirm_member_arrival($1, $2) AS v`, [J1, B]);
n = await notices(B, J1);
check("JOB-497 member hears the poster confirmed them, once", n.length === 1 && /Paula P\. confirmed you arrived/.test(n[0].message) && /finish your part/.test(n[0].message) && n[0].link === `/jobs?job=${J1}`, n);

// ── JOB-497: done, part then crew ──────────────────────────────────────────────────────────────────────────────
await db.query(`DELETE FROM notifications`);
await as(A);
r = await call(`SELECT public.rpc_group_member_mark_done($1) AS v`, [J1]);
check("mark_done (Ann): part done, crew not complete", r.v?.job_complete === false, r);
n = await notices(P, J1);
check("JOB-497 poster hears Ann finished her part", n.length === 1 && n[0].title === "Ann A. finished their part" && /Next: confirm their work/.test(n[0].message) && n[0].type === "work_status", n);
await as(B);
r = await call(`SELECT public.rpc_group_member_mark_done($1) AS v`, [J1]);
check("mark_done (Bo): the crew completes", r.v?.job_complete === true, r);
n = await notices(P, J1);
check("JOB-497 the last part sends ONE 'Your crew finished' with an approve-by time", n.length === 2 && n[1].title === "Your crew finished" && /approve by \w{3}, \w{3} \d{1,2} at \d{1,2}:\d{2} [AP]M/.test(n[1].message), n);

// ── JOB-497 + JOB-498: confirm and on the way ──────────────────────────────────────────────────────────────────
const J2 = "00000000-0000-0000-0000-000000000002";
await db.query(`INSERT INTO jobs (id, title, customer_id, status, date_needed, start_time) VALUES ($1, 'Rake the yard', $2, 'accepted', ${startsIn(5)}::date, ${startsIn(5)}::time)`, [J2, P]);
await db.query(`INSERT INTO group_job_helpers (job_id, helper_id) VALUES ($1, $2), ($1, $3)`, [J2, A, B]);
await as(A);
await call(`SELECT public.rpc_group_member_confirm($1) AS v`, [J2]);
await call(`SELECT public.rpc_group_member_confirm($1) AS v`, [J2]);
await as(B);
await call(`SELECT public.rpc_group_member_confirm($1) AS v`, [J2]);
n = await notices(P, J2);
check("JOB-497 poster hears each confirm once, by name", n.length === 2 && n[0].title === "Ann A. confirmed their spot" && n[1].title === "Bo B. confirmed their spot", n);

await as(A);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J2]);
check("JOB-498 on the way 5 hours before the start is refused", /on_the_way_too_early/.test(r.err ?? ""), r);
// Move the start to 90 minutes from now: inside the window.
await db.query(`UPDATE jobs SET date_needed = ${startsIn(1.5)}::date, start_time = ${startsIn(1.5)}::time WHERE id = $1`, [J2]);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J2]);
check("JOB-498 on the way inside 2 hours works", !!r.v?.helper_on_the_way_at, r);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J2]);
n = (await notices(P, J2)).filter((x) => x.type === "transit_updates");
check("JOB-497 poster hears 'Ann A. is on the way' once", n.length === 1 && n[0].title === "Ann A. is on the way" && n[0].link === `/posts?job=${J2}`, n);
const st = (await db.query(`SELECT status::text AS s FROM jobs WHERE id = $1`, [J2])).rows[0].s;
check("the crew moved to in_progress on Ann's tap", st === "in_progress", st);

// ── JOB-498: Bo has not set out and can still leave; Ann cannot ────────────────────────────────────────────────
await as(B);
r = await call(`SELECT public.helper_cancel_booking($1) AS v`, [J2]);
check("JOB-498 Bo (not set out) can leave an in_progress crew", !r.err && r.v?.action !== undefined, r);
const left = (await db.query(`SELECT count(*)::int AS c FROM group_job_helpers WHERE job_id = $1 AND helper_id = $2`, [J2, B])).rows[0].c;
check("JOB-498 Bo's slot is gone", left === 0, left);
n = (await notices(P, J2)).filter((x) => x.title === "A Helpr left your crew");
check("JOB-498 the poster is told the rest of the crew is still on", n.length === 1 && /rest of your crew is still on/.test(n[0].message), n);
// Q1-29 review: an in_progress crew cannot take a new hire (accept_group_application admits open/accepted only),
// so this notice must not promise one.
check("JOB-498 the in_progress leave notice makes no hiring promise", n.length === 1 && !/hire someone/.test(n[0].message) && /share is refunded to you once the job is done/.test(n[0].message), n);
await as(A);
r = await call(`SELECT public.helper_cancel_booking($1) AS v`, [J2]);
check("JOB-498 Ann (set out) cannot leave", /not_cancellable/.test(r.err ?? ""), r);

// ── JOB-498: no start time = allowed from the job's day; seed posters exempt ───────────────────────────────────
const J3 = "00000000-0000-0000-0000-000000000003";
await db.query(`INSERT INTO jobs (id, title, customer_id, status, date_needed) VALUES ($1, 'Paint a fence', $2, 'accepted', ((now() AT TIME ZONE 'America/Chicago')::date + 1))`, [J3, P]);
await db.query(`INSERT INTO group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES ($1, $2, now())`, [J3, A]);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J3]);
check("JOB-498 no start time, tomorrow: refused", /on_the_way_too_early/.test(r.err ?? ""), r);
await db.query(`UPDATE jobs SET date_needed = (now() AT TIME ZONE 'America/Chicago')::date WHERE id = $1`, [J3]);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J3]);
check("JOB-498 no start time, today: allowed", !!r.v?.helper_on_the_way_at, r);
const J4 = "00000000-0000-0000-0000-000000000004";
await db.query(`INSERT INTO jobs (id, title, customer_id, status, date_needed, start_time) VALUES ($1, 'Seed job', $2, 'accepted', ${startsIn(30)}::date, ${startsIn(30)}::time)`, [J4, SEEDP]);
await db.query(`INSERT INTO group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES ($1, $2, now())`, [J4, A]);
r = await call(`SELECT public.rpc_group_member_on_the_way($1, NULL, NULL) AS v`, [J4]);
check("JOB-498 seed poster's job is exempt (as the single job's)", !!r.v?.helper_on_the_way_at, r);

for (const fn of ["rpc_group_member_mark_arrival", "rpc_group_member_on_the_way", "rpc_group_member_confirm",
  "rpc_group_member_mark_done", "rpc_poster_confirm_member_arrival", "helper_cancel_booking"]) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.a ?? "";
  check(`${fn}: anon cannot execute, authenticated can`, !/\banon=/.test(acl) && /\bauthenticated=X/.test(acl), acl);
}

// ── JOB-508 (20261222200206): "approved on its own by <time>" only on a crew job the 24-hour rule covers ──────────
// CREW_NOTICE_NO_START_DATE=1 takes the posting-date condition out of rpc_group_member_mark_done (expect a FAIL).
{
  const RULE = "20261222200206_early_crew_member_approved_alone.sql";
  await db.exec(`ALTER TABLE public.jobs ADD COLUMN created_at timestamptz DEFAULT now();
    ALTER TABLE public.group_job_helpers ADD COLUMN IF NOT EXISTS share_cents integer DEFAULT 5000, ADD COLUMN IF NOT EXISTS slot_no integer DEFAULT 1;`);
  await db.exec(newestBefore("crew_member_approval_window", "99999999999999"));
  await db.exec(/DO \$do\$[\s\S]*?\$do\$;/.exec(readFileSync(`${dir}${RULE}`, "utf8"))[0]);
  let markDone = newestBefore("rpc_group_member_mark_done", "99999999999999");
  if (process.env.CREW_NOTICE_NO_START_DATE) {
    const cut = markDone.replace(/\s+AND v_job\.created_at >= public\.crew_auto_approval_since\(\)/, "");
    if (cut === markDone) throw new Error("the start-date condition moved: fix this RED mode");
    markDone = cut;
  }
  await db.exec(markDone);
  for (const [id, posted, promised] of [
    ["00000000-0000-0000-0000-000000000005", "public.crew_auto_approval_since() - interval '1 second'", false],
    ["00000000-0000-0000-0000-000000000006", "public.crew_auto_approval_since()", true],
  ]) {
    await db.query(`INSERT INTO jobs (id, title, customer_id, status, helper_confirmed_at, created_at) VALUES ($1, 'Mow', $2, 'in_progress', now(), ${posted})`, [id, P]);
    await db.query(`INSERT INTO group_job_helpers (job_id, helper_id, helper_confirmed_at, helper_on_the_way_at, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, poster_confirmed_working_at)
      SELECT $1, h, now(), now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours' FROM unnest(ARRAY[$2, $3]::uuid[]) h`, [id, A, B]);
    await as(A);
    r = await call(`SELECT public.rpc_group_member_mark_done($1) AS v`, [id]);
    n = await notices(P, id);
    const said = /Next: confirm their work by .+ it's approved on its own/.test(n[0]?.message ?? "");
    check(promised ? "JOB-508 posted since the start date: the notice names the time" : "JOB-508 posted before it: the notice asks for the poster's tap and promises no time",
      n.length === 1 && (promised ? said : /Next: confirm their work\.$/.test(n[0].message)), r.err ?? n);
  }
}

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
