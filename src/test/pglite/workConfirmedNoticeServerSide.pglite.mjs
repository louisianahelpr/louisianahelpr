#!/usr/bin/env node
/**
 * PGlite proof for 20261216233310_work_confirmed_notice_from_the_database (JOB-229).
 *
 *   node src/test/pglite/workConfirmedNoticeServerSide.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/workConfirmedNoticeServerSide.pglite.mjs # RED (no notice)
 *
 *   W1 the poster's stamp writes the Helpr's 'Work confirmed' notice in the same transaction, the template's words
 *   W2 a second write of the stamp (already set) writes nothing more
 *   W3 a job with no Helpr writes nothing
 *   W4 a poster with no name reads "The person who posted this job"
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const THIS = "20261216233310_work_confirmed_notice_from_the_database.sql";
const sql = readFileSync(new URL(`../../../supabase/migrations/${THIS}`, import.meta.url).pathname, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

const P = "00000000-0000-0000-0000-00000000000a", H = "00000000-0000-0000-0000-00000000000b", Q = "00000000-0000-0000-0000-00000000000c";
const J = "00000000-0000-0000-0000-0000000000f1", J2 = "00000000-0000-0000-0000-0000000000f2", J3 = "00000000-0000-0000-0000-0000000000f3";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, title text, poster_confirmed_working_at timestamptz);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text, job_id uuid);
create table public.profiles (user_id uuid primary key, full_name text);
insert into public.profiles values ('${P}', 'Sam Thibodeaux'), ('${Q}', '');
create function public.member_display_name(n text, f text) returns text language sql immutable as $$
  select case when coalesce(btrim(n), '') = '' then f else split_part(btrim(n), ' ', 1) || ' ' || left(split_part(btrim(n), ' ', 2), 1) || '.' end $$;
insert into public.jobs values ('${J}', '${P}', '${H}', 'Rake the yard', null), ('${J2}', '${P}', null, 'Open job', null), ('${J3}', '${Q}', '${H}', '', null);
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(sql);

let fail = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); if (!ok) fail++; };
const rows = async (job) => (await db.query(`select user_id, title, message, type, link, job_id from public.notifications where job_id = $1`, [job])).rows;

await db.exec(`update public.jobs set poster_confirmed_working_at = now() where id = '${J}'`);
const w1 = await rows(J);
check("W1 one notice to the Helpr with the template's words", w1.length === 1 && w1[0].user_id === H && w1[0].title === "Work confirmed"
  && w1[0].message === `Sam confirmed you're working on "Rake the yard". Next: mark it done when you finish.` && w1[0].type === "success"
  && w1[0].link === `/jobs/${J}`, w1);
await db.exec(`update public.jobs set poster_confirmed_working_at = now() where id = '${J}'`);
check("W2 a second stamp write sends nothing more", (await rows(J)).length === 1, await rows(J));
await db.exec(`update public.jobs set poster_confirmed_working_at = now() where id = '${J2}'`);
check("W3 no Helpr, no notice", (await rows(J2)).length === 0, await rows(J2));
await db.exec(`update public.jobs set poster_confirmed_working_at = now() where id = '${J3}'`);
const w4 = await rows(J3);
check("W4 a nameless poster and title read the fallbacks", w4.length === 1 && w4[0].message === `The person who posted this job confirmed you're working on "your job". Next: mark it done when you finish.`, w4);

console.log(fail ? `\n${fail} FAIL` : "\nALL PASS");
process.exit(fail ? 1 : 0);
