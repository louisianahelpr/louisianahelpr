#!/usr/bin/env node
/**
 * PGlite proof for 20261211060100_q4_78_delivery_done_says_you_money.sql (FTU-0978, fix queue 1203 Q4-78 review): the
 * delivery Helpr's "Delivery done" notice with no payout account says "Set up payouts in You › Money" (the screen's real
 * name, as DEC-286 says it; the first fix said "Earnings") and opens /profile?tab=payment (payout setup). A Helpr with a payout account gets the same
 * words and link as before. The payout row, amount and status are unchanged.
 *
 *   node src/test/pglite/q478DeliveryDoneSaysEarnings.pglite.mjs                  # BEFORE (old body) then AFTER (3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q478DeliveryDoneSaysEarnings.pglite.mjs # RED: the old body
 *   MIGRATION_PATH=<planted copy> node ...                                        # RED on a planted defect
 *
 * World: the tables helpr_task_confirm reads (columns it touches). helpr_payout_round_down_cents is the real newest
 * body. Stubbed, and said so: declutter_notify (records the notice), helpr_task_log, helpr_task_source_held (false),
 * declutter_consume_fee_debt (0).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261211060100_q4_78_delivery_done_says_you_money.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const mig = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + THIS, "utf8");

/** The newest CREATE FUNCTION text for `name` in migrations strictly before `before` (any dollar tag). */
function newestBefore(name, before) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
    let m;
    while ((m = re.exec(sql))) {
      const as = /\bAS\s+(\$\w*\$)/g;
      as.lastIndex = m.index;
      const t = as.exec(sql);
      const end = sql.indexOf(t[1], t.index + t[0].length);
      found = `${sql.slice(m.index, end + t[1].length)};`;
    }
  }
  if (!found) throw new Error(`no definition of ${name}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(2), HELPR = U(3), HELPR2 = U(4);
const T1 = "33333333-0000-0000-0000-000000000001", T2 = "33333333-0000-0000-0000-000000000002";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, stripe_account_id text);
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create table public.helpr_tasks (id uuid primary key, status text not null, helpr_id uuid, customer_id uuid, title text,
    source_kind text default 'declutter_delivery', source_id uuid, pay_cents integer default 1800, fee_cents integer default 160,
    raised_cents integer default 0, confirmed_at timestamptz, confirmed_by text, closed_at timestamptz, updated_at timestamptz);
  create table public.helpr_task_payouts (id uuid primary key default gen_random_uuid(), task_id uuid unique, helpr_id uuid,
    pay_cents integer, fee_cents integer, debt_cents integer, amount_cents integer, status text);
  create function public.helpr_task_log(p_task uuid, p_event text, p_actor uuid, p_note text) returns void language sql as $f$ select $f$;
  create function public.helpr_task_source_held(p_kind text, p_id uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_consume_fee_debt(p_user uuid, p_ref text, p_max integer) returns integer language sql as $f$ select 0 $f$;
`);
for (const fn of ["helpr_payout_round_down_cents", "helpr_task_confirm"]) await db.exec(newestBefore(fn, THIS));

async function scenarios() {
  await db.exec(`
    truncate public.notes, public.helpr_tasks, public.helpr_task_payouts, public.profiles;
    insert into public.profiles values ('${HELPR}', 'acct_1'), ('${HELPR2}', null);
    insert into public.helpr_tasks (id, status, helpr_id, customer_id, title) values
      ('${T1}', 'delivered', '${HELPR}', '${BUYER}', 'Blue mug'), ('${T2}', 'delivered', '${HELPR2}', '${BUYER}', 'Oak chair');`);
  const r1 = (await db.query(`select public.helpr_task_confirm('${T1}', 'customer', '${BUYER}') r`)).rows[0].r;
  const r2 = (await db.query(`select public.helpr_task_confirm('${T2}', 'customer', '${BUYER}') r`)).rows[0].r;
  const notes = (await db.query(`select user_id, kind, title, message, link, actor from public.notes order by at`)).rows;
  const pay = (await db.query(`select helpr_id, pay_cents, fee_cents, debt_cents, amount_cents, status from public.helpr_task_payouts order by helpr_id`)).rows;
  return { r: [r1.result, r2.result], notes, pay };
}

const before = await scenarios();
check(/Set up payouts in Earnings/.test(before.notes[1]?.message ?? "") && before.notes[1]?.link === "/profile?tab=payment",
  `[before] no payout account: "Earnings", a screen the app does not have: ${before.notes[1]?.message} ${before.notes[1]?.link}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const a = await scenarios();
const [paid, setup] = a.notes;
check(setup?.user_id === HELPR2 && setup?.message === `"Oak chair" is delivered. Set up payouts in You › Money to get your $16.00. We send it as soon as you do.`,
  `[FTU-0978] no payout account: says You › Money: ${setup?.message}`);
check(setup?.link === "/profile?tab=payment", `[FTU-0978] no payout account: opens payout setup: ${setup?.link}`);
check(JSON.stringify(paid) === JSON.stringify(before.notes[0]) && paid?.link === "/declutter?tab=deliver",
  `[same] a Helpr with a payout account: the same words and Deliver link: ${paid?.message} ${paid?.link}`);
check(setup?.title === "Delivery done" && setup?.kind === "payment" && setup?.actor === BUYER, "[same] title, kind and actor unchanged");
check(JSON.stringify(a.pay) === JSON.stringify(before.pay) && JSON.stringify(a.r) === JSON.stringify(["confirmed", "confirmed"]),
  `[same] payouts and results unchanged: ${JSON.stringify(a.pay)}`);
const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'helpr_task_confirm'`)).rows[0]?.a ?? "";
check(skip || (!/(^|[{,])(anon|authenticated)?=X/.test(acl) && /service_role=X/.test(acl)), `[grants] service_role only: ${acl}`);
console.log(failures ? `\n${failures} FAILED` : `\nALL PASS`);
process.exit(failures ? 1 : 0);
