#!/usr/bin/env node
/**
 * PGlite proof for 20261221202007_job_offer_notice_with_the_offer (JOB-171): the Helpr's "New job offer" notice is
 * written in the same transaction as the offer, so a dropped app call cannot leave an offer nobody was told about.
 *
 *   node src/test/pglite/job171OfferNotice.pglite.mjs                      # after, applied three times
 *   NEW_MIGRATION=skip node src/test/pglite/job171OfferNotice.pglite.mjs   # RED: before it
 *
 * Real: accept_application, job_offer_cutoff, member_display_name (newest in the tree) and the migration itself.
 * Stubbed: are_users_blocked (nobody is blocked here).
 */
import { PGlite, checker, newestFunctionSql, readMigration } from "./seriesWorld.mjs";

const THIS = "20261221202007_job_offer_notice_with_the_offer.sql";
const { check: named, failures } = checker();
const check = (ok, name) => named(name, ok);
const P = "00000000-0000-4000-8000-000000000001";
const H = "00000000-0000-4000-8000-000000000002";
const job = (n) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const app = (n) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;

const db = new PGlite();
await db.exec(`
  do $$ begin create role anon; exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
  do $$ begin create role service_role; exception when duplicate_object then null; end $$;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $f$ select '${P}'::uuid $f$;
  create table public.profiles (user_id uuid primary key, full_name text);
  create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, title text, status text,
    date_needed date, start_time time, response_deadline timestamptz, helper_confirmed_at timestamptz);
  create table public.applications (id uuid primary key, job_id uuid, helper_id uuid, status text, offer_message text);
  create table public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
    response_deadline timestamptz, helper_confirmed_at timestamptz);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text,
    message text, type text, link text, job_id uuid, created_at timestamptz default now());
  create function public.are_users_blocked(uuid, uuid) returns boolean language sql stable as $f$ select false $f$;
  ${["member_display_name", "job_offer_cutoff", "accept_application"].map((n) => newestFunctionSql(n, THIS).sql).join("\n")}
  insert into public.profiles values ('${P}', 'Pat Poster'), ('${H}', 'Hal Helpr');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(readMigration(THIS));

const notices = async (n) => (await db.query(`select * from public.notifications where job_id = $1`, [job(n)])).rows;
const newJob = async (n, title) => db.query(
  `insert into public.jobs (id, customer_id, title, status, date_needed, start_time) values ($1,$2,$3,'open',(now() + interval '5 days')::date,'10:00')`, [job(n), P, title]);

// 1. A one-Helpr hire: accept_application alone, with no app call after it.
await newJob(1, "Mow the lawn");
await db.query(`insert into public.applications values ($1,$2,$3,'pending',null)`, [app(1), job(1), H]);
await db.query(`select public.accept_application($1, now() + interval '6 hours')`, [app(1)]);
let n = await notices(1);
check(n.length === 1, "[fix] accept_application alone writes exactly one offer notice");
check(n[0]?.user_id === H && n[0]?.title === "New job offer" && n[0]?.type === "new_offers" && n[0]?.link === `/jobs/${job(1)}`,
  "[fix] it goes to the Helpr, under the Job offers switch, and opens the job");
check(/^Pat picked you for "Mow the lawn"\. Next: accept by \w{3} \d{1,2}(:\d\d)? [AP]M, or the offer expires\.$/.test(n[0]?.message ?? ""),
  `[fix] the words name the poster, the job and the answer-by time (${n[0]?.message})`);

// 2. A later edit to the same row says nothing again.
await db.query(`update public.jobs set title = 'Mow the big lawn', response_deadline = now() + interval '3 hours' where id = $1`, [job(1)]);
check((await notices(1)).length <= 1, "[keep] later edits to the offer add no second notice");

// 3. A Helpr who booked or accepted by their own tap is not told "you were picked" (no answer-by time on the row).
await newJob(2, "Instant booking");
await db.query(`update public.jobs set status = 'accepted', helper_id = $2, helper_confirmed_at = now() where id = $1`, [job(2), H]);
await newJob(3, "Direct offer accepted");
await db.query(`update public.jobs set status = 'accepted', helper_id = $2 where id = $1`, [job(3), H]);
check((await notices(2)).length === 0 && (await notices(3)).length === 0, "[keep] a booking the Helpr made themselves sends no offer notice");

// 4. A crew hire: the roster row, then its answer-by stamp.
await newJob(4, "Move a piano");
await db.query(`insert into public.group_job_helpers (job_id, helper_id) values ($1,$2)`, [job(4), H]);
check((await notices(4)).length === 0, "[keep] the crew row alone, before its answer-by stamp, says nothing");
await db.query(`update public.group_job_helpers set response_deadline = now() + interval '6 hours' where job_id = $1`, [job(4)]);
await db.query(`update public.group_job_helpers set response_deadline = now() + interval '5 hours' where job_id = $1`, [job(4)]);
n = await notices(4);
check(n.length === 1 && n[0].user_id === H, "[fix] a crew offer writes exactly one notice, to that Helpr");

// 5. The email list knows it.
const mail = process.env.NEW_MIGRATION === "skip" ? null
  : (await db.query(`select public.jobs_notice_email_type('new_offers','New job offer') t`)).rows[0].t;
check(mail === "new_offers", "[fix] the offer is emailed under the Job offers switch");
// The list is one function restated by several migrations; the one applied last must still carry this title.
if (process.env.NEW_MIGRATION !== "skip") {
  await db.exec(newestFunctionSql("jobs_notice_email_type").sql);
  const t = (await db.query(`select public.jobs_notice_email_type('new_offers','New job offer') t`)).rows[0].t;
  check(t === "new_offers", "[keep] the newest definition of the email list still knows it");
}

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
