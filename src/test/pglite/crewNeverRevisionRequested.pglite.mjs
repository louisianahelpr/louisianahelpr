#!/usr/bin/env node
/**
 * PGlite proof for 20261215232119_crew_jobs_never_revision_requested (JOB-496, owner Q7 A).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/crewNeverRevisionRequested.pglite.mjs
 *
 * OLD STATE: a crew job (helper_id null) moved to revision_requested, telling no member. NEW STATE: refused with
 * crew_job_no_revision; a one-Helpr job still moves; applied 3x (replay-safe).
 */
import { PGlite, readMigration, checker } from "./seriesWorld.mjs";

const FIX = readMigration("20261215232119_crew_jobs_never_revision_requested.sql");
const { check, failures } = checker();
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed');
  create table public.jobs (id serial primary key, status public.job_status, is_group_job boolean default false);
  insert into public.jobs (status, is_group_job) values ('in_progress', true), ('in_progress', false);
`);
const crewMoves = async () => {
  try { await db.query(`update public.jobs set status = 'revision_requested' where id = 1`); return true; }
  catch (e) { return String(e.message).includes("crew_job_no_revision") ? false : String(e.message); }
};
check("old state: a crew job enters revision_requested", (await crewMoves()) === true);
await db.query(`update public.jobs set status = 'in_progress' where id = 1`);
for (let i = 0; i < 3; i++) await db.exec(FIX);
check("new state: a crew job is refused revision_requested", (await crewMoves()) === false);
await db.query(`update public.jobs set status = 'revision_requested' where id = 2`);
check("a one-Helpr job still enters revision_requested",
  (await db.query(`select status from public.jobs where id = 2`)).rows[0].status === "revision_requested");
check("the crew job can still move on otherwise", await db.query(`update public.jobs set status = 'disputed' where id = 1`).then(() => true));
if (failures()) process.exit(1);
console.log("crewNeverRevisionRequested: all checks passed");
