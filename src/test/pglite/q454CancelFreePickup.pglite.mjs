#!/usr/bin/env node
/**
 * PGlite proof for 20261210180000_q4_54_cancel_free_pickup.sql (fix queue 12-03, packet Q4-54, DEC-383 / small call S3).
 *
 *   node src/test/pglite/q454CancelFreePickup.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q454CancelFreePickup.pglite.mjs # RED: no cancel, old trigger
 *
 * A booked free pickup (paid_with 'free', status 'paid') can be called off by either side before its time, with no
 * strike and no pause: the asker's cancel puts the item back up and the others who asked (not_picked) are open again;
 * the giver's "Put it back up" does the same; the giver's "It's gone" leaves it down with the asks closed. Refused:
 * someone else's order, a paid (card) order, a time that has come, a no-show report waiting, signed out.
 * Real bodies: declutter_close_paid_order (newest, 20261203175522), declutter_free_asks_reopen_on_back_up and its old
 * trigger (20261031211922), and the new migration. Everything else they call is stubbed.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIRST = readFileSync(MIGDIR + "20261210180000_q4_54_cancel_free_pickup.sql", "utf8");
const NEW = readFileSync(MIGDIR + "20261211060000_q4_54_cancel_free_pickup_review_fixes.sql", "utf8");
const LOCK = readFileSync(MIGDIR + "20261103072510_declutter_checkout_reach_not_found_is_404.sql", "utf8");
const CLOSE = readFileSync(MIGDIR + "20261203175522_declutter_porch_no_show_and_free_pause.sql", "utf8");
const REOPEN = readFileSync(MIGDIR + "20261031211922_free_claim_fee_then_id_restated.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: no new migration (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

/** One CREATE OR REPLACE FUNCTION statement, whatever its dollar tag. */
function fnBody(sql, name) {
  const start = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (start < 0) throw new Error(`no ${name}`);
  const tag = sql.slice(start).match(/AS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(tag, start);
  const close = sql.indexOf(`${tag};`, open + tag.length);
  return sql.slice(start, close + tag.length + 1);
}
const oldTrigger = REOPEN.slice(REOPEN.indexOf("CREATE TRIGGER declutter_free_asks_reopen_on_back_up"));
const oldTriggerStmt = oldTrigger.slice(0, oldTrigger.indexOf(";") + 1);

const GIVER = "b0000000-0000-4000-8000-000000000001";
const ASKER = "b0000000-0000-4000-8000-000000000002";
const OTHER = "b0000000-0000-4000-8000-000000000003";
const ids = (p) => (n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const O = ids("c");
const I = ids("e");

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, paid_with text,
  close_reason text, closed_at timestamptz, stripe_payment_intent_id text, gift_cents integer);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text, current_price_cents integer,
  updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, buyer_id uuid, item_id uuid,
  status text, source text, price_cents integer DEFAULT 0, checkout_by timestamptz, closed_at timestamptz);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, pickup_day date, buyer_missed_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, picked_up_at timestamptz,
  no_show_reported_at timestamptz);
CREATE TABLE public.declutter_free_pauses (user_id uuid PRIMARY KEY, free_blocked_until timestamptz, order_id uuid);
CREATE TABLE public.declutter_free_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, requester_id uuid,
  status text, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
CREATE TABLE public.banned_users (user_id uuid PRIMARY KEY);
CREATE TABLE public.out_sellers (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.banned_users WHERE user_id = auth.uid()) $$;
CREATE FUNCTION public.declutter_seller_out(s uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.out_sellers WHERE user_id = s) $$;
CREATE FUNCTION public.declutter_notice_about(o uuid) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.strikes (user_id uuid);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text);
CREATE TABLE public.notes (user_id uuid, title text, body text);
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_free_rules() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"max_open_claims": 3}'::jsonb $$;
CREATE FUNCTION public.declutter_member_out(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, side text, reason text, item uuid, why text, line uuid) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.strikes VALUES (u) $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid DEFAULT NULL) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.notes VALUES (u, title, body) $$;
`);
await db.exec(fnBody(CLOSE, "declutter_close_paid_order"));
await db.exec(fnBody(LOCK, "declutter_lock_order"));
await db.exec(fnBody(REOPEN, "declutter_free_asks_reopen_on_back_up"));
await db.exec(oldTriggerStmt);
// RED mode keeps the first migration (no review fixes); GREEN applies both, the second one 3x.
await db.exec(FIRST);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

/** A booked free pickup: order n, item n, its picked asker, and one other asker who was not picked. */
async function booked(n, { paidWith = "free", slot = "now() + interval '1 day'", day = "NULL", handover = "", source = "NULL" } = {}) {
  await db.exec(`
    INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, paid_with) VALUES ('${O(n)}', '${ASKER}', '${GIVER}', 'paid', '${paidWith}');
    INSERT INTO public.declutter_items VALUES ('${I(n)}', '${GIVER}', 'Lamp ${n}', 'sold', 0, now());
    INSERT INTO public.declutter_cart_items (order_id, buyer_id, item_id, status, source) VALUES ('${O(n)}', '${ASKER}', '${I(n)}', 'paid', ${source});
    INSERT INTO public.declutter_bookings (order_id, slot_start, pickup_day) VALUES ('${O(n)}', ${slot}, ${day});
    INSERT INTO public.declutter_handovers (order_id${handover ? ", " + handover : ""}) VALUES ('${O(n)}'${handover ? ", now()" : ""});
    INSERT INTO public.declutter_free_requests (item_id, requester_id, status) VALUES ('${I(n)}', '${ASKER}', 'picked'), ('${I(n)}', '${OTHER}', 'not_picked');
  `);
}
async function as(uid, sql) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    return (await db.query(sql)).rows[0];
  } catch (e) {
    return { error: e.message };
  }
}
const cancel = (uid, n, backUp = true) => as(uid, `SELECT public.declutter_cancel_free_pickup('${O(n)}'::uuid, ${backUp}) AS v`);
const state = async (n) => (await db.query(`SELECT o.status AS order, i.status AS item,
  (SELECT status FROM public.declutter_free_requests WHERE item_id = '${I(n)}' AND requester_id = '${OTHER}') AS other_ask
  FROM public.declutter_orders o, public.declutter_items i WHERE o.id = '${O(n)}' AND i.id = '${I(n)}'`)).rows[0];
const strikes = async () => (await db.query(`SELECT count(*)::int AS n FROM public.strikes`)).rows[0].n;
const pauses = async () => (await db.query(`SELECT count(*)::int AS n FROM public.declutter_free_pauses`)).rows[0].n;

for (let n = 1; n <= 13; n++) {
  await booked(n, n === 4 ? { paidWith: "card" } : n === 5 ? { slot: "now() - interval '1 minute'" }
    : n === 6 ? { slot: "NULL", day: "(now() AT TIME ZONE 'America/Chicago')::date" } : n === 7 ? { handover: "no_show_reported_at" }
    : n === 9 ? { slot: "NULL", day: "(now() AT TIME ZONE 'America/Chicago')::date + 2" }
    : n === 11 ? { source: "'swap'" } : {});
}

// 1: the asker can't make it.
const r1 = await cancel(ASKER, 1);
check("DEC-383 asker cancels a booked free pickup", r1.v?.result === "cancelled" && r1.v.side === "buyer", JSON.stringify(r1));
const s1 = await state(1);
check("DEC-383 asker cancel: order closed, item back up", s1.order === "refunded" && s1.item === "live", JSON.stringify(s1));
check("DEC-383 asker cancel: the others who asked are open again", s1.other_ask === "open", JSON.stringify(s1));
// 2: the giver puts it back up.
const r2 = await cancel(GIVER, 2, true);
const s2 = await state(2);
check("DEC-383 giver cancels and puts it back up", r2.v?.side === "seller" && s2.order === "refunded" && s2.item === "live" && s2.other_ask === "open", JSON.stringify([r2, s2]));
// 3: the giver says it's gone.
const r3 = await cancel(GIVER, 3, false);
const s3 = await state(3);
check("DEC-383 giver cancels, it's gone: item stays down, asks stay closed", r3.v?.back_up === false && s3.order === "refunded" && s3.item === "withdrawn" && s3.other_ask === "not_picked", JSON.stringify([r3, s3]));
check("DEC-383 no strike and no pause for any cancel", (await strikes()) === 0 && (await pauses()) === 0);
const notes = (await db.query(`SELECT user_id, title, body FROM public.notes WHERE title = 'Free pickup cancelled'`)).rows;
check("DEC-383 both sides are told, nothing charged", notes.some((x) => x.user_id === ASKER && x.body.includes("Nothing was charged")) && notes.some((x) => x.user_id === GIVER));
// Refusals.
check("refused: a card-paid order (item_not_found)", String((await cancel(ASKER, 4)).error).includes("item_not_found"));
check("refused: the booked time has started", String((await cancel(ASKER, 5)).error).includes("free_pickup_time_came"));
check("refused: the porch day is today", String((await cancel(GIVER, 6)).error).includes("free_pickup_time_came"));
check("refused: a no-show report is waiting", String((await cancel(ASKER, 7)).error).includes("no_show_waiting"));
check("refused: someone else's order", String((await cancel(OTHER, 8)).error).includes("item_not_found"));
check("refused: signed out", String((await cancel(null, 8)).error).includes("not_authenticated"));
check("refused: already cancelled", String((await cancel(ASKER, 1)).error).includes("order_not_paid"));
const r9 = await cancel(ASKER, 9);
check("a porch day still to come can be cancelled", r9.v?.result === "cancelled", JSON.stringify(r9));
const s4 = await state(4);
check("refusals change nothing", s4.order === "paid" && s4.item === "sold", JSON.stringify(s4));
// DEC-383 review fixes: an open problem, a banned giver, a trade order, and the lock order.
await db.exec(`INSERT INTO public.declutter_problems (order_id, status) VALUES ('${O(12)}', 'open');`);
for (const [who, label] of [[ASKER, "asker"], [GIVER, "giver"]]) {
  check(`refused: an open problem report (${label}) -> problem_open`, String((await cancel(who, 12)).error).includes("problem_open"));
}
const s12 = await state(12);
const asks12 = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_free_requests WHERE item_id = '${I(12)}' AND status = 'picked'`)).rows[0].n;
check("an open problem changes nothing (order paid, item sold, picked ask kept)", s12.order === "paid" && s12.item === "sold" && s12.other_ask === "not_picked" && asks12 === 1, JSON.stringify(s12));
await db.exec(`UPDATE public.declutter_problems SET status = 'resolved' WHERE order_id = '${O(12)}'`);
check("a closed problem no longer blocks the cancel", (await cancel(ASKER, 12)).v?.result === "cancelled");
await db.exec(`INSERT INTO public.banned_users VALUES ('${GIVER}')`);
const r13 = await cancel(GIVER, 13, true);
check("refused: a banned giver (account_restricted)", String(r13.error).includes("account_restricted"), JSON.stringify(r13));
const s13 = await state(13);
check("a banned giver changes nothing (no item back up, no asks reopened)", s13.order === "paid" && s13.item === "sold" && s13.other_ask === "not_picked", JSON.stringify(s13));
await db.exec(`DELETE FROM public.banned_users`);
const r11a = await cancel(ASKER, 11);
const r11b = await cancel(GIVER, 11);
check("refused: a trade order, either side (item_not_found)", String(r11a.error).includes("item_not_found") && String(r11b.error).includes("item_not_found"), JSON.stringify([r11a, r11b]));
const s11 = await state(11);
check("a trade order changes nothing", s11.order === "paid" && s11.item === "sold" && s11.other_ask === "not_picked", JSON.stringify(s11));
check("a missing order is item_not_found (through the lock)", String((await as(ASKER, `SELECT public.declutter_cancel_free_pickup('${O(99)}'::uuid) AS v`)).error).includes("item_not_found"));
// A giver who is out of Declutter cannot put it back up; the item stays down and the real back_up is returned.
await db.exec(`INSERT INTO public.out_sellers VALUES ('${GIVER}')`);
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, paid_with) VALUES ('${O(14)}', '${ASKER}', '${GIVER}', 'paid', 'free');
  INSERT INTO public.declutter_items VALUES ('${I(14)}', '${GIVER}', 'Lamp 14', 'sold', 0, now());
  INSERT INTO public.declutter_cart_items (order_id, buyer_id, item_id, status) VALUES ('${O(14)}', '${ASKER}', '${I(14)}', 'paid');
  INSERT INTO public.declutter_bookings (order_id, slot_start) VALUES ('${O(14)}', now() + interval '1 day');
  INSERT INTO public.declutter_handovers (order_id) VALUES ('${O(14)}');`);
const r14 = await cancel(GIVER, 14, true);
const s14 = await state(14);
check("a giver who is out of Declutter cannot put it back up", r14.v?.back_up === false && s14.item === "withdrawn", JSON.stringify([r14, s14]));
await db.exec(`DELETE FROM public.out_sellers`);
// A missed free pickup (the no-show close) now reopens the others' asks too (its notice says it went back up for others).
await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, paid_with) VALUES ('${O(20)}', '${ASKER}', '${GIVER}', 'paid', 'free');
  INSERT INTO public.declutter_items VALUES ('${I(20)}', '${GIVER}', 'Lamp 20', 'sold', 0, now());
  INSERT INTO public.declutter_cart_items (order_id, buyer_id, item_id, status) VALUES ('${O(20)}', '${ASKER}', '${I(20)}', 'paid');
  INSERT INTO public.declutter_free_requests (item_id, requester_id, status) VALUES ('${I(20)}', '${OTHER}', 'not_picked');
  -- OTHER already has 3 open asks from the cancels above (the max): free one so this ask can reopen.
  UPDATE public.declutter_free_requests SET status = 'withdrawn' WHERE requester_id = '${OTHER}' AND status = 'open';`);
await db.query(`SELECT public.declutter_close_paid_order('${O(20)}'::uuid, 'buyer_no_show', 'buyer', 'no_show', NULL)`);
check("a missed free pickup puts the others' asks back open", (await state(20)).other_ask === "open", JSON.stringify(await state(20)));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
