#!/usr/bin/env node
/**
 * PGlite proof for 20261221205005_job_not_open_yet (FTU-1757): yes only for a job that waits on its payment and that
 * this member would see once it is paid.
 *
 *   node src/test/pglite/jobNotOpenYet.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/jobNotOpenYet.pglite.mjs    # before: must FAIL
 *   MUTANT=<uid|status|paid|visit|offer|seed|banned|day|block> node ... # a planted defect: must FAIL
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
let mig = readFileSync(fileURLToPath(new URL("../../../supabase/migrations/20261221205005_job_not_open_yet.sql", import.meta.url)), "utf8");
const MUTANTS = {
  uid: ["(SELECT auth.uid()) IS NOT NULL", "true"],
  status: ["j.status::text = 'open'", "true"],
  paid: ["COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')", "true"],
  visit: ["j.parent_job_id IS NULL", "true"],
  offer: ["j.offered_to_helper_id IS NULL OR", "true OR"],
  seed: ["NOT j.is_seed OR", "true OR"],
  banned: ["q.review_state = 'open'", "false"],
  day: ["> now())", "> now() - interval '30 days')"],
  block: ["(b.blocker_id = j.customer_id AND", "(false AND"],
};
if (process.env.MUTANT) {
  const m = MUTANTS[process.env.MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error("mutant did not apply");
  mig = mig.replace(m[0], m[1]);
}
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const POSTER = id(1), HELPR = id(2), OTHER = id(3), BANNED = id(4), BLOCKER = id(5);
const db = new PGlite();
await db.exec(`
  SET TIME ZONE 'UTC';
  create role anon; create role authenticated; create role service_role;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function public.seed_hidden_in_discovery() returns boolean language sql stable as $f$ select true $f$;
  create type job_status as enum ('open', 'accepted', 'completed', 'cancelled');
  create table public.jobs (id uuid primary key, customer_id uuid, status job_status default 'open', payment_status text default 'unpaid',
    parent_job_id uuid, date_needed date default current_date + 3, date_window_end date, start_time time,
    offered_to_helper_id uuid, direct_offer_status text, is_seed boolean not null default false);
  create table public.ban_settlement_queue (user_id uuid, review_state text);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  insert into public.ban_settlement_queue values ('${BANNED}', 'open'), ('${POSTER}', 'done');
  insert into public.user_blocks values ('${BLOCKER}', '${HELPR}');
`);
let n = 10;
const job = async (over = {}) => {
  const row = { id: id(n++), customer_id: POSTER, ...over };
  const keys = Object.keys(row);
  await db.query(`insert into public.jobs (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  return row.id;
};
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);
const ask = async (job_, who = HELPR, role = "authenticated") => {
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${who ?? ""}', false); set role ${role};`);
    return (await db.query(`select public.job_not_open_yet('${job_}') as v`)).rows[0].v;
  } catch (e) { return `error: ${e.message}`; } finally { await db.exec("reset role"); }
};
const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const plain = await job();
check((await ask(plain)) === true, "open and unpaid: yes");
for (const s of ["abandoned", "failed", null]) check((await ask(await job({ payment_status: s }))) === true, `payment ${s}: yes`);
for (const s of ["escrow", "refunded", "cancelled", "chargeback"]) check((await ask(await job({ payment_status: s }))) === false, `payment ${s}: no`);
for (const s of ["accepted", "cancelled"]) check((await ask(await job({ status: s }))) === false, `job ${s}: no`);
check((await ask(await job({ date_needed: day(-5) }))) === false, "day past: no");
check((await ask(await job({ date_needed: day(-5), date_window_end: day(3) }))) === true, "window still running: yes");
check((await ask(await job({ parent_job_id: plain }))) === false, "a repeat visit: no");
check((await ask(await job({ customer_id: null }))) === false, "no poster: no");
const offered = await job({ offered_to_helper_id: HELPR, direct_offer_status: "pending" });
check((await ask(offered)) === true && (await ask(offered, OTHER)) === false, "offered: yes to the one offered, no to anyone else");
check((await ask(await job({ offered_to_helper_id: OTHER, direct_offer_status: "declined" }))) === true, "offer declined: yes");
check((await ask(await job({ is_seed: true }))) === false, "test job: no");
check((await ask(await job({ customer_id: BANNED }))) === false, "banned poster: no");
check((await ask(await job({ customer_id: BLOCKER }))) === false, "poster blocked the caller: no");
check((await ask(id(99))) === false, "no such job: no");
check((await ask(plain, null)) === false, "no uid: no");
check(/permission denied/.test(String(await ask(plain, HELPR, "anon"))), "anon cannot call it");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
