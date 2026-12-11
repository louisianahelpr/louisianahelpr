#!/usr/bin/env node
/**
 * PGlite proof for 20261210231722_q4_95_no_show_and_handover.sql (fix queue 12-03, packet Q4-95).
 *
 *   node src/test/pglite/q495NoShowAndHandover.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q495NoShowAndHandover.pglite.mjs # RED: the newest old bodies
 *
 * DEC-169: the buyer of a handed-over porch order reads no exact address (area only); paid buyer and seller still do.
 * DEC-170: "out until" inside the booked 2-hour window is refused; after it is taken; an old 30-minute time is unchanged.
 *          The porch seller's no-show report waits for the window's end even when "out until" ended sooner.
 * DEC-173: a buyer no-show close of an out seller's sale gives the buyer no strike (an ordinary seller's still does);
 *          declutter_my_handover tells the buyer (never the seller) that the seller is out.
 * FTU-0810: declutter_seller_missed_it closes a reported order as seller_no_show with the seller's strike; only the
 *          seller, only after the buyer's report, never while a problem is open.
 * Real bodies: the new migration's, or with NEW_MIGRATION=skip the newest ones before it (20261103050349,
 * 20261209200500, 20261203175522). Everything they call is stubbed. pglite is loaded from ~/.lh-pglite (CLAUDE.md).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261210231722_q4_95_no_show_and_handover.sql", "utf8");
const OLD_A = readFileSync(MIGDIR + "20261103050349_declutter_orders_talk_admin_not_found_is_404.sql", "utf8");
const OLD_NO_SHOW = readFileSync(MIGDIR + "20261209200500_q4_54_no_show_notice_and_refunded_helpr.sql", "utf8");
const OLD_CLOSE = readFileSync(MIGDIR + "20261203175522_declutter_porch_no_show_and_free_pause.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD function bodies (expect FAILs)");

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

const SELLER = "b0000000-0000-4000-8000-000000000001";
const BUYER = "b0000000-0000-4000-8000-000000000002";
const OTHER = "b0000000-0000-4000-8000-000000000003";
const OUT_SELLER = "b0000000-0000-4000-8000-000000000004";
const O = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const O_HANDED = O(1), O_PAID_PLACE = O(2), O_WIN = O(3), O_OLD_TIME = O(4), O_NOSHOW_EARLY = O(5), O_NOSHOW_LATE = O(6);
const O_OUT = O(7), O_IN = O(8), O_MISSED = O(9), O_NOT_REPORTED = O(10), O_PROBLEM = O(11);
const ITEM = "e0000000-0000-4000-8000-000000000001";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
  paid_at timestamptz DEFAULT now(), paid_with text DEFAULT 'card', pickup_slot_start timestamptz, pickup_slot_end timestamptz,
  stripe_payment_intent_id text DEFAULT 'pi_x', gift_cents integer DEFAULT 0, total_cents integer DEFAULT 2000,
  card_fee_cents integer DEFAULT 80, tax_cents integer DEFAULT 0, premium_cents integer DEFAULT 0, close_reason text,
  closed_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid DEFAULT gen_random_uuid(), order_id uuid, buyer_id uuid, item_id uuid,
  status text DEFAULT 'paid', closed_at timestamptz);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, slot_end timestamptz, pickup_day date,
  porch_mode text, porch_until timestamptz, buyer_missed_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, confirmed_by text, confirmed_at timestamptz,
  set_out_at timestamptz, set_out_photo_path text, set_out_note text, picked_up_at timestamptz, picked_up_photo_path text,
  seller_confirmed_at timestamptz, no_show_reported_at timestamptz, no_show_answer_by timestamptz,
  missed_set_out_photo_path text, set_out_distance_m numeric);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_payouts (order_id uuid);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text);
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.shipments (id uuid, declutter_order_id uuid, label_state text, label_mode text, accepted_at timestamptz,
  last_error text, next_attempt_at timestamptz);
CREATE TABLE public.declutter_free_pauses (user_id uuid PRIMARY KEY, free_blocked_until timestamptz, order_id uuid);
CREATE TABLE public.declutter_order_porch_places (order_id uuid, label text, area text, address text, lat numeric,
  lng numeric, weekdays smallint[]);
CREATE TABLE public.strikes (user_id uuid, side text, reason text);
CREATE TABLE public.refunds (id uuid DEFAULT gen_random_uuid(), order_id uuid, reason text);
CREATE TABLE public.notes (user_id uuid, title text, body text);
CREATE TABLE public.out_sellers (id uuid);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.out_sellers WHERE id = $1) $$;
CREATE FUNCTION public.declutter_held_address_closed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE plpgsql AS $$
DECLARE o public.declutter_orders; BEGIN SELECT * INTO o FROM public.declutter_orders WHERE id = p;
IF NOT FOUND THEN RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'; END IF; RETURN o; END $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_pickup_anchor(timestamptz, date) RETURNS timestamptz LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION public.declutter_start_no_show_answer(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"result":"answer"}'::jsonb $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notes VALUES (u, title, body) $$;
CREATE FUNCTION public.declutter_delivery_reserved_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_shipping_reserved_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_card_fee_left(integer, integer, integer) RETURNS integer LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION public.declutter_record_refund(o uuid, pi text, why text, cents integer, fee integer) RETURNS uuid LANGUAGE sql
  AS $$ INSERT INTO public.refunds (order_id, reason) VALUES (o, why) RETURNING id $$;
CREATE FUNCTION public.declutter_refund_notice_names_gift(uuid, text) RETURNS text LANGUAGE sql AS $$ SELECT $2 $$;
CREATE FUNCTION public.declutter_refund_answer(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"result":"refunded"}'::jsonb $$;
CREATE FUNCTION public.declutter_give_strike(u uuid, side text, reason text, item uuid, why text, line uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.strikes VALUES (u, side, reason) $$;
CREATE FUNCTION public.helpr_task_confirm(uuid, text, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.helpr_task_close(uuid, text, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.log_cron_defect(text, text, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_ship_refund_after_void(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO public.out_sellers VALUES ('${OUT_SELLER}');
INSERT INTO public.declutter_items VALUES ('${ITEM}', 'Oak chair', 'sold', now());
INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, pickup_slot_start, pickup_slot_end) VALUES
  ('${O_HANDED}', '${BUYER}', '${SELLER}', 'handed_over', 'porch', NULL, NULL),
  ('${O_PAID_PLACE}', '${BUYER}', '${SELLER}', 'paid', 'porch', NULL, NULL),
  ('${O_WIN}', '${BUYER}', '${SELLER}', 'paid', 'porch', '2030-06-01 15:00-05', '2030-06-01 17:00-05'),
  ('${O_OLD_TIME}', '${BUYER}', '${SELLER}', 'paid', 'porch', NULL, NULL),
  ('${O_NOSHOW_EARLY}', '${BUYER}', '${SELLER}', 'paid', 'porch', now() - interval '1 hour', now() + interval '1 hour'),
  ('${O_NOSHOW_LATE}', '${BUYER}', '${SELLER}', 'paid', 'porch', now() - interval '3 hours', now() - interval '1 hour'),
  ('${O_OUT}', '${BUYER}', '${OUT_SELLER}', 'paid', 'pickup_home', NULL, NULL),
  ('${O_IN}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', NULL, NULL),
  ('${O_MISSED}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', NULL, NULL),
  ('${O_NOT_REPORTED}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', NULL, NULL),
  ('${O_PROBLEM}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', NULL, NULL);
INSERT INTO public.declutter_cart_items (order_id, buyer_id, item_id) VALUES
  ('${O_OUT}', '${BUYER}', '${ITEM}'), ('${O_IN}', '${BUYER}', '${ITEM}'), ('${O_MISSED}', '${BUYER}', '${ITEM}');
INSERT INTO public.declutter_order_porch_places VALUES
  ('${O_HANDED}', 'Front porch', 'Mid-City', '12 Oak St', 30.1, -91.1, '{1,2}'),
  ('${O_PAID_PLACE}', 'Front porch', 'Mid-City', '12 Oak St', 30.1, -91.1, '{1,2}');
INSERT INTO public.declutter_bookings (order_id, slot_start, slot_end, porch_until) VALUES
  ('${O_WIN}', '2030-06-01 15:00-05', '2030-06-01 15:30-05', NULL),
  ('${O_OLD_TIME}', '2030-06-01 15:00-05', '2030-06-01 15:30-05', NULL),
  ('${O_NOSHOW_EARLY}', now() - interval '1 hour', now() - interval '30 minutes', now() - interval '10 minutes'),
  ('${O_NOSHOW_LATE}', now() - interval '3 hours', now() - interval '150 minutes', now() - interval '30 minutes');
INSERT INTO public.declutter_handovers (order_id, set_out_at, no_show_reported_at, no_show_answer_by) VALUES
  ('${O_NOSHOW_EARLY}', now() - interval '1 hour', NULL, NULL),
  ('${O_NOSHOW_LATE}', now() - interval '3 hours', NULL, NULL),
  ('${O_OUT}', NULL, NULL, NULL),
  ('${O_MISSED}', NULL, now() - interval '1 hour', now() + interval '23 hours'),
  ('${O_NOT_REPORTED}', NULL, NULL, NULL),
  ('${O_PROBLEM}', NULL, now() - interval '1 hour', now() + interval '23 hours');
INSERT INTO public.declutter_problems VALUES ('${O_PROBLEM}', 'open');
`);
if (skip) {
  for (const n of ["declutter_order_place", "declutter_set_porch_time", "declutter_my_handover"]) await db.exec(fnBody(OLD_A, n));
  await db.exec(fnBody(OLD_NO_SHOW, "declutter_report_no_show"));
  await db.exec(fnBody(OLD_CLOSE, "declutter_close_paid_order"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
}

async function as(uid, sql) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    return (await db.query(sql)).rows[0] ?? {};
  } catch (e) {
    return { error: e.message };
  }
}
const err = (r) => String(r.error ?? "");

// DEC-169
const place = (uid, o) => as(uid, `SELECT * FROM public.declutter_order_place('${o}'::uuid)`);
const handedBuyer = await place(BUYER, O_HANDED);
check("DEC-169 handed-over buyer: no exact address, lat or lng", handedBuyer.area === "Mid-City" && handedBuyer.address == null && handedBuyer.lat == null && handedBuyer.lng == null, JSON.stringify(handedBuyer));
check("DEC-169 paid buyer still reads the address", (await place(BUYER, O_PAID_PLACE)).address === "12 Oak St");
check("DEC-169 seller still reads the address after the handover", (await place(SELLER, O_HANDED)).address === "12 Oak St");

// DEC-170 set_porch_time
const porch = (o, until) => as(SELLER, `SELECT public.declutter_set_porch_time('${o}'::uuid, 'until', '${until}'::timestamptz) AS v`);
check("DEC-170 out until 3:30 on a 3-5 PM window is refused", err(await porch(O_WIN, "2030-06-01 15:30-05")).includes("invalid_porch_time"));
check("DEC-170 out until 5:30 on a 3-5 PM window is taken", !(await porch(O_WIN, "2030-06-01 17:30-05")).error);
check("DEC-170 an old 30-minute time still takes 3:45", !(await porch(O_OLD_TIME, "2030-06-01 15:45-05")).error);

// DEC-170 report_no_show (porch seller)
const early = await as(SELLER, `SELECT public.declutter_report_no_show('${O_NOSHOW_EARLY}'::uuid) AS v`);
check("DEC-170 seller's no-show report waits for the window's end (out until ended sooner)", err(early).includes("too_early"), JSON.stringify(early));
const late = await as(SELLER, `SELECT public.declutter_report_no_show('${O_NOSHOW_LATE}'::uuid) AS v`);
check("DEC-170 after the window the report goes through", late.v?.result === "buyer_may_rebook", JSON.stringify(late));

// DEC-173
await as(null, `SELECT public.declutter_close_paid_order('${O_OUT}'::uuid, 'buyer_no_show', 'buyer', 'not_picked_up', 'You did not pick up') AS v`);
await as(null, `SELECT public.declutter_close_paid_order('${O_IN}'::uuid, 'buyer_no_show', 'buyer', 'not_picked_up', 'You did not pick up') AS v`);
const outRefund = (await db.query(`SELECT reason FROM public.refunds WHERE order_id = '${O_OUT}'`)).rows[0];
const strikes = (await db.query(`SELECT count(*)::int AS n FROM public.strikes WHERE user_id = '${BUYER}' AND side = 'buyer'`)).rows[0].n;
check("DEC-173 out seller: the refund is still seller_out", outRefund?.reason === "seller_out", JSON.stringify(outRefund));
check("DEC-173 out seller: the buyer gets no strike (the ordinary seller's buyer still gets one)", strikes === 1, String(strikes));
await db.exec(`UPDATE public.declutter_orders SET status = 'paid' WHERE id = '${O_OUT}'`);
const hb = await as(BUYER, `SELECT public.declutter_my_handover('${O_OUT}'::uuid) AS v`);
const hs = await as(OUT_SELLER, `SELECT public.declutter_my_handover('${O_OUT}'::uuid) AS v`);
check("DEC-173 my_handover tells the buyer the seller is out", hb.v?.seller_out === true, JSON.stringify(hb));
check("DEC-173 my_handover never tells the seller", hs.v?.seller_out === false, JSON.stringify(hs));

// FTU-0810
const missed = (uid, o) => as(uid, `SELECT public.declutter_seller_missed_it('${o}'::uuid) AS v`);
check("FTU-0810 the buyer can't use it", err(await missed(BUYER, O_MISSED)).includes("wrong_side"));
check("FTU-0810 a stranger gets item_not_found", err(await missed(OTHER, O_MISSED)).includes("item_not_found"));
check("FTU-0810 signed out: not_authenticated", err(await missed(null, O_MISSED)).includes("not_authenticated"));
check("FTU-0810 not reported: refused", err(await missed(SELLER, O_NOT_REPORTED)).includes("no_show_not_reported"));
check("FTU-0810 a problem is open: refused", err(await missed(SELLER, O_PROBLEM)).includes("problem_open"));
const ok = await missed(SELLER, O_MISSED);
const closed = (await db.query(`SELECT o.status, r.reason FROM public.declutter_orders o JOIN public.refunds r ON r.order_id = o.id WHERE o.id = '${O_MISSED}'`)).rows[0];
const sellerStrike = (await db.query(`SELECT count(*)::int AS n FROM public.strikes WHERE user_id = '${SELLER}' AND reason = 'seller_no_show'`)).rows[0].n;
check("FTU-0810 the seller's tap closes it as seller_no_show, refunded", !ok.error && closed?.status === "refunded" && closed?.reason === "seller_no_show", JSON.stringify({ ok, closed }));
check("FTU-0810 the seller gets the strike, as at the 24 hours", sellerStrike === 1, String(sellerStrike));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
