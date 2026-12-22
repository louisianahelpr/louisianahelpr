#!/usr/bin/env node
/**
 * PGlite proof for 20261222200102_auto_tip_goes_to_each_crew_member.sql (fix queue 12-03, Q1-11: JOB-363).
 *
 * A paid manual tip from the poster removes that (job, member) from auto_tip_candidates, in the one-Helpr arm and in
 * the crew arm (only the member who was tipped). A manual tip still being paid (pending) or a failed one does not, nor
 * does a tip from someone else; the tip_state column is unchanged.
 *
 *   node src/test/pglite/autoTipSkipsManualTip.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/autoTipSkipsManualTip.pglite.mjs # RED (the 20261019043709 body lists them)
 *   MIGRATION_PATH=<planted copy> node ...                                   # RED on a planted defect
 *
 * World: job_payment_is_funded cut verbatim from 20260907060556; auto_tip_candidates from the migration (or, with
 * NEW_MIGRATION=skip, from 20261019043709). Stubs: resolve_auto_tip (always $5), crew_slot_share_cents (an even split).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261222200102_auto_tip_goes_to_each_crew_member.sql`, "utf8");
const FUNDED = /CREATE OR REPLACE FUNCTION public\.job_payment_is_funded[\s\S]*?\n\$\$;/.exec(readFileSync(`${DIR}20260907060556_gate_helper_award_on_funded_escrow.sql`, "utf8"))[0];

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create type public.auto_tip_mode as enum ('off','percent','fixed');
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create table public.profiles(user_id uuid primary key, auto_tip_mode public.auto_tip_mode not null default 'off', auto_tip_enabled_at timestamptz, auto_tip_cap numeric);
  create table public.jobs(id uuid primary key, customer_id uuid, helper_id uuid, budget numeric, status public.job_status,
    completed_at timestamptz, payment_status text, has_active_dispute boolean default false, dispute_status text,
    is_group_job boolean default false, helpers_needed integer, stripe_payment_intent_id text);
  create table public.group_job_helpers(job_id uuid, helper_id uuid, share_cents integer, slot_no integer);
  create table public.tips(id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, tipper_id uuid, source text,
    payment_status text, amount numeric default 5);
  create table public.payment_refunds(id uuid primary key default gen_random_uuid(), job_id uuid, stripe_payment_intent_id text,
    source text not null, is_partial boolean not null default false);
  create function public.resolve_auto_tip(uuid, numeric) returns numeric language sql as 'select 5::numeric';
  create function public.crew_slot_share_cents(bigint, integer, integer) returns bigint language sql as 'select ($1 / $2)::bigint';
`);
await db.exec(FUNDED);
if (process.env.NEW_MIGRATION === "skip") {
  const old = readFileSync(`${DIR}20261019043709_auto_tip_skips_closed_payment.sql`, "utf8");
  await db.exec(/CREATE OR REPLACE FUNCTION public\.auto_tip_candidates[\s\S]*?\n\$\$;/.exec(old)[0]);
} else {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}

const P = "00000000-0000-4000-8000-0000000000a1", OTHER = "00000000-0000-4000-8000-0000000000a2";
const H = "00000000-0000-4000-8000-0000000000b1", C1 = "00000000-0000-4000-8000-0000000000c1", C2 = "00000000-0000-4000-8000-0000000000c2";
const J = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
await db.exec(`insert into public.profiles values ('${P}', 'percent', now() - interval '30 days', null), ('${OTHER}', 'off', null, null);`);
// Jobs 1-5: one Helpr. 6: a crew of two.
for (const n of [1, 2, 3, 4, 5]) {
  await db.query(`insert into public.jobs (id, customer_id, helper_id, budget, status, completed_at, payment_status)
    values ($1, $2, $3, 100, 'completed', now() - interval '2 hours', 'payout_pending')`, [J(n), P, H]);
}
await db.query(`insert into public.jobs (id, customer_id, helper_id, budget, status, completed_at, payment_status, is_group_job, helpers_needed)
  values ($1, $2, null, 200, 'completed', now() - interval '2 hours', 'payout_pending', true, 2)`, [J(6), P]);
await db.query(`insert into public.group_job_helpers values ($1, $2, 10000, 0), ($1, $3, 10000, 1)`, [J(6), C1, C2]);

const tip = (job, helper, tipper, source, status) => db.query(`insert into public.tips (job_id, helper_id, tipper_id, source, payment_status) values ($1, $2, $3, $4, $5)`, [job, helper, tipper, source, status]);
await tip(J(1), H, P, "manual", "paid");      // tipped by hand at Done: NOT a candidate
await tip(J(2), H, P, "manual", "pending");   // still at checkout: stays a candidate (the edge re-checks before charging)
await tip(J(3), H, P, "manual", "failed");    // the hand tip failed: stays a candidate
await tip(J(4), H, OTHER, "manual", "paid");  // someone else tipped: the poster's auto-tip still runs
// J(5): no tip at all.
await tip(J(6), C1, P, "manual", "paid");     // the poster tipped crew member C1 by hand, not C2

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const rows = (await db.query(`select job_id, helper_id, tip_state from public.auto_tip_candidates()`)).rows;
const has = (job, helper) => rows.some((r) => r.job_id === job && r.helper_id === helper);

ok("JOB-363 a paid manual tip removes the job from auto_tip_candidates (one Helpr)", !has(J(1), H), JSON.stringify(rows));
ok("JOB-363 a manual tip still being paid keeps the job a candidate", has(J(2), H));
ok("JOB-363 a failed manual tip keeps the job a candidate", has(J(3), H));
ok("JOB-363 someone else's tip does not cancel the poster's auto-tip", has(J(4), H));
ok("JOB-363 a job with no tip stays a candidate", has(J(5), H));
ok("JOB-363 crew: the member tipped by hand is not a candidate", !has(J(6), C1), JSON.stringify(rows));
ok("JOB-363 crew: the other member still is", has(J(6), C2), JSON.stringify(rows));
ok("JOB-363 tip_state unchanged ('chargeable' on a funded, undisputed job)", rows.every((r) => r.tip_state === "chargeable"), JSON.stringify(rows));

if (process.env.NEW_MIGRATION !== "skip") {
  const acl = (await db.query(`select proacl::text as a from pg_proc where proname = 'auto_tip_candidates'`)).rows[0]?.a ?? "";
  ok("JOB-363 auto_tip_candidates stays service_role only", !/anon=|authenticated=|(^|[{,])=X\//.test(acl) && /service_role=X/.test(acl), acl);
}

console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
