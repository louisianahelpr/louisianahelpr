#!/usr/bin/env node
/**
 * PGlite proof for 20261222200102_auto_tip_goes_to_each_crew_member.sql (JOB-392).
 *
 * On a crew job each hired member gets the poster's automatic tip read on their own pay, never one tip split under the
 * $3 minimum. A maximum is per job, so the crew's tips together never pass it. The one-Helpr arm is unchanged.
 *
 *   node src/test/pglite/autoTipEachCrewMember.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/autoTipEachCrewMember.pglite.mjs # RED (the 20261203200340 body splits)
 *
 * World: resolve_auto_tip, crew_slot_share_cents and job_payment_is_funded are cut verbatim from their migrations.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(`${DIR}${f}`, "utf8");
const cut = (file, name) => {
  const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$[a-z]*\\$;`).exec(read(file));
  if (!m) throw new Error(`${name} not found in ${file}`);
  return m[0];
};

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create type public.auto_tip_mode as enum ('off','percent','fixed');
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create table public.profiles(user_id uuid primary key, auto_tip_mode public.auto_tip_mode not null default 'off', auto_tip_value numeric,
    auto_tip_cap numeric, auto_tip_enabled_at timestamptz);
  create table public.jobs(id uuid primary key, customer_id uuid, helper_id uuid, budget numeric, status public.job_status,
    completed_at timestamptz, payment_status text, has_active_dispute boolean default false, dispute_status text,
    is_group_job boolean default false, helpers_needed integer, stripe_payment_intent_id text);
  create table public.group_job_helpers(job_id uuid, helper_id uuid, share_cents integer, slot_no integer);
  create table public.tips(id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, tipper_id uuid, source text, payment_status text, amount numeric);
  create table public.payment_refunds(id uuid primary key default gen_random_uuid(), job_id uuid, stripe_payment_intent_id text,
    source text not null, is_partial boolean not null default false);
`);
await db.exec(cut("20260907060556_gate_helper_award_on_funded_escrow.sql", "job_payment_is_funded"));
await db.exec(cut("20260811190000_resolve_auto_tip_null_fix.sql", "resolve_auto_tip"));
await db.exec(cut("20260925154606_group_crew_has_no_lead.sql", "crew_slot_share_cents"));
if (process.env.NEW_MIGRATION === "skip") {
  await db.exec(cut("20261203200340_auto_tip_skips_manual_tip.sql", "auto_tip_candidates"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(read("20261222200102_auto_tip_goes_to_each_crew_member.sql"));
}

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
/** A completed, funded job by a poster with this tip setting; returns the tip of each candidate row, in slot order. */
async function tips({ mode, value, cap = null, budget, crew = 1, hired = crew }) {
  const poster = uuid(), job = uuid();
  await db.query(`insert into public.profiles values ($1, $2, $3, $4, now() - interval '30 days')`, [poster, mode, value, cap]);
  const helpers = Array.from({ length: hired }, uuid);
  await db.query(`insert into public.jobs (id, customer_id, helper_id, budget, status, completed_at, payment_status, is_group_job, helpers_needed)
    values ($1, $2, $3, $4, 'completed', now() - interval '2 hours', 'payout_pending', $5, $6)`,
  [job, poster, crew > 1 ? null : helpers[0], budget, crew > 1, crew]);
  if (crew > 1) {
    for (const [slot, h] of helpers.entries()) {
      await db.query(`insert into public.group_job_helpers select $1::uuid, $2::uuid, public.crew_slot_share_cents($3, $4, $5)::int, $5`, [job, h, budget * 100, crew, slot]);
    }
  }
  const rows = (await db.query(`select helper_id, tip_amount from public.auto_tip_candidates() where job_id = $1`, [job])).rows;
  return helpers.map((h) => { const r = rows.find((x) => x.helper_id === h); return r ? Number(r.tip_amount) : null; });
}

let failed = 0;
const eq = (name, got, want) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  if (!good) failed++;
  console.log(`${good ? "OK  " : "FAIL"} ${name}${good ? "" : ` got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

eq("fixed $5 on a crew of 2 is $5 each", await tips({ mode: "fixed", value: 5, budget: 100, crew: 2 }), [5, 5]);
eq("10% on a $300 crew of 3 is $10 each", await tips({ mode: "percent", value: 10, budget: 300, crew: 3 }), [10, 10, 10]);
eq("a $20 maximum on a crew of 2 is at most $10 each", await tips({ mode: "percent", value: 20, cap: 20, budget: 400, crew: 2 }), [10, 10]);
eq("a $20 maximum on a crew of 3 never adds up past $20", await tips({ mode: "percent", value: 20, cap: 20, budget: 600, crew: 3 }), [6.66, 6.66, 6.66]);
eq("a crew with one spot unfilled: the hired member's tip does not grow", await tips({ mode: "fixed", value: 5, budget: 100, crew: 2, hired: 1 }), [5]);
eq("off tips nobody", await tips({ mode: "off", value: null, budget: 100, crew: 2 }), [null, null]);
eq("one Helpr, fixed: unchanged", await tips({ mode: "fixed", value: 5, budget: 100 }), [5]);
eq("one Helpr, percent with a maximum: unchanged", await tips({ mode: "percent", value: 20, cap: 25, budget: 400 }), [25]);
if (process.env.NEW_MIGRATION !== "skip") {
  const acl = (await db.query(`select proacl::text as a from pg_proc where proname = 'auto_tip_candidates'`)).rows[0]?.a ?? "";
  eq("service_role only", !/anon=|authenticated=|(^|[{,])=X\//.test(acl) && /service_role=X/.test(acl), true);
}

console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
