#!/usr/bin/env node
/**
 * PGlite proof for 20261230002531_porch_buyer_finishes_without_photo.sql (DBU-09, owner 2026-12-29): with no porch photo
 * the BUYER finishes a porch sale once the booked pickup has started, and nobody and nothing else does.
 *
 *   node src/test/pglite/porchBuyerFinishesWithoutPhoto.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/porchBuyerFinishesWithoutPhoto.pglite.mjs  # RED: prod's body, 2026-12-29
 *   PLANT=early|side|report|problem node ...                                           # RED: one refusal taken out
 *
 * REAL: declutter_confirm_handover, declutter_complete_handover (the payout row, the item, the notices), declutter_sale_final,
 * declutter_lock_order, declutter_handover_sweep. Stand-ins: notices (recorded), money helpers with nothing owed.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const NEW = "20261230002531_porch_buyer_finishes_without_photo.sql";
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql") && f < NEW).sort();
/** The newest CREATE of `name` before this migration. */
function newest(name) {
  for (const f of [...FILES].reverse()) {
    const s = read(f);
    const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (at < 0) continue;
    const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
    const body = at + tag.index + tag[0].length;
    return `${s.slice(at, s.indexOf(tag[1], body) + tag[1].length)};`;
  }
  throw new Error(`${name} not found`);
}
const PLANTS = {
  early: ["AND b.slot_start <= now()) THEN", "AND true) THEN"],
  side: ["IF v_side <> 'buyer' THEN", "IF false THEN"],
  report: ["AND h.no_show_reported_at IS NOT NULL) THEN", "AND false) THEN"],
};
let mig = read(NEW);
if (process.env.PLANT && process.env.PLANT !== "problem") {
  const [a, b] = PLANTS[process.env.PLANT];
  if (mig.split(a).length !== 2) throw new Error("the planted text is not there exactly once");
  mig = mig.replace(a, () => b);
}
let complete = newest("declutter_complete_handover");
if (process.env.PLANT === "problem") complete = complete.replace("IF p_by <> 'admin' AND EXISTS", () => "IF false AND EXISTS");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, STRANGER] = [1, 2, 3].map(id);
const db = await PGlite.create();
const fn = (sig, ret, body) => `CREATE FUNCTION public.${sig} RETURNS ${ret} LANGUAGE sql AS $$ ${body} $$;`;
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text NOT NULL DEFAULT 'paid', handover text NOT NULL DEFAULT 'porch', paid_with text NOT NULL DEFAULT 'card',
  buyer_id uuid, seller_id uuid, items_cents integer NOT NULL DEFAULT 2000, delivery_cents integer NOT NULL DEFAULT 0, paid_at timestamptz NOT NULL DEFAULT now(), book_by timestamptz,
  handed_over_at timestamptz, closed_at timestamptz, close_reason text, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz, pickup_day date);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, set_out_at timestamptz, set_out_photo_path text, confirmed_at timestamptz, confirmed_by text,
  seller_confirmed_at timestamptz, no_show_reported_at timestamptz, no_show_answer_by timestamptz, buyer_no_show_reported_at timestamptz, buyer_no_show_answer_by timestamptz, held_nudged_at timestamptz);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[],
  status text NOT NULL DEFAULT 'open', withdrawn_at timestamptz);
CREATE TABLE public.declutter_refund_requests (order_id uuid, status text, declined_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (item_id uuid, order_id uuid, status text);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_id uuid, items_cents integer, delivery_cents integer, manager_share_cents integer, debt_cents integer, amount_cents integer, status text);
CREATE TABLE public.declutter_manager_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_payout_id uuid, grant_id uuid, seller_id uuid, manager_id uuid, share_cents integer, amount_cents integer, status text);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid, manager_id uuid, grant_id uuid, share_type text, share_pct integer);
CREATE TABLE public.helpr_tasks (id uuid, status text, stuck_stage text);
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.declutter_seller_deliveries (order_id uuid, buyer_id uuid, seller_id uuid, status text, slot_start timestamptz, slot_end timestamptz, delivered_at timestamptz, handoff text, dropoff_area text, reminded_hours integer[], updated_at timestamptz);
CREATE TABLE public.shipments (declutter_order_id uuid, tracking_status text, delivered_at timestamptz);
CREATE TABLE public.profiles (user_id uuid, stripe_account_id text, is_seed boolean);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid, declutter_pickups boolean);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE TABLE public.defects (what text);
${fn("is_caller_banned()", "boolean", "SELECT false")}
${fn("is_test_subject(u uuid)", "boolean", "SELECT false")}
${fn("declutter_order_side(b uuid, s uuid, u uuid)", "text", "SELECT CASE WHEN b = u THEN 'buyer' WHEN s = u THEN 'seller' END")}
${fn("declutter_new_handover_code()", "text", "SELECT 'x'")}
${fn("declutter_order_items_named(p uuid)", "text", "SELECT '\"Lamp\"'")}
${fn("declutter_manager_share_cents(p uuid)", "integer", "SELECT 0")}
${fn("declutter_consume_fee_debt(u uuid, r text, c integer)", "integer", "SELECT 0")}
${fn("declutter_delivery_tip_open(p uuid)", "boolean", "SELECT false")}
${fn("declutter_sale_decided(p uuid)", "boolean", "SELECT false")}
${fn("declutter_held_address_closed(p uuid)", "boolean", "SELECT false")}
${fn("declutter_order_had_open_slot(o uuid)", "boolean", "SELECT true")}
${fn("declutter_seller_delivery_rules()", "jsonb", "SELECT '{\"auto_confirm_hours\": 24, \"reminder_hours\": [24, 1]}'::jsonb")}
${fn("declutter_notice_about(p uuid)", "void", "SELECT")}
${fn("declutter_notify(u uuid, y text, t text, m text, l text, o uuid DEFAULT NULL)", "void", "INSERT INTO public.notices VALUES (u, t, m)")}
${fn("declutter_pickup_remind(u uuid, t text, m text, l text, o uuid DEFAULT NULL)", "void", "SELECT")}
${fn("log_cron_defect(a text, b text, c text)", "void", "INSERT INTO public.defects VALUES (c)")}
INSERT INTO public.profiles VALUES ('${SELLER}', 'acct_1', false);
${["declutter_lock_order", "declutter_pickup_anchor", "declutter_confirm_handover", "declutter_handover_sweep", "declutter_sale_final"].map(newest).join("\n")}
${complete}
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);

const one = async (sql) => Object.values((await db.query(sql)).rows[0] ?? {})[0];
let n = 100;
/** A paid porch order booked `min` minutes from now (null: nothing booked), no porch photo. */
async function order(min, { paidWith = "card", photo = false } = {}) {
  const o = id(++n), item = id(++n);
  await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, paid_with) VALUES ('${o}', '${BUYER}', '${SELLER}', '${paidWith}');
    INSERT INTO public.declutter_items VALUES ('${item}', 'Lamp', 'sold', now()); INSERT INTO public.declutter_cart_items VALUES ('${item}', '${o}', 'paid');
    INSERT INTO public.declutter_handovers (order_id, code, set_out_at, set_out_photo_path) VALUES ('${o}', 'x', ${photo ? "now(), 'p.jpg'" : "NULL, NULL"});
    ${min === null ? "" : `INSERT INTO public.declutter_bookings VALUES ('${o}', '${BUYER}', '${SELLER}', now() + interval '${min} minutes', now() + interval '${min + 30} minutes', NULL);`}`);
  return o;
}
async function haveIt(who, o) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${who ?? ""}', false)`);
  try { return (await db.query(`SELECT public.declutter_confirm_handover('${o}', 'buyer', NULL) AS r`)).rows[0].r; } catch (e) { return String(e.message); }
}
const state = async (o) => `${await one(`SELECT status FROM public.declutter_orders WHERE id = '${o}'`)}, ${await one(`SELECT count(*)::int FROM public.declutter_payouts WHERE order_id = '${o}'`)} payout`;
const refuses = async (o, who, code, name) => {
  const r = await haveIt(who, o), st = await state(o);
  check(r === code && st === "paid, 0 payout", `${name}: refused, nothing paid -> ${JSON.stringify(r)}, ${st}`);
};

console.log("Refused.");
await refuses(await order(-30), SELLER, "wrong_side", "the seller presses it");
await refuses(await order(-30), STRANGER, "item_not_found", "somebody else presses it");
await refuses(await order(-30), null, "not_authenticated", "signed out");
await refuses(await order(30), BUYER, "porch_photo_not_in", "before the booked time");
await refuses(await order(null), BUYER, "porch_photo_not_in", "nothing booked");
for (const [side, who] of [["buyer", BUYER], ["seller", SELLER]]) {
  const p = await order(-30);
  await db.exec(`INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side) VALUES ('${p}', '${who}', '${side}')`);
  await refuses(p, BUYER, "problem_open", `an open report by the ${side}`);
}
const ns = await order(-200);
await db.exec(`UPDATE public.declutter_handovers SET no_show_reported_at = now(), no_show_answer_by = now() + interval '24 hours' WHERE order_id = '${ns}'`);
await refuses(ns, BUYER, "not_put_out_reported", "their own \"It wasn't put out\" is running");
const back = await order(-30);
await db.exec(`UPDATE public.declutter_orders SET status = 'refunded' WHERE id = '${back}'`);
const rb = await haveIt(BUYER, back);
check(rb === "order_not_paid" && (await state(back)) === "refunded, 0 payout", `a refunded order: refused -> ${rb}`);

console.log("Time alone never pays.");
const quiet = await order(-60 * 24 * 10);
await db.query("SELECT public.declutter_handover_sweep()");
check((await state(quiet)) === "paid, 0 payout", `10 days, no photo, no word: still held -> ${await state(quiet)}`);

console.log("The buyer finishes it.");
const ok = await order(-1);
await db.exec("DELETE FROM public.notices");
const r1 = await haveIt(BUYER, ok);
check(r1?.result === "handed_over" && r1?.by === "buyer", `one minute after the booked time: finished -> ${JSON.stringify(r1)}`);
check((await state(ok)) === "handed_over, 1 payout", `one payout row -> ${await state(ok)}`);
const pay = (await db.query(`SELECT amount_cents, status FROM public.declutter_payouts WHERE order_id = '${ok}'`)).rows[0];
check(pay?.amount_cents === 2000 && pay?.status === "pending", `the seller's whole item price, waiting for the sale to be final -> ${JSON.stringify(pay)}`);
check((await one(`SELECT public.declutter_sale_final('${ok}')`)) === false, "not final yet: the buyer still has 24 hours to ask for a refund");
const r2 = await haveIt(BUYER, ok);
check(r2?.result === "already_handed_over" && (await state(ok)) === "handed_over, 1 payout", `a second tap: nothing more -> ${JSON.stringify(r2)}`);
check((await one(`SELECT count(*)::int FROM public.notices WHERE title IN ('Handover done', 'Enjoy your item')`)) === 2, "each side is told once");
await db.exec(`UPDATE public.declutter_orders SET handed_over_at = now() - interval '25 hours' WHERE id = '${ok}'`);
check((await one(`SELECT public.declutter_sale_final('${ok}')`)) === true, "a day later the sale is final and the payout can go");
const free = await order(-1, { paidWith: "free" });
check((await haveIt(BUYER, free))?.free === true && (await state(free)) === "handed_over, 0 payout", "a free item: finished, no payout");
const held = await order(-60 * 24 * 60);
await db.exec(`INSERT INTO public.declutter_problems (order_id, reporter_side) VALUES ('${held}', 'system')`);
check((await haveIt(BUYER, held))?.result === "handed_over", "held 60 days with nobody's report (ours): the buyer's word still finishes it (owner 10-30)");

console.log("With the photo nothing changed.");
const out = await order(30, { photo: true });
check((await haveIt(BUYER, out))?.result === "handed_over", "photo in, before the booked time: \"I got it\" works as before");

check((await one("SELECT has_function_privilege('anon', 'public.declutter_confirm_handover(uuid, text, text)', 'EXECUTE')")) === (process.env.NEW_MIGRATION === "skip"), "signed-out callers can't run it");
check((await one("SELECT count(*)::int FROM public.defects")) === 0, "the sweep had no error");
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
