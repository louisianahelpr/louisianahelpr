#!/usr/bin/env node
/**
 * PGlite proof for 20261228114924 (GRO-03, GRO-14): how many reached Helprs are within 30 miles, and how many unlisted
 * members applied for a kind of work. Counts only, true at their edges.
 *
 *   node src/test/pglite/reachNearAndApplied.pglite.mjs                     # after (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/reachNearAndApplied.pglite.mjs  # RED: before it
 *
 * member_places is the real one (20261226052719). Stubbed: auth.uid(), require_feature, is_test_member,
 * member_under_18, get_parish_for_zip; the tables hold the columns read.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const PLACES = readFileSync(`${MIG_DIR}20261226052719_member_place_from_zip_or_parish.sql`, "utf8");
const THIS = readFileSync(`${MIG_DIR}20261228114924_job_answers_near_you_and_who_applied.sql`, "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = id(1), TEST = id(2);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
  create function public.require_feature(k text) returns void language plpgsql as $f$ begin
    if current_setting('test.off', true) = 'yes' then raise exception 'feature_disabled' using errcode = '42501'; end if; end $f$;
  create table public.profiles (user_id uuid primary key, latitude numeric, longitude numeric, zip_code text, parish text, location text,
    skills text, email_verified boolean default true, anonymized_at timestamptz, ban_status text, is_seed boolean default false);
  create table public.jobs (id uuid primary key default gen_random_uuid(), customer_id uuid, latitude numeric, longitude numeric, parish text,
    category text, is_seed boolean default false);
  create table public.applications (job_id uuid, helper_id uuid);
  create table public.job_match_queue (job_id uuid, user_id uuid, status text);
  create function public.is_test_member(p uuid) returns boolean language sql stable as $f$ select p = '${TEST}'::uuid $f$;
  create function public.member_under_18(p uuid) returns boolean language sql stable as $f$ select p = '${id(99)}'::uuid $f$;
  create function public.get_parish_for_zip(p_zip text) returns text language sql stable as $f$ select null::text $f$;
`);
await db.exec(PLACES);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(THIS);

const ask = async (uid, sql) => {
  await db.exec(`select set_config('test.uid', '${uid ?? ""}', false)`);
  try { return (await db.query(sql)).rows; } catch (e) { return { error: e.message }; }
};

// 1. A New Orleans job, sent to one member in New Orleans, two in Iberia and a test account in New Orleans.
const NOLA = id(500), NOPLACE = id(501);
await db.exec(`
  insert into public.profiles (user_id, parish) values ('${id(10)}', 'Orleans'), ('${id(11)}', 'Iberia'), ('${id(12)}', 'Iberia'), ('${TEST}', 'Orleans'), ('${id(13)}', null);
  insert into public.jobs (id, customer_id, latitude, longitude, parish) values ('${NOLA}', '${POSTER}', 29.95, -90.07, 'Orleans'), ('${NOPLACE}', '${POSTER}', null, null, null);
  insert into public.job_match_queue (job_id, user_id, status) values
    ('${NOLA}', '${id(10)}', 'sent'), ('${NOLA}', '${id(10)}', 'sent'), ('${NOLA}', '${id(11)}', 'sent'), ('${NOLA}', '${id(12)}', 'sent'),
    ('${NOLA}', '${TEST}', 'sent'), ('${NOLA}', '${id(13)}', 'sent'), ('${NOPLACE}', '${id(10)}', 'sent');`);
const near = async (uid, job) => { const r = await ask(uid, `select public.get_job_match_reach_near('${job}') n`); return r.error ?? r[0].n; };
check((await near(POSTER, NOLA)) === 1, "[fix] 1 of the 4 reached is within 30 miles (counted once; not the test account, not the one with no place)");
check((await near(id(10), NOLA)) === null, "[fix] another member reads nothing");
check((await near(null, NOLA)) === null, "[fix] signed out reads nothing");
check((await near(POSTER, NOPLACE)) === null, "[fix] a job with no place says nothing");
await db.exec("select set_config('test.off', 'yes', false)");
check(/feature_disabled/.test(String(await near(POSTER, NOLA))), "[fix] the switch off refuses");
await db.exec("select set_config('test.off', '', false)");

// 2. Applied for yard work and not listed: 3 real members, and seven who never count.
const yard = id(600);
await db.exec(`insert into public.jobs (id, customer_id, parish, category) values ('${yard}', '${POSTER}', 'Iberia', 'yard_work')`);
const person = (n, cols = "", vals = "") => db.exec(`insert into public.profiles (user_id, parish, location ${cols}) values ('${id(n)}', 'Iberia', 'New Iberia, LA' ${vals});
  insert into public.applications values ('${yard}', '${id(n)}')`);
await person(300); await person(301);
await person(302, ", skills", ", 'Yard work'"); await person(303, ", ban_status", ", 'banned'"); await person(304, ", email_verified", ", false");
await person(305, ", anonymized_at", ", now()"); await person(306, ", is_seed", ", true"); await person(99);
await db.exec(`insert into public.applications values ('${yard}', '${TEST}')`);
const applied = async (c, t) => { const r = await ask(null, `select public.helprs_applied_count(${c ? `'${c}'` : "null"}, ${t ? `'${t}'` : "null"}) n`); return r.error ?? r[0].n; };
check((await applied("yard_work", null)) === 0, "[fix] two people are never a number");
await person(307);
check((await applied("yard_work", null)) === 3, "[fix] listed, banned, unconfirmed, deleted, seed, under-18 and test members are not counted");
check((await applied("cleaning", null)) === 0, "[fix] another kind of work: none");
check((await applied("yard_work", "New Iberia")) === 3 && (await applied(null, "Iberia Parish, LA")) === 3, "[fix] by town or parish, typed as people type it");
check((await applied("yard_work", "Baton Rouge")) === 0 && (await applied("yard_work", "%")) === 0, "[fix] another town: none; a % is a letter, not a wildcard");

const acl = (await db.query(`select proname, proacl::text a from pg_proc where proname in ('get_job_match_reach_near','helprs_applied_count')`)).rows;
const of = (n) => acl.find((r) => r.proname === n)?.a ?? "";
check(acl.length === 2 && acl.every((r) => !/[{,]=X/.test(r.a)) && !/anon=/.test(of("get_job_match_reach_near")) && /anon=X/.test(of("helprs_applied_count")),
  "[fix] never PUBLIC; the near count is for signed-in members only");

console.log(failures ? `${failures} FAILED` : "all pass");
process.exit(failures ? 1 : 0);
