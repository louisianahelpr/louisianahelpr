#!/usr/bin/env node
/**
 * PGlite proof for 20261215234942_series_date_holders_keep_the_series (JOB-501, accept half of JOB-500).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/seriesDateHoldersKeepTheSeries.pglite.mjs
 *
 * The OLD bodies (complete_job_accept from 20261021061341, get_jobs_for_my_applications from 20261208035957, both
 * identical to prod on 2026-12-15) run first: RED, the date holder is turned down and loses the series. Then this
 * migration 3x: GREEN. Stubs (not under test): member_display_name, job_payment_is_funded, user_may_see_job_address,
 * the mask functions and crew_spots_open.
 */
import { PGlite, readMigration, checker, USERS } from "./seriesWorld.mjs";

const fnOf = (file, head, end) => { const s = readMigration(file); const a = s.indexOf(head); return s.slice(a, s.indexOf(end, a) + end.length); };
const OLD_ACCEPT = fnOf("20261021061341_member_display_name.sql", "CREATE OR REPLACE FUNCTION public.complete_job_accept(p_job_id uuid)", "$fn$;");
const OLD_LIST = fnOf("20261208035957_job_text_masked_for_everyone_but_the_poster.sql", "CREATE OR REPLACE FUNCTION public.get_jobs_for_my_applications()", "$function$;");
const FIX = readMigration("20261215234942_series_date_holders_keep_the_series.sql");
const { P, A, X } = USERS;
const H = "44444444-4444-4444-4444-444444444444"; // a third applicant, no dates
const { check, failures } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled');
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, description text, special_requirements text,
    materials_note text, customer_id uuid, helper_id uuid, status public.job_status, location text, latitude numeric, longitude numeric,
    offered_to_helper_id uuid, is_group_job boolean default false, helper_confirmed_at timestamptz, response_deadline timestamptz,
    payment_status text default 'escrow', series_split_ok boolean default false, is_recurring boolean default false, parent_job_id uuid);
  create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text, updated_at timestamptz);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid);
  create table public.profiles (user_id uuid primary key, full_name text);
  create table public.group_job_helpers (job_id uuid, helper_id uuid);
  create table public.series_visit_holds (parent_job_id uuid, visit_date date, helper_id uuid);
  create table public.series_date_offers (parent_job_id uuid, helper_id uuid);
  create function public.member_display_name(n text, d text) returns text language sql as $f$ select coalesce(n, d) $f$;
  create function public.job_payment_is_funded(s text) returns boolean language sql as $f$ select true $f$;
  create function public.user_may_see_job_address(j uuid, u uuid) returns boolean language sql as
    $f$ select exists (select 1 from public.jobs where id = j and (customer_id = u or helper_id = u)) $f$;
  create function public.mask_job_location(l text) returns text language sql as $f$ select 'Lafayette' $f$;
  create function public.mask_guest_contact(t text) returns text language sql as $f$ select t $f$;
  create function public.crew_spots_open(j uuid) returns int language sql as $f$ select 0 $f$;
`;
async function measure(db, split) {
  await db.exec(`delete from public.jobs; delete from public.applications; delete from public.notifications;
    delete from public.series_visit_holds; delete from public.series_date_offers;`);
  const id = (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, location, is_recurring, series_split_ok)
    values ('Weekly mow', '${P}', '${A}', 'accepted', '12 Oak St', true, ${split}) returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ($1, '${A}', 'accepted'), ($1, '${X}', 'pending'), ($1, '${H}', 'pending')`, [id]);
  await db.query(`insert into public.series_visit_holds values ($1, current_date + 14, '${X}')`, [id]);
  await db.query(`select public.complete_job_accept($1)`, [id]);
  const st = async (u) => (await db.query(`select status from public.applications where job_id = $1 and helper_id = $2`, [id, u])).rows[0].status;
  await db.exec(`set request.jwt.claim.sub = '${X}'`);
  const listed = (await db.query(`select id, location from public.get_jobs_for_my_applications()`)).rows;
  await db.exec(`reset request.jwt.claim.sub`);
  const told = (await db.query(`select title from public.notifications where user_id = '${X}'`)).rows.map((r) => r.title);
  return { holder: await st(X), other: await st(H), listed, told };
}

const db = new PGlite();
await db.exec(WORLD + OLD_ACCEPT + OLD_LIST);
const before = await measure(db, false);
check("RED: the date holder is turned down", before.holder === "rejected", before.holder);
check("RED: the series is gone from the date holder's list", before.listed.length === 0, JSON.stringify(before.listed));
for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);
const one = await measure(db, false);
check("one-Helpr series: the date holder stays pending", one.holder === "pending", one.holder);
check("one-Helpr series: an applicant with no dates is still turned down", one.other === "rejected", one.other);
check("the date holder still sees the series, address masked", one.listed.length === 1 && one.listed[0].location === "Lafayette", JSON.stringify(one.listed));
const split = await measure(db, true);
check("split-days series: every other applicant stays pending", split.holder === "pending" && split.other === "pending", JSON.stringify(split));
check("split-days series: told the first visit is filled", split.told.includes("First visit filled"), JSON.stringify(split.told));
if (failures()) process.exit(1);
console.log("seriesDateHoldersKeepTheSeries: all checks passed");
