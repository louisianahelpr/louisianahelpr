#!/usr/bin/env node
/**
 * PGlite proof for 20261221203020_helper_other_earnings (JOB-336).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/helperOtherEarnings.pglite.mjs
 *
 * The caller's own PAID tips, cancellation fees, crew block fees and delivery pay, on Louisiana days; nobody else's,
 * nothing unpaid. Applied 3x.
 */
import { PGlite, readMigration, as, checker, refused, USERS } from "./seriesWorld.mjs";

const NAME = "20261221203020_helper_other_earnings.sql";
const { A, B } = USERS;
const { check, failures } = checker();
const J = "11111111-1111-4111-8111-111111111111";
const T = "22222222-2222-4222-8222-222222222222";
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create type public.app_role as enum ('admin','user');
  create function public.has_role(uuid, public.app_role) returns boolean language sql stable as $f$ select false $f$;
  create table public.jobs (id uuid primary key, title text, category text, parish text);
  insert into public.jobs values ('${J}', 'Mow', 'yard_work', null);
  create table public.helpr_tasks (id uuid primary key, title text);
  insert into public.helpr_tasks values ('${T}', 'Couch delivery');
  create table public.tips (id uuid default gen_random_uuid(), job_id uuid, helper_id uuid, amount numeric, payment_status text, created_at timestamptz);
  create table public.cancellation_fee_transfers (id uuid default gen_random_uuid(), job_id uuid, helper_id uuid, helper_amount numeric, status text, created_at timestamptz default now(), paid_at timestamptz);
  create table public.crew_cancellation_fee_shares (id uuid default gen_random_uuid(), job_id uuid, helper_id uuid, share_amount numeric, status text, created_at timestamptz default now(), paid_at timestamptz);
  create table public.crew_block_fees (id uuid default gen_random_uuid(), job_id uuid, helper_id uuid, fee_cents int, status text, created_at timestamptz default now(), paid_at timestamptz);
  create table public.helpr_task_payouts (id uuid default gen_random_uuid(), task_id uuid, helpr_id uuid, pay_cents int, fee_cents int, amount_cents int, status text, created_at timestamptz default now(), executed_at timestamptz);
  -- 03:00 UTC on Jan 1 2027 is still Dec 31 2026 in Louisiana.
  insert into public.tips (job_id, helper_id, amount, payment_status, created_at) values
    ('${J}', '${A}', 10, 'paid', '2027-01-01T03:00Z'), ('${J}', '${A}', 99, 'pending', '2026-06-01'), ('${J}', '${A}', 98, 'failed', '2026-06-01'), ('${J}', '${B}', 97, 'paid', '2026-06-01');
  insert into public.cancellation_fee_transfers (job_id, helper_id, helper_amount, status, paid_at) values ('${J}', '${A}', 22.5, 'paid', '2026-06-02T18:00Z'), ('${J}', '${A}', 50, 'failed', null);
  insert into public.crew_cancellation_fee_shares (job_id, helper_id, share_amount, status, paid_at) values ('${J}', '${A}', 7.25, 'paid', '2026-06-03T18:00Z'), ('${J}', '${A}', 60, 'pending', null);
  insert into public.crew_block_fees (job_id, helper_id, fee_cents, status, paid_at) values ('${J}', '${A}', 1500, 'paid', '2026-06-04T18:00Z'), ('${J}', '${A}', 7000, 'owed', null);
  insert into public.helpr_task_payouts (task_id, helpr_id, pay_cents, fee_cents, amount_cents, status, executed_at) values ('${T}', '${A}', 3000, 370, 2630, 'succeeded', '2026-06-05T18:00Z'), ('${T}', '${A}', 3000, 370, 2630, 'failed', null);
`);
for (let i = 0; i < 3; i++) await db.exec(readMigration(NAME));
check("applies 3x (replay-safe)", true);
const Q = (id, a = "2026-01-01", b = "2026-12-31") => `select kind, date_completed::text d, job_title, parish, gross_budget::float g, platform_fee::float f, net_payout::float n from public.get_helper_other_earnings('${id}', '${a}', '${b}')`;
const mine = await as(db, "authenticated", A, Q(A));
const rows = mine.rows ?? [];
check("five paid rows, newest first, on Louisiana days",
  JSON.stringify(rows.map((r) => [r.kind, r.d, r.n])) === JSON.stringify([["tip", "2026-12-31", 10], ["delivery_pay", "2026-06-05", 26.3], ["crew_block_fee", "2026-06-04", 15], ["cancellation_fee", "2026-06-03", 7.25], ["cancellation_fee", "2026-06-02", 22.5]]),
  JSON.stringify(mine));
check("delivery pay: gross, fee and title", rows[1]?.g === 30 && rows[1]?.f === 3.7 && rows[1]?.job_title === "Couch delivery");
const next = await as(db, "authenticated", A, Q(A, "2027-01-01", "2027-12-31"));
check("a Dec 31 evening tip is not next year's", (next.rows ?? []).length === 0);
check("nobody reads another Helpr's", refused(await as(db, "authenticated", B, Q(A)), /Not authorized/));
check("signed-out callers are refused", refused(await as(db, "anon", null, Q(A)), /permission denied/));
await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
