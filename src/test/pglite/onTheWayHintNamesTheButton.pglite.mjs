#!/usr/bin/env node
/**
 * PGlite proof for 20261203224215_on_the_way_hint_names_the_button (fix queue 1203 Q4-08 review, JOB-612 last step).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/onTheWayHintNamesTheButton.pglite.mjs
 *
 * The world runs the newest definitions before this migration of is_server_context, job_posted_by_seed and
 * helper_mark_on_the_way. OLD STATE: an unconfirmed Helpr's On my way is refused with the Title Case hint
 * "Confirm You'll Be at the Job" (RED). NEW STATE (applied 3x): the same refusal names the button as the card shows it,
 * "Confirm you'll be at the job"; the other refusals, the success path and the grants are unchanged.
 */
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const THIS = "20261203224215_on_the_way_hint_names_the_button.sql";
const BEFORE = THIS.slice(0, 14);
const FIX = readMigration(THIS);
const { P, A, X } = USERS;
const { check, failures, fail } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function auth.role() returns text language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.role', true), '') $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create table public.profiles (user_id uuid primary key, is_seed boolean default false);
  insert into public.profiles (user_id) values ('${P}'), ('${A}'), ('${X}');
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status not null default 'accepted', date_needed date, start_time time,
    helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, helper_on_the_way_at timestamptz);
  create table public.job_tracking (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
    status text, latitude double precision, longitude double precision, created_at timestamptz default now(), updated_at timestamptz);
  grant select, update on public.jobs to authenticated; grant all on public.jobs, public.job_tracking to service_role;
  grant select, insert, update on public.job_tracking to authenticated;
`;
const OLD = ["job_posted_by_seed", "helper_mark_on_the_way"].map((n) => newestFunctionSql(n, BEFORE).sql).join("\n");

const job = (title, offset, dayof) => `insert into public.jobs (title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at, helper_dayof_confirmed_at)
  values ('${title}', '${P}', '${A}', 'accepted', ((now() + interval '${offset}') at time zone 'America/Chicago')::date,
  date_trunc('minute', (now() + interval '${offset}') at time zone 'America/Chicago')::time, now() - interval '3 days', ${dayof ? "now()" : "null"}) returning id`;
const id = async (db, sql) => (await db.query(sql)).rows[0].id;

/** Calls On my way as the Helpr and returns the refusal's code and HINT (or ok). */
async function onTheWay(db, j, uid = A) {
  await db.exec(`set request.jwt.claim.sub = '${uid}'; set role authenticated;`);
  try {
    await db.query(`select public.helper_mark_on_the_way('${j}')`);
    return { ok: true };
  } catch (e) {
    return { ok: false, code: String(e.message).split("\n")[0], hint: e.hint ?? "" };
  } finally {
    await db.exec("reset role; reset request.jwt.claim.sub;");
  }
}

async function world(withFix) {
  const db = new PGlite();
  await db.exec(WORLD + OLD);
  if (withFix) for (let i = 0; i < 3; i++) await db.exec(FIX);
  return db;
}

{
  const db = await world(false);
  const r = await onTheWay(db, await id(db, job("old", "1 hour", false)));
  const red = !r.ok && /helper_not_dayof_confirmed/.test(r.code) && /Confirm You'll Be at the Job/.test(r.hint);
  console.log(`-- OLD STATE ${red ? "RED" : "NOT RED"}: hint was ${JSON.stringify(r.hint)}`);
  if (!red) fail();
  await db.close();
}

const db = await world(true);
check("applies 3x (replay-safe)", true);
let r = await onTheWay(db, await id(db, job("unconfirmed", "1 hour", false)));
check("an unconfirmed Helpr is still refused: helper_not_dayof_confirmed", !r.ok && /helper_not_dayof_confirmed/.test(r.code), r.code);
check("and the hint names the button as the card shows it", r.hint === `Tap "Confirm you'll be at the job" before heading out.`, r.hint);
check("no Title Case button words left", !/Confirm You'll Be/.test(r.hint), r.hint);
r = await onTheWay(db, await id(db, job("early", "5 hours", true)));
check("5 hours early is still refused: on_the_way_too_early", !r.ok && /on_the_way_too_early/.test(r.code), r.code);
const ok = await id(db, job("ok", "90 minutes", true));
r = await onTheWay(db, ok);
check("confirmed, 90 minutes out: taken", r.ok, r.code);
r = await onTheWay(db, ok, X);
check("a stranger is still refused: not_the_assigned_helper", !r.ok && /not_the_assigned_helper/.test(r.code), r.code);
const acl = (await db.query(`select has_function_privilege('authenticated', p.oid, 'EXECUTE') a, has_function_privilege('anon', p.oid, 'EXECUTE') n
  from pg_proc p where p.proname = 'helper_mark_on_the_way'`)).rows[0];
check("grants unchanged: authenticated yes, anon no", acl.a === true && acl.n === false, JSON.stringify(acl));

await db.close();
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
