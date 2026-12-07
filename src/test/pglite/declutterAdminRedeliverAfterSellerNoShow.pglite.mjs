#!/usr/bin/env node
/**
 * PGlite proof for 20261207034903_declutter_admin_redeliver_after_seller_no_show.sql (DEC-204, fix queue Q4-02):
 * after a Helpr's "the seller wasn't there" report an admin can send the delivery to another Helpr. The problem closes
 * as 'redeliver', the task goes back up (helpr_task_reopen, the newest body, run verbatim), the order stays paid,
 * buyer, seller and Helpr are told, and a seller strike is given only when asked. Everything else is refused.
 * Review fix: the release must not fire helpr_task_source_event 'released' (whose declutter branch tells buyer and
 * seller "Your Helpr can't make it"), so buyer and seller get exactly one notice each, and the release is logged with
 * no actor so no back-out counter (actor_id = caller) ever counts it.
 *
 *   node src/test/pglite/declutterAdminRedeliverAfterSellerNoShow.pglite.mjs                 # applies 3x, then checks
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminRedeliverAfterSellerNoShow.pglite.mjs # RED: no such decision
 *   MUTANT=<name> node src/test/pglite/declutterAdminRedeliverAfterSellerNoShow.pglite.mjs   # a planted defect: must FAIL
 *
 * World and stubs: only the tables and columns the function reads. helpr_task_reopen, helpr_task_source_event,
 * declutter_delivery_on_task_event and declutter_order_items_named are the newest definitions before this migration
 * (run verbatim, so the real 'released' notices land in the notes table if anything fires them); helpr_task_log,
 * declutter_give_strike, declutter_lock_order, has_role and is_caller_banned are stubs that record or answer.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261207034903_declutter_admin_redeliver_after_seller_no_show.sql";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // Any problem can be sent to another Helpr, not only the Helpr's no-show report.
  anyProblem: ["IF p.reporter_side IS DISTINCT FROM 'helpr' OR p.reason IS DISTINCT FROM 'no_show'\n     OR v_task.id IS NULL", "IF v_task.id IS NULL"],
  // The deadline check is gone.
  noDeadline: ["IF v_task.latest_pickup_at - interval '2 hours' < now() + interval '12 hours' THEN", "IF false THEN"],
  // The task is not reopened.
  noReopen: ["   WHERE id = v_task.id AND status = 'accepted';\n  IF NOT FOUND THEN", "   WHERE false;\n  IF false THEN"],
  // The old build: reopen through helpr_task_reopen, which fires the "can't make it" notices and logs the admin as actor.
  viaReopen: ["  UPDATE public.helpr_tasks\n     SET status = 'open'", "  PERFORM public.helpr_task_reopen(v_task.id, 'released', v_uid, 'x');\n  UPDATE public.helpr_tasks\n     SET status = 'open'"],
  // The release is logged with the admin as the actor (counted toward the admin's own back-outs).
  adminActor: ["PERFORM public.helpr_task_log(v_task.id, 'released', NULL,", "PERFORM public.helpr_task_log(v_task.id, 'released', v_uid,"],
};
const skip = process.env.NEW_MIGRATION === "skip";
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replaceAll(m[0], m[1]);
}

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
const SELLER = U(1), BUYER = U(2), HELPR = U(3), ADMIN = U(9);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
  create function public.has_role(p_user uuid, p_role text) returns boolean language sql stable as $f$ select p_user = '${ADMIN}'::uuid $f$;
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select false $f$;
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create table public.declutter_items (id uuid primary key, title text not null);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz default now());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, handover text default 'delivery');
  create function public.declutter_lock_order(p_order uuid) returns public.declutter_orders language sql as $f$ select * from public.declutter_orders where id = p_order $f$;
  create table public.helpr_tasks (id uuid primary key, status text not null, helpr_id uuid, released_helpr_id uuid, title text,
    source_kind text default 'declutter_delivery', source_id uuid, accepted_at timestamptz, pickup_slot_start timestamptz,
    releases integer default 0, open_until timestamptz, latest_pickup_at timestamptz not null, wrong_codes integer default 0,
    updated_at timestamptz, seller_no_show_reported_at timestamptz, seller_no_show_answer_by timestamptz,
    seller_no_show_answered_at timestamptz, seller_no_show_settled_at timestamptz);
  create table public.declutter_order_deliveries (order_id uuid, task_id uuid);
  create table public.declutter_problems (id uuid primary key default gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text,
    reason text, note text, status text default 'open', decision text, fault text, strike_given boolean, admin_note text,
    decided_by uuid, decided_at timestamptz);
  create table public.events (task_id uuid, kind text, actor uuid, note text);
  create function public.helpr_task_log(p_task uuid, p_kind text, p_actor uuid, p_note text) returns void language sql as $f$ insert into public.events values (p_task, p_kind, p_actor, p_note) $f$;
  create table public.strikes (user_id uuid, side text, reason text);
  create function public.declutter_give_strike(p_user uuid, p_side text, p_reason text, p_item uuid, p_why text, p_line uuid) returns integer
    language sql as $f$ insert into public.strikes values (p_user, p_side, p_reason); select 1 $f$;
  create table public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
`);
for (const fn of ["declutter_order_items_named", "helpr_task_reopen", "declutter_delivery_on_task_event", "helpr_task_source_event"]) await db.exec(newestBefore(fn, THIS));

const O = (n) => `22222222-0000-0000-0000-00000000000${n}`, T = (n) => `33333333-0000-0000-0000-00000000000${n}`, P = (n) => `55555555-0000-0000-0000-00000000000${n}`;
async function reset() {
  await db.exec(`
    truncate public.notes, public.declutter_items, public.declutter_cart_items, public.declutter_orders, public.helpr_tasks,
      public.declutter_order_deliveries, public.declutter_problems, public.events, public.strikes, public.admin_audit_log;
    insert into public.declutter_items values ('44444444-0000-0000-0000-000000000001', 'Oak dresser');
    insert into public.declutter_orders (id, buyer_id, seller_id, status) values
      ('${O(1)}', '${BUYER}', '${SELLER}', 'paid'), ('${O(2)}', '${BUYER}', '${SELLER}', 'paid'), ('${O(3)}', '${BUYER}', '${SELLER}', 'paid'),
      ('${O(4)}', '${BUYER}', '${SELLER}', 'paid');
    insert into public.declutter_cart_items (item_id, order_id) values ('44444444-0000-0000-0000-000000000001', '${O(1)}');
    insert into public.helpr_tasks (id, status, helpr_id, title, source_id, accepted_at, pickup_slot_start, open_until, latest_pickup_at) values
      ('${T(1)}', 'accepted', '${HELPR}', 'Oak dresser', '${O(1)}', now(), now() - interval '1 hour', now() - interval '1 day', now() + interval '4 days'),
      ('${T(2)}', 'accepted', '${HELPR}', 'Lamp', '${O(2)}', now(), now() - interval '1 hour', now() - interval '1 day', now() + interval '4 days'),
      ('${T(3)}', 'accepted', '${HELPR}', 'Chair', '${O(3)}', now(), now() - interval '1 hour', now() - interval '1 day', now() + interval '10 hours'),
      ('${T(4)}', 'picked_up', '${HELPR}', 'Rug', '${O(4)}', now(), now() - interval '1 hour', now() - interval '1 day', now() + interval '4 days');
    insert into public.declutter_order_deliveries values ('${O(1)}', '${T(1)}'), ('${O(2)}', '${T(2)}'), ('${O(3)}', '${T(3)}'), ('${O(4)}', '${T(4)}');
    insert into public.declutter_problems (id, order_id, reporter_id, reporter_side, reason, note) values
      ('${P(1)}', '${O(1)}', '${HELPR}', 'helpr', 'no_show', 'The Helpr says the seller wasn''t there.'),
      ('${P(2)}', '${O(2)}', '${BUYER}', 'buyer', 'damaged', 'Broken.'),
      ('${P(3)}', '${O(3)}', '${HELPR}', 'helpr', 'no_show', 'The Helpr says the seller wasn''t there.'),
      ('${P(4)}', '${O(4)}', '${HELPR}', 'helpr', 'no_show', 'The Helpr says the seller wasn''t there.');`);
}
async function call(uid, problem, fault, strike) {
  await db.exec(`select set_config('test.uid', '${uid}', false)`);
  try {
    const r = await db.query(`select public.declutter_admin_redeliver_problem($1, $2, $3, $4) as r`, [problem, fault, strike, "late seller"]);
    return { ok: true, r: r.rows[0].r };
  } catch (e) { return { ok: false, err: e.message }; }
}

for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}

await reset();
const ok = await call(ADMIN, P(1), "seller", true);
check(ok.ok && ok.r?.result === "redeliver", `[fix] the admin sends a Helpr's no-show report to another Helpr: ${JSON.stringify(ok)}`);
const prob = (await db.query(`select status, decision, fault, strike_given from public.declutter_problems where id = $1`, [P(1)])).rows[0];
check(prob?.status === "decided" && prob?.decision === "redeliver" && prob?.fault === "seller" && prob?.strike_given === true,
  `[fix] the problem is decided as redeliver, seller's fault, strike given: ${JSON.stringify(prob)}`);
const task = (await db.query(`select status, helpr_id, released_helpr_id, open_until > now() as open_ok, open_until <= latest_pickup_at - interval '2 hours' as inside from public.helpr_tasks where id = $1`, [T(1)])).rows[0];
check(task?.status === "open" && task?.helpr_id === null && task?.released_helpr_id === HELPR && task?.open_ok && task?.inside,
  `[fix] the task is back up for another Helpr, open_until inside latest_pickup_at: ${JSON.stringify(task)}`);
const ev = (await db.query(`select kind, actor, note from public.events where task_id = $1`, [T(1)])).rows;
check(ev.length === 1 && ev[0].kind === "released" && ev[0].actor === null && /^admin_redeliver/.test(ev[0].note ?? ""),
  `[fix] the release is logged with no actor (detail admin_redeliver), so neither the Helpr nor the admin is counted: ${JSON.stringify(ev)}`);
const order = (await db.query(`select status from public.declutter_orders where id = $1`, [O(1)])).rows[0];
check(order?.status === "paid", `[fix] no money moves: the order stays paid (${order?.status})`);
const strikes = (await db.query(`select * from public.strikes`)).rows;
check(strikes.length === 1 && strikes[0].user_id === SELLER && strikes[0].reason === "seller_no_show", `[fix] one seller-no-show strike on the seller: ${JSON.stringify(strikes)}`);
const notes = (await db.query(`select user_id, title, message from public.notes order by at`)).rows;
const to = (u) => notes.find((n) => n.user_id === u);
check(to(BUYER)?.title === "Your delivery goes to another Helpr" && /"Oak dresser"/.test(to(BUYER)?.message ?? "") && /Your money waits until it's delivered\./.test(to(BUYER)?.message ?? ""),
  `[fix] the buyer is told: ${JSON.stringify(to(BUYER))}`);
check(to(SELLER)?.title === "A new Helpr will pick it up" && /You got a strike/.test(to(SELLER)?.message ?? ""), `[fix] the seller is told, with the strike: ${JSON.stringify(to(SELLER))}`);
check(to(HELPR)?.title === "Delivery decided", `[fix] the reporting Helpr is told: ${JSON.stringify(to(HELPR))}`);
check(notes.every((n) => !/—/.test(n.message)), "[words] no em dash");
const count = (u) => notes.filter((n) => n.user_id === u).length;
check(count(BUYER) === 1 && count(SELLER) === 1 && count(HELPR) === 1,
  `[fix] buyer, seller and Helpr each get exactly one notice (buyer ${count(BUYER)}, seller ${count(SELLER)}, Helpr ${count(HELPR)})`);
check(notes.every((n) => !/can't make it/i.test(n.message) && n.title !== "Finding another Helpr" && n.title !== "Pickup time cancelled"),
  `[fix] no "can't make it" notice is sent: ${JSON.stringify(notes.map((n) => n.title))}`);
const audit = (await db.query(`select details->>'decision' as d from public.admin_audit_log`)).rows;
check(audit.length === 1 && audit[0].d === "redeliver", `[fix] audit-logged: ${JSON.stringify(audit)}`);

await reset();
const noStrike = await call(ADMIN, P(1), "none", false);
check(noStrike.ok && (await db.query(`select count(*)::int as n from public.strikes`)).rows[0].n === 0, `[fix] nobody's fault gives no strike: ${JSON.stringify(noStrike)}`);
check(!/strike/.test((await db.query(`select message from public.notes where user_id = $1`, [SELLER])).rows[0]?.message ?? "strike"), "[fix] no strike words to the seller then");

await reset();
const refusals = [
  ["a member who is not an admin", await call(BUYER, P(1), "none", false), /not_authorized/],
  ["the Helpr who made the delivery", await call(HELPR, P(1), "none", false), /not_authorized/],
  ["a buyer's damaged report", await call(ADMIN, P(2), "none", false), /redeliver_not_possible/],
  ["a delivery already picked up", await call(ADMIN, P(4), "none", false), /redeliver_not_possible/],
  ["too close to the pickup deadline", await call(ADMIN, P(3), "none", false), /too_late_to_redeliver/],
  ["a strike with nobody's fault", await call(ADMIN, P(1), "none", true), /invalid_decision/],
  ["the buyer's fault", await call(ADMIN, P(1), "buyer", false), /invalid_decision/],
];
for (const [what, r, re] of refusals) check(!r.ok && re.test(r.err), `[refuse] ${what}: ${JSON.stringify(r)}`);
const untouched = (await db.query(`select count(*)::int as n from public.declutter_problems where status = 'open'`)).rows[0].n;
check(untouched === 4, `[refuse] every refused problem is still open (${untouched} of 4)`);
await db.exec(`select set_config('test.uid', '${ADMIN}', false)`);
const twice = await call(ADMIN, P(1), "none", false);
const again = await call(ADMIN, P(1), "none", false);
check(twice.ok && !again.ok && /problem_already_decided/.test(again.err), `[refuse] deciding twice: ${JSON.stringify(again)}`);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
