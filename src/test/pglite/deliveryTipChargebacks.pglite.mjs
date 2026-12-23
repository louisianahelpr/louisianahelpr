#!/usr/bin/env node
/**
 * PGlite proof for 20261223130000_delivery_tip_chargebacks (JOB-379 for delivery tips).
 *
 *   node src/test/pglite/deliveryTipChargebacks.pglite.mjs                    # after (3x replay): all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/deliveryTipChargebacks.pglite.mjs # before: RED
 *
 * Same world as helprTaskTips.pglite.mjs: REAL tables (helpr_tasks, helpr_task_payouts, helpr_task_tips) and the REAL
 * NEWEST body of every tip function; the bans, switch, blocks and order columns are stubbed. The webhook's own writes
 * are made here exactly as _tipDispute.ts makes them (proven in src/test/edge/deliveryTipDispute.test.ts).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261223130000_delivery_tip_chargebacks.sql";
const BASE = "20261017055505_declutter_helpr_delivery.sql";
const skip = process.env.NEW_MIGRATION === "skip";

function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}
function table(file, name) {
  const src = readFileSync(MIG_DIR + file, "utf8");
  const start = src.indexOf(`CREATE TABLE IF NOT EXISTS public.${name} (`);
  return src.slice(start, src.indexOf("\n);", start) + 3);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const U = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), HELPR = U(3), STRANGER = U(4), BANNED = U(5), OFF = U(6), ENEMY = U(7), SEEDBUYER = U(8), NEWHELPR = U(9);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false, stripe_account_id text);
  create table public.declutter_orders (id uuid primary key, stripe_payment_intent_id text);
  create table public.declutter_delivery_raises (id uuid primary key, task_id uuid, status text, stripe_payment_intent_id text, raise_cents int, applied_at timestamptz);
  create function public.declutter_order_refunds_recorded_cents(p uuid) returns integer language sql stable as $f$ select 0 $f$;
  create function public.helpr_task_source_held(p_kind text, p_source uuid) returns boolean language sql stable as $f$ select false $f$;
  create table public.notifications (id bigint generated always as identity, user_id uuid, type text, title text, message text, link text);
  create table public.banned (user_id uuid primary key);
  create function public.is_caller_banned() returns boolean language sql stable as
    $f$ select exists (select 1 from public.banned where user_id = auth.uid()) $f$;
  create table public.switch_off (user_id uuid primary key);
  create function public.helpr_task_source_require_feature(p_kind text) returns void language plpgsql as $f$
  begin
    if exists (select 1 from public.switch_off where user_id = auth.uid()) then raise exception 'feature_disabled' using errcode = '42501'; end if;
  end $f$;
  create table public.blocks (a uuid, b uuid);
  create function public.are_users_blocked(p1 uuid, p2 uuid) returns boolean language sql stable as
    $f$ select exists (select 1 from public.blocks where (a = p1 and b = p2) or (a = p2 and b = p1)) $f$;
`);
await db.exec(table(BASE, "helpr_tasks"));
await db.exec(`ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS raised_cents integer NOT NULL DEFAULT 0;`);
await db.exec(table(BASE, "helpr_task_payouts"));
// 20261019070737's statuses (held_for_review, settled_by_hand), as on prod.
await db.exec(`ALTER TABLE public.helpr_task_payouts DROP CONSTRAINT IF EXISTS helpr_task_payouts_status_check;
  ALTER TABLE public.helpr_task_payouts ADD CONSTRAINT helpr_task_payouts_status_check
    CHECK (status IN ('pending', 'succeeded', 'failed', 'nothing_due', 'held_for_review', 'settled_by_hand'));`);
for (const fn of ["helpr_task_rows_seed", "declutter_notify", "member_display_name"]) await db.exec(newest(fn, "20261028014848_helpr_task_tips.sql"));
await db.exec("create function public.payout_waits_on_identity(uuid) returns boolean language sql stable as $f$ select false $f$");
await db.exec(`create table public.shop_orders (id uuid primary key, stripe_payment_intent_id text);
  create function public.shop_order_refunds_recorded_cents(p uuid) returns integer language sql stable as $f$ select 0 $f$;
  create function public.declutter_order_gift_net_cents(p uuid) returns integer language sql stable as $f$ select 0 $f$`);
await db.exec(readFileSync(MIG_DIR + "20261028014848_helpr_task_tips.sql", "utf8"));
await db.exec("drop function public.helpr_task_payouts_due(integer)"); // the newest one returns more columns
for (const fn of ["helpr_task_tip_start", "helpr_task_tip_attach", "helpr_task_tip_paid", "helpr_task_tip_payout_sent", "helpr_task_payouts_due", "helpr_task_tips_stranded"]) await db.exec(newest(fn));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8")); // replay-safe: applied three times

const people = [BUYER, SELLER, HELPR, STRANGER, BANNED, OFF, ENEMY, SEEDBUYER, NEWHELPR];
await db.exec(`insert into auth.users values ${people.map((u) => `('${u}')`).join(",")}`);
await db.exec(`insert into public.profiles (user_id, full_name, is_seed) values
  ('${BUYER}', 'Pat Lemoine', false), ('${SELLER}', 'Sam Seller', false), ('${HELPR}', 'Hank Helpr', false), ('${STRANGER}', 'Stu Ranger', false),
  ('${BANNED}', 'Ban Ned', false), ('${OFF}', 'Off Switch', false), ('${ENEMY}', 'En Emy', false), ('${SEEDBUYER}', 'Seed Buyer', true),
  ('${NEWHELPR}', 'Nia Newhelpr', false)`);
// HELPR has a payout account; NEWHELPR has none yet (owner #3706: their tip is held with their delivery pay).
await db.exec(`update public.profiles set stripe_account_id = 'acct_hank' where user_id = '${HELPR}'`);
await db.exec(`insert into public.banned values ('${BANNED}'); insert into public.switch_off values ('${OFF}');`);

let n = 0;
async function task(o) {
  const id = `bbbbbbbb-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  const st = o.status ?? "confirmed";
  const taken = ["accepted", "picked_up", "delivered", "confirmed"].includes(st);
  await db.query(`insert into public.helpr_tasks (id, source_kind, source_id, status, size, title, pickup_area, dropoff_area, pickup_address, pickup_lat, pickup_lng,
      dropoff_address, dropoff_lat, dropoff_lng, trip_miles, pay_cents, fee_cents, customer_id, pickup_contact_id, helpr_id, open_until, latest_pickup_at,
      pickup_slot_start, accepted_at, picked_up_at, pickup_photo_path, delivered_at, dropoff_photo_path, confirmed_at, confirmed_by, dropoff_code, is_seed)
    values ($1, 'declutter_delivery', $1, $2, 'small', 'Oak dresser', 'Mid City', 'Shenandoah', '1 Seller St', 30.45, -91.15, '1 Buyer Ln', 30.40, -91.05,
      6, 2500, 195, $3, $4, $5, now() + interval '1 day', now() + interval '3 days', $6, $6, $7, $8, $9, $10, $11, $12, '1234', $13)`,
    [id, st, o.customer ?? BUYER, SELLER, taken ? (o.helpr === undefined ? HELPR : o.helpr) : null,
     taken ? new Date(Date.now() - 86_400_000).toISOString() : null,
     ["picked_up", "delivered", "confirmed"].includes(st) ? new Date().toISOString() : null,
     ["picked_up", "delivered", "confirmed"].includes(st) ? `${HELPR}/task/${id}/p.jpg` : null,
     ["delivered", "confirmed"].includes(st) ? new Date().toISOString() : null,
     ["delivered", "confirmed"].includes(st) ? `${HELPR}/task/${id}/d.jpg` : null,
     st === "confirmed" ? new Date().toISOString() : null, st === "confirmed" ? "customer" : null, o.seed ?? false]);
  return id;
}
async function as(uid, sql, params = []) {
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); SET ROLE ${uid ? "authenticated" : "anon"};`);
    return { ok: true, rows: (await db.query(sql, params)).rows };
  } catch (e) {
    return { ok: false, code: String(e.message) };
  } finally {
    await db.exec(`RESET ROLE; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
const svc = async (sql, params = []) => {
  try { await db.exec("SET ROLE service_role"); return { ok: true, rows: (await db.query(sql, params)).rows }; }
  catch (e) { return { ok: false, code: String(e.message) }; }
  finally { await db.exec("RESET ROLE"); }
};
const A1 = "cccccccc-0000-0000-0000-000000000001", A2 = "cccccccc-0000-0000-0000-000000000002";
const start = (uid, t, cents = 1000, attempt = A1) => as(uid, "select public.helpr_task_tip_start($1, $2, $3) as r", [t, cents, attempt]);
const refused = (r, re) => !r.ok && re.test(r.code);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const fnr = async (sql, p) => { const r = await svc(sql, p); return r.ok ? r.rows[0].r : r.code; };
const notes = async () => (await one("select count(*)::int c from public.notifications")).c;
/** A held tip, paid, its delivery pay waiting. */
let k = 0;
async function heldTip() {
  const t = await task({ helpr: NEWHELPR });
  await db.exec(`insert into public.declutter_orders values ('${t}', 'pi_order_${++k}');
    insert into public.helpr_task_payouts (task_id, helpr_id, pay_cents, fee_cents, amount_cents, status) values ('${t}', '${NEWHELPR}', 2500, 195, 2305, 'pending')`);
  const s = await start(BUYER, t);
  if (!s.ok) throw new Error(`setup: ${s.code}`);
  const id = s.rows[0].r.tip_id;
  await svc("select public.helpr_task_tip_attach($1, $2) as r", [id, `cs_${k}`]);
  const paid = await fnr("select public.helpr_task_tip_paid($1, $2, $3, 1066) as r", [id, `cs_${k}`, `pi_${k}`]);
  if (paid?.result !== "paid") throw new Error(`setup: ${JSON.stringify(paid)}`);
  return { id, task: t, n: k };
}
// The webhook's write: the real service_role skips row security, which this database's role does not, so made as the owner.
const move = async (id, from, to, more = "") => {
  try {
    const r = await db.query(`update public.helpr_task_tips set payment_status = '${to}'${more} where id = $1 and payment_status = '${from}' returning id`, [id]);
    return { ok: true, rows: r.rows };
  } catch (e) { return { ok: false, code: e.code }; }
};
const queued = async (t) => (await svc("select tip_parts from public.helpr_task_payouts_due(50) where task_id = $1", [t.task])).rows?.[0]?.tip_parts?.length;
const stranded = async (t) => (await svc("select tip_id from public.helpr_task_tips_stranded()")).rows?.some((r) => r.tip_id === t.id);
const replay = (t) => fnr("select public.helpr_task_tip_paid($1, $2, $3, 1066) as r", [t.id, `cs_${t.n}`, `pi_${t.n}`]);
const sent = (t, tr) => fnr("select public.helpr_task_tip_payout_sent($1, $2) as r", [t.id, tr]);

for (const state of ["disputed", "refunded"]) {
  const t = await heldTip();
  check(await queued(t) === 1, `[${state}] control: a paid held tip is in the delivery-pay queue`);
  const m = await move(t.id, "paid", state);
  check(m.ok && m.rows.length === 1, `[${state}] the webhook can record it${m.ok ? "" : ` (${m.code})`}`);
  check(await queued(t) === 0, `[${state}] it leaves the delivery-pay queue`);
  await db.exec(`update public.helpr_task_payouts set status = 'succeeded', stripe_transfer_id = 'tr_pay_${t.n}', attempts = 1 where task_id = '${t.task}'`);
  check(!(await stranded(t)), `[${state}] staff are not asked to send it when the delivery pay went without it`);
  const before = await notes();
  check((await replay(t))?.result === "already", `[${state}] a replayed payment event answers 'already'`);
  check((await one("select payment_status s from public.helpr_task_tips where id = $1", [t.id])).s === state, `[${state}] ...and does not turn it 'paid' again`);
  // The transfer left in the same moment: it is recorded so it can be taken back, and not announced.
  check(await sent(t, `tr_tip_${t.n}`) === "recorded" && await sent(t, `tr_tip_${t.n}`) === "already", `[${state}] a transfer that left in the same moment is recorded`);
  check((await notes()) === before, `[${state}] the Helpr is not told the tip is on its way`);
}

// Won: paid from its hold row, so the same write takes it out of the queue for good.
const w = await heldTip();
await move(w.id, "paid", "disputed");
const won = await move(w.id, "disputed", "paid", ", held = false");
check(won.ok && won.rows.length === 1 && await queued(w) === 0, "[won] back to 'paid' with held off: never in the delivery-pay queue as well");
await db.exec(`update public.helpr_task_payouts set status = 'succeeded', stripe_transfer_id = 'tr_pay_${w.n}', attempts = 1 where task_id = '${w.task}'`);
check(!(await stranded(w)), "[won] ...nor on the staff list");

// An ordinary paid tip behaves as before.
const p = await heldTip();
const b4 = await notes();
check(await sent(p, "tr_plain") === "recorded" && (await notes()) === b4 + 1, "[paid] a paid tip's transfer is recorded and announced, as before");

// The table's rules still hold.
const pend = await start(BUYER, p.task, 1500, A2);
const pid = pend.ok ? pend.rows[0].r.tip_id : null;
check((await move(pid, "pending", "disputed")).code === "23514", "[rule] a tip nobody paid cannot be disputed");
check(await sent({ id: pid }, "tr_pend") === "mismatch", "[rule] a tip nobody paid cannot be recorded as sent");
check((await move(p.id, "paid", "lost")).code === "23514", "[rule] an unknown state is refused");
for (const fn of ["helpr_task_tip_paid($1, 'cs', 'pi', 1)", "helpr_task_tip_payout_sent($1, 'tr_x')"]) {
  check(refused(await as(NEWHELPR, `select public.${fn}`, [p.id]), /permission denied/), `[grant] a member cannot call ${fn.split("(")[0]}`);
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
