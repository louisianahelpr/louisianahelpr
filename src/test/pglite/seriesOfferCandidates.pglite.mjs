#!/usr/bin/env node
/**
 * PGlite proof for 20261221202002_series_offer_candidates (JOB-500, JOB-520, audit 2026-12).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/seriesOfferCandidates.pglite.mjs
 *
 * World: seriesWorld.mjs plus the series chain. OLD STATE: an applicant turned down at the first hire cannot be offered
 * a date that opens later, and a poster can offer dates before anyone is hired. NEW STATE: the list and the offer agree,
 * nothing is offered before the first hire, and a one-Helpr series offers only a date its Helpr gave up.
 */
import { PGlite, readMigration, baseSchema, as, checker, refused, USERS, newestFunctionSql } from "./seriesWorld.mjs";

const CHAIN = [
  "20260927012804_recurring_series_end.sql",
  "20260927012805_hired_job_schedule_lock.sql",
  "20260927012806_recurring_split_days.sql",
  "20261001215555_recurring_series_weeks_from_start.sql",
].map(readMigration);
const MINE = "20261221202002_series_offer_candidates.sql";
const { P, A, B, C, X } = USERS;
const { check, failures, fail } = checker();
const J = (n) => `e0000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const server = (db, sql) => as(db, "service_role", null, sql);
const offer = (db, job, who, by = P) => as(db, "authenticated", by, `select public.offer_series_dates('${job}', '${who}') as v`);
const list = (db, job, by = P) => as(db, "authenticated", by, `select * from public.series_offer_candidates('${job}')`);

async function world() {
  const db = new PGlite();
  await db.exec(baseSchema("20260927012804"));
  await db.exec(`alter table public.applications add column if not exists created_at timestamptz default now();
    create or replace function public.member_display_name(text, text) returns text language sql immutable as $f$ select $1 $f$;`);
  for (const m of CHAIN) await db.exec(m);
  await db.exec(newestFunctionSql("offer_series_dates", MINE.slice(0, 14)).sql);
  return db;
}
async function seed(db) {
  const S = (id, split) => `insert into public.jobs (id, title, customer_id, status, date_needed, start_time, recurrence_days, recurrence_weeks, series_split_ok)
    values ('${id}', 'Dog walks', '${P}', 'open', current_date + 3, '09:00', '{0,1,2,3,4,5,6}', 2, ${split});`;
  await db.exec(S(J(1), true) + S(J(2), false) + S(J(3), true));
  // A applies and is hired; B is turned down; C withdraws; X never applied but once finished a job for P.
  await db.exec(`insert into public.applications (job_id, helper_id, status) values
    ('${J(1)}', '${A}', 'accepted'), ('${J(1)}', '${B}', 'rejected'), ('${J(1)}', '${C}', 'withdrawn'),
    ('${J(2)}', '${A}', 'accepted'), ('${J(2)}', '${B}', 'rejected'),
    ('${J(3)}', '${B}', 'pending');
    insert into public.jobs (id, title, customer_id, helper_id, status, date_needed) values ('${J(9)}', 'Old job', '${P}', '${X}', 'completed', current_date - 30);`);
  for (const id of [J(1), J(2)]) {
    await server(db, `update public.jobs set helper_id = '${A}', status = 'accepted', helper_confirmed_at = now() where id = '${id}'`);
  }
}

{
  const db = await world();
  await seed(db);
  const turnedDown = await offer(db, J(1), B);
  const early = await offer(db, J(3), B);
  const red = refused(turnedDown, /not_an_applicant/) && early.ok;
  console.log(`-- OLD STATE ${red ? "RED" : "NOT RED"}: a turned-down applicant is ${turnedDown.err}; before any hire the offer goes through=${early.ok}`);
  if (!red) fail();
  await db.close();
}

const db = await world();
for (let i = 0; i < 3; i++) await db.exec(readMigration(MINE));
await seed(db);
check("migration applies 3x (replay-safe)", true);

let r = await list(db, J(1));
check("the list holds the turned-down applicant and the past Helpr, never the first Helpr or a withdrawn one",
  r.ok && r.rows.map((x) => x.helper_id).join() === [B, X].join() && r.rows[0].applied === true && r.rows[0].waiting === false && r.rows[1].applied === false, r.err ?? JSON.stringify(r.rows));
check("nobody but the poster reads it", refused(await list(db, J(1), B), /not_authorized/));
check("a job that is not a series is refused the same way", refused(await list(db, J(9)), /not_authorized/));

r = await offer(db, J(1), B);
check("the turned-down applicant can be offered the open dates", r.ok && r.rows[0].v.open_dates > 0, r.err);
check("... and so can the past Helpr", (await offer(db, J(1), X)).ok);
check("a withdrawn applicant cannot", refused(await offer(db, J(1), C), /not_an_applicant/));
check("before the first hire nothing is offered", refused(await offer(db, J(3), B), /series_not_hired_yet/));

check("a one-Helpr series offers nothing while its Helpr holds every date", refused(await offer(db, J(2), B), /series_one_helpr/));
const day = (await db.query(`select (current_date + 6)::text d`)).rows[0].d;
r = await as(db, "authenticated", A, `select public.give_up_series_dates('${J(2)}', array['${day}'::date]) as v`);
check("fixture: its Helpr gives one date up", r.ok, r.err);
r = await offer(db, J(2), B);
check("... and exactly that date can be offered", r.ok && r.rows[0].v.open_dates === 1, r.err ?? JSON.stringify(r.rows));

await db.exec(`insert into public.user_blocks values ('${B}', '${P}')`);
check("someone blocked either way leaves the list", !(await list(db, J(1))).rows.some((x) => x.helper_id === B));
await db.exec(`update public.profiles set ban_status = 'permanently_banned' where user_id = '${X}'`);
check("a restricted account leaves the list", (await list(db, J(1))).rows.length === 0);
await db.close();

console.log(failures() ? `\n${failures()} FAILED` : "\nall passed");
process.exit(failures() ? 1 : 0);
