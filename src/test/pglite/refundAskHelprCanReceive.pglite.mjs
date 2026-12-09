#!/usr/bin/env node
/**
 * PGlite proof for 20261209043205_refund_ask_helpr_can_receive (JOB-454, fix queue 1203 packet Q1-11).
 *
 *   node src/test/pglite/refundAskHelprCanReceive.pglite.mjs                    # AFTER: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/refundAskHelprCanReceive.pglite.mjs # RED: the chain without it
 *
 * World: seriesWorld.mjs, plus the NEWEST definitions of require_feature, feature_enabled_for and
 * feature_enabled_for_user (read from the migrations, not retyped). Stubbed, and said so: auth.uid() (the JWT
 * claim) and has_role (no admins), from seriesWorld.
 *
 * Checks: the poster of a job whose hired Helpr has the switch hears TRUE; the poster of a job whose hired Helpr
 * does not hears FALSE (the chip stays hidden, so the form is never filled in and then refused); someone who did not
 * post the job hears FALSE; a NULL job is FALSE; an ordinary account is refused by the switch; anon cannot call it;
 * when the switch is on for everyone, the same Helpr reads TRUE.
 */
import { PGlite, readMigration, baseSchema, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FIX_FILE = "20261209043205_refund_ask_helpr_can_receive.sql";
const BEFORE = FIX_FILE.slice(0, 14);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running the chain without the fix (expect FAILs)`);
const { P, A, X } = USERS; // P posts (tester), A a tester Helpr, X an ordinary member
const { check, failures } = checker();
const J = (n) => `d0000000-0000-0000-0000-0000000004${String(n).padStart(2, "0")}`;

const db = new PGlite();
// The jobs world as of the refund requests migration (the newer chain reads columns this world has no need of);
// the three switch functions are the NEWEST ones, read below.
await db.exec(baseSchema("20261021102943"));
await db.exec(`
  create table public.feature_switches (key text primary key, audience text not null default 'off', description text not null,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  insert into public.feature_switches (key, audience, description) values ('refund_requests', 'testers', 'refund requests');
  create table public.test_accounts (user_id uuid primary key, enrolled_at timestamptz default now(), note text);
  insert into public.test_accounts (user_id) values ('${P}'), ('${A}');
  create table public.store_review_accounts (user_id uuid primary key, note text, created_at timestamptz not null default now());
  create table public.feature_switch_members (key text not null, user_id uuid not null, primary key (key, user_id));
`);
for (const n of ["feature_enabled_for_user", "feature_enabled_for", "require_feature"]) await db.exec(newestFunctionSql(n, BEFORE).sql);
await db.exec(`
  insert into public.jobs (id, title, budget, customer_id, helper_id, status, payment_status, date_needed, start_time,
                           is_group_job, helpers_needed, estimated_hours)
  values ('${J(1)}', 'Tester Helpr',   40, '${P}', '${A}', 'in_progress', 'escrow', current_date - 1, '10:00', false, 1, 2),
         ('${J(2)}', 'Ordinary Helpr', 40, '${P}', '${X}', 'in_progress', 'escrow', current_date - 1, '10:00', false, 1, 2),
         ('${J(3)}', 'Nobody hired',   40, '${P}', NULL,   'open',        'escrow', current_date + 3, '10:00', false, 1, 2);
`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(readMigration(FIX_FILE));
check(MODE === "skip" ? "the chain without the fix applies" : "the migration applies 3x on top of the chain (replay-safe)", true);

const ask = (role, uid, job) => as(db, role, uid, `select public.refund_request_helpr_can_receive(${job === null ? "NULL" : `'${job}'`}) as v`);
const yes = (r) => r.ok && r.rows[0].v === true;
const no = (r) => r.ok && r.rows[0].v === false;

let r = await ask("authenticated", P, J(1));
check("H1: the poster of a job whose Helpr has the switch hears TRUE", yes(r), r.err ?? JSON.stringify(r.rows));
r = await ask("authenticated", P, J(2));
check("H2 (JOB-454): the poster of a job whose Helpr the switch is off for hears FALSE (no chip, no refused form)", no(r), r.err ?? JSON.stringify(r.rows));
r = await ask("authenticated", A, J(1));
check("H3: the Helpr (not the poster) hears FALSE", no(r), r.err ?? JSON.stringify(r.rows));
r = await ask("authenticated", P, J(3));
check("H4: no hired Helpr is FALSE", no(r), r.err ?? JSON.stringify(r.rows));
r = await ask("authenticated", P, null);
check("H5: a NULL job is FALSE, never NULL", no(r), r.err ?? JSON.stringify(r.rows));
r = await ask("authenticated", X, J(2));
check("H6: an ordinary (non-tester) account is refused by the switch", !r.ok && r.err.includes("feature_disabled"), r.err ?? "allowed");
r = await ask("anon", null, J(1));
check("H7: anon cannot call it", !r.ok && /permission denied/.test(r.err), r.err ?? "allowed");
await db.exec(`update public.feature_switches set audience = 'everyone' where key = 'refund_requests'`);
r = await ask("authenticated", P, J(2));
check("H8: once the switch is on for everyone, the same Helpr reads TRUE", yes(r), r.err ?? JSON.stringify(r.rows));

console.log(failures() === 0 ? "ALL OK" : `${failures()} FAILED`);
process.exit(failures() === 0 ? 0 : 1);
