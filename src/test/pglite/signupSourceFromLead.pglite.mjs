#!/usr/bin/env node
/**
 * PGlite proof for 20261228113311 (GRO-05, GRO-19): a member's source comes from the lead saved where they signed up,
 * not from the browser the confirm link opened in; and visits per email are counted for admins only.
 *
 *   node src/test/pglite/signupSourceFromLead.pglite.mjs                     # after (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/signupSourceFromLead.pglite.mjs  # RED: before it
 *
 * The base migration (20261031220447) is applied for real. Stubbed: auth.uid(), has_role, is_test_subject,
 * signup_leads / analytics_events_real / email_send_log cut to the columns read.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const BASE = readFileSync(`${MIG_DIR}20261031220447_member_signup_source_report.sql`, "utf8");
const THIS = readFileSync(`${MIG_DIR}20261228113311_sign_up_source_from_the_lead_and_email_visits.sql`, "utf8");
const SKIP = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ADMIN = id(1);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text, created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create type public.app_role as enum ('admin', 'user');
  create table public.profiles (user_id uuid primary key, is_seed boolean default false, anonymized_at timestamptz);
  create function public.has_role(p_user uuid, p_role public.app_role) returns boolean language sql stable as
    $f$ select p_user = '${ADMIN}'::uuid $f$;
  create function public.is_test_subject(p uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.is_test_member(p uuid) returns boolean language sql stable as $f$ select p = '${id(30)}'::uuid $f$;
  create table public.jobs (id uuid, customer_id uuid, is_seed boolean, created_at timestamptz);
  create table public.declutter_items (id uuid, seller_id uuid, is_seed boolean, live_at timestamptz);
  create table public.signup_leads (email text primary key, source text);
  create table public.analytics_events_real (user_id uuid, event text, properties jsonb, created_at timestamptz default now());
  create table public.email_send_log (template_name text, status text, created_at timestamptz default now());
`);
await db.exec(BASE);
const person = async (n, email, lead) => {
  await db.exec(`insert into auth.users (id, email) values ('${id(n)}', '${email}')`);
  if (lead) await db.exec(`insert into public.signup_leads values (lower('${email}'), '${lead}')`);
};
// Stored before the fix: Facebook as direct, direct as the Gmail app, and two that were right.
await person(10, "a@mail.la", "facebook.com");
await person(11, "b@mail.la", "direct");
await person(12, "c@mail.la", "facebook.com");
await person(13, "d@mail.la", null);
await db.exec(`insert into public.member_signup_sources (user_id, source, campaign) values
  ('${id(10)}', 'direct', null), ('${id(11)}', 'com.google.android.gm', null), ('${id(12)}', 'google', 'spring'), ('${id(13)}', 'direct', null)`);

if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(THIS);

const one = async (n) => (await db.query(`select source, campaign from public.member_signup_sources where user_id = '${id(n)}'`)).rows[0];
const as = async (uid, sql) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return (await db.query(sql)).rows; } catch (e) { return { error: e.message }; }
};
const record = async (n, source, campaign = null) => {
  await as(id(n), `select public.record_my_signup_source('${source}', ${campaign ? `'${campaign}'` : "null"})`);
  return one(n);
};

check((await one(10)).source === "facebook.com", "[fix] a stored 'direct' with a Facebook lead is put right");
check((await one(11)).source === "direct", "[fix] a stored mail app is put back to where they signed up");
check((await one(12)).source === "google" && (await one(12)).campaign === "spring", "[keep] a real source is never replaced");
check((await one(13)).source === "direct", "[keep] with no lead, direct stays direct");

await person(20, "E@mail.la", "l.facebook.com");
check((await record(20, "direct")).source === "l.facebook.com", "[fix] confirmed in another browser: the lead's source (email in capitals too)");
await person(21, "f@mail.la", "lm.facebook.com");
const viaOurEmail = await record(21, "email", "signup_lead_reminder");
check(viaOurEmail.source === "lm.facebook.com" && viaOurEmail.campaign === null, "[fix] came back through our own email: the lead's source, no campaign");
await person(22, "g@mail.la", "facebook.com");
check((await record(22, "mail.yahoo.com")).source === "facebook.com", "[fix] a webmail page is a mailbox, not a source");
await person(23, "h@mail.la", "direct");
const tagged = await record(23, "facebook", "post-12");
check(tagged.source === "facebook" && tagged.campaign === "post-12", "[keep] a tagged link beats a 'direct' lead");
await person(24, "i@mail.la", null);
check((await record(24, "com.google.android.gm")).source === "com.google.android.gm", "[keep] a mail app with no lead stays as it was");

await db.exec(`
  insert into public.email_send_log (template_name, status) values ('come_back_2', 'sent'), ('come_back_2', 'sent'), ('come_back_2', 'failed'), ('signup', 'sent');
  insert into public.analytics_events_real (user_id, event, properties) values
    ('${id(10)}', 'page_load', '{"utm_source":"email","utm_campaign":"come_back_2"}'),
    ('${id(10)}', 'page_load', '{"utm_source":"email","utm_campaign":"come_back_2"}'),
    (null, 'page_load', '{"utm_source":"email","utm_campaign":"come_back_2"}'),
    ('${id(30)}', 'page_load', '{"utm_source":"email","utm_campaign":"come_back_2"}'), -- a test account
    ('${id(11)}', 'job_posted', '{"utm_source":"email","utm_campaign":"come_back_2"}'),
    ('${id(11)}', 'page_load', '{"utm_source":"facebook","utm_campaign":"come_back_2"}'),
    ('${id(11)}', 'page_load', '{"utm_source":"email","utm_campaign":"a person@mail.la"}');
  insert into public.analytics_events_real (user_id, event, properties, created_at) values
    ('${id(12)}', 'page_load', '{"utm_source":"email","utm_campaign":"come_back_2"}', now() - interval '60 days');`);
const report = await as(ADMIN, "select email_name, sent::int, visits::int, members::int from public.admin_email_visit_report(30)");
check(JSON.stringify(report) === JSON.stringify([{ email_name: "come_back_2", sent: 2, visits: 3, members: 1 }]),
  `[fix] one line per email: sent, visits, members (${JSON.stringify(report)})`);
const refused = await as(id(10), "select * from public.admin_email_visit_report(30)");
check(/admin only/.test(refused.error ?? ""), "[fix] a member is refused");
const acl = (await db.query(`select proname, proacl::text a from pg_proc where proname in ('admin_email_visit_report','signup_source_is_the_mailbox','record_my_signup_source') order by 1`)).rows;
check(acl.length === 3 && acl.every((r) => !/anon=/.test(r.a) && !/[{,]=X/.test(r.a)), "[fix] nobody signed out can call any of them");

console.log(failures ? `${failures} FAILED` : "all pass");
process.exit(failures ? 1 : 0);
