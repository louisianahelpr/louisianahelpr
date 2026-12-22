#!/usr/bin/env node
/**
 * PGlite proof for 20261221203090_arrival_and_work_started_notices_from_the_database (JOB-276).
 *
 *   node src/test/pglite/arrivalAndWorkStartedNotices.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/arrivalAndWorkStartedNotices.pglite.mjs # RED (no notices)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const THIS = "20261221203090_arrival_and_work_started_notices_from_the_database.sql";
const sql = readFileSync(new URL(`../../../supabase/migrations/${THIS}`, import.meta.url).pathname, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

const id = (n) => `00000000-0000-0000-0000-0000000000${n}`;
const P = id("0a"), H = id("0b"), X = id("0c");
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, title text, status text, poster_confirmed_arrival_at timestamptz);
create table public.job_tracking (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text);
create table public.job_continue_days (id uuid primary key default gen_random_uuid(), job_id uuid, status text);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text, job_id uuid);
create table public.profiles (user_id uuid primary key, full_name text);
insert into public.profiles values ('${P}', 'Sam Thibodeaux'), ('${H}', 'Eli Boudreaux');
create function public.member_display_name(n text, f text) returns text language sql immutable as $$
  select case when coalesce(btrim(n), '') = '' then f else split_part(btrim(n), ' ', 1) || ' ' || left(split_part(btrim(n), ' ', 2), 1) || '.' end $$;
insert into public.jobs values
  ('${id("f1")}', '${P}', '${H}', 'Rake the yard', 'in_progress', null), ('${id("f2")}', '${P}', '${H}', 'Fix a gate', 'accepted', null),
  ('${id("f3")}', '${P}', '${H}', 'Two-day job', 'in_progress', null), ('${id("f4")}', '${P}', null, 'Open', 'open', null),
  ('${id("f5")}', '${P}', '${H}', 'Someone else', 'in_progress', null), ('${id("f6")}', '${X}', '${X}', '', 'in_progress', null);
insert into public.job_continue_days (job_id, status) values ('${id("f3")}', 'set');
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(sql);

let fail = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); if (!ok) fail++; };
const take = async (job) => (await db.query(`delete from public.notifications where job_id = $1 returning user_id, title, message, type, link`, [id(job)])).rows;
const track = (job, helper, status) => db.query(`insert into public.job_tracking (job_id, helper_id, status) values ($1, $2, $3)`, [id(job), helper, status]);
const move = (job, status) => db.query(`update public.job_tracking set status = $2 where job_id = $1`, [id(job), status]);
const confirm = (job) => db.query(`update public.jobs set poster_confirmed_arrival_at = now() where id = $1`, [id(job)]);
let n;

await track("f1", H, "arrived"); await confirm("f1"); n = await take("f1");
check("A1 confirming the arrival tells the Helpr once, in the template's words", n.length === 1 && n[0].user_id === H && n[0].title === "Arrival confirmed"
  && n[0].message === `Sam confirmed you've arrived for "Rake the yard". Next: start the work, and mark it done when you finish.`
  && n[0].type === "success" && n[0].link === `/jobs/${id("f1")}`, n);
await confirm("f1"); n = await take("f1");
check("A2 a second write of the stamp says nothing", n.length === 0, n);
await confirm("f4"); n = await take("f4");
check("A3 a job with no Helpr says nothing", n.length === 0, n);

await move("f1", "working"); n = await take("f1");
check("W1 starting work on a job in progress tells the poster once", n.length === 1 && n[0].user_id === P && n[0].title === "Eli started work"
  && n[0].message === `Eli started work on "Rake the yard". Next: when they mark it done, check the work and tap Approve and release.`
  && n[0].type === "info" && n[0].link === `/jobs/${id("f1")}`, n);
await move("f1", "working"); n = await take("f1");
check("W2 working written again says nothing", n.length === 0, n);
await track("f2", H, "working"); n = await take("f2");
check("W3 a job still accepted says nothing here (the status-change notice does)", n.length === 0, n);
await track("f3", H, "working"); n = await take("f3");
check("W4 a set continue day says nothing here (the check-in notice does)", n.length === 0, n);
await track("f5", X, "working"); n = await take("f5");
check("W5 a tracker that is not the assigned Helpr's says nothing", n.length === 0, n);
await track("f6", X, "working"); n = await take("f6");
check("W6 no name and no title read the fallbacks, and an insert counts", n.length === 1 && n[0].title === "Your Helpr started work"
  && n[0].message.startsWith(`Your Helpr started work on "your job".`), n);
await confirm("f6"); n = await take("f6");
check("A4 a Helpr who already started is asked only to mark it done", n.length === 1
  && n[0].message === `The person who posted this job confirmed you've arrived for "your job". Next: mark it done when you finish.`, n);

console.log(fail ? `\n${fail} FAIL` : "\nALL PASS");
process.exit(fail ? 1 : 0);
