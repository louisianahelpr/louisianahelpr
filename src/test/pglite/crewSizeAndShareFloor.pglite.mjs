#!/usr/bin/env node
/**
 * PGlite proof for 20261215232357_crew_size_and_per_helpr_floor (JOB-045, owner Q18 A).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/crewSizeAndShareFloor.pglite.mjs
 *
 * OLD STATE: a crew of 1, 50 or -3 and a $10 crew of 5 insert. NEW STATE: each is refused; a $20 crew of 2 and a
 * one-Helpr $10 job insert; applied 3x; a database holding a bad row gets the constraints NOT VALID.
 */
import { PGlite, readMigration, checker } from "./seriesWorld.mjs";

const FIX = readMigration("20261215232357_crew_size_and_per_helpr_floor.sql");
const { check, failures } = checker();
const world = `create table public.jobs (id serial primary key, budget numeric, helpers_needed int default 1, is_group_job boolean default false);`;
const ins = async (db, budget, n, crew) => {
  try { await db.query(`insert into public.jobs (budget, helpers_needed, is_group_job) values (${budget}, ${n}, ${crew})`); return true; }
  catch (e) { return /check constraint/.test(String(e.message)) ? false : String(e.message); }
};
{
  const db = new PGlite();
  await db.exec(world);
  check("old state: a crew of 50 inserts", (await ins(db, 1000, 50, true)) === true);
  await db.exec(`delete from public.jobs`);
  for (let i = 0; i < 3; i++) await db.exec(FIX);
  check("crew of 1 refused", (await ins(db, 100, 1, true)) === false);
  check("crew of 50 refused", (await ins(db, 1000, 50, true)) === false);
  check("crew of -3 refused", (await ins(db, 100, -3, true)) === false);
  check("$10 crew of 5 refused ($2 each)", (await ins(db, 10, 5, true)) === false);
  check("$20 crew of 2 inserts", (await ins(db, 20, 2, true)) === true);
  check("$100 crew of 10 inserts", (await ins(db, 100, 10, true)) === true);
  check("one-Helpr $10 job inserts", (await ins(db, 10, 1, false)) === true);
  const v = (await db.query(`select bool_and(convalidated) v from pg_constraint where conname in ('jobs_helpers_needed_range','jobs_crew_share_floor')`)).rows[0].v;
  check("clean table: both constraints VALID", v === true);
}
{
  const db = new PGlite();
  await db.exec(world);
  await db.exec(`insert into public.jobs (budget, helpers_needed, is_group_job) values (10, 5, true)`);
  await db.exec(FIX);
  const v = (await db.query(`select conname, convalidated from pg_constraint where conname = 'jobs_crew_share_floor'`)).rows[0];
  check("a bad existing row: added NOT VALID, not rewritten", v && v.convalidated === false);
}
if (failures()) process.exit(1);
console.log("crewSizeAndShareFloor: all checks passed");
