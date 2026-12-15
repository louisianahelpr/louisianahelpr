#!/usr/bin/env node
/**
 * PGlite proof for DEC-175 (deep audit 12-03, Declutter; owner 2026-12-15 Q14 "A"):
 * 20261215210440_dec175_buyer_answers_seller_no_show.sql, applied 3x.
 *
 *   node src/test/pglite/dec175BuyerAnswersSellerNoShow.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec175BuyerAnswersSellerNoShow.pglite.mjs  # RED: the newest bodies before it
 *
 * The seller's second "They didn't show" gives the buyer 24 hours to answer instead of closing at once; sent again it
 * answers the same; the buyer can't report back while it runs; the buyer's answer opens a problem (the seller's report,
 * the buyer's words) with nothing closed; the sweep closes an unanswered one after 24 hours exactly as the tap did
 * (buyer_no_show, buyer strike), never one with an open problem, never inside the 24 hours, and no auto-pay or nudge runs
 * over it; a seller taking back the problem ends the clock; declutter_my_handover returns the times. The real bodies
 * are the new migration's, or (skip) the newest before it; everything they call is stubbed. pglite from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = "20261215210440_dec175_buyer_answers_seller_no_show.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD function bodies (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(tag, open + tag.length + 3) + tag.length) + ";";
}

const U = (n) => `17500000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), ADMIN = U(9);
const O = (n) => `17500000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false, full_name text);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid, declutter_pickups boolean);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
  paid_at timestamptz DEFAULT now() - interval '2 days', paid_with text DEFAULT 'card', pickup_slot_start timestamptz,
  pickup_slot_end timestamptz, is_seed boolean DEFAULT false, book_by timestamptz, close_reason text, closed_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, slot_end timestamptz, pickup_day date,
  porch_mode text, porch_until timestamptz, buyer_missed_at timestamptz, updated_at timestamptz, reminded_24h_at timestamptz,
  reminded_1h_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, confirmed_by text, confirmed_at timestamptz,
  set_out_at timestamptz, set_out_photo_path text, set_out_note text, picked_up_at timestamptz, picked_up_photo_path text,
  seller_confirmed_at timestamptz, no_show_reported_at timestamptz, no_show_answer_by timestamptz,
  missed_set_out_photo_path text, set_out_distance_m numeric, held_nudged_at timestamptz);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid,
  reporter_side text, reason text, note text, photo_paths text[], other_side_note text, other_side_photo_paths text[],
  other_side_at timestamptz, status text DEFAULT 'open', withdrawn_at timestamptz, created_at timestamptz DEFAULT now(),
  is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_refund_requests (order_id uuid, problem_id uuid, status text, return_agreed_at timestamptz);
CREATE TABLE public.declutter_seller_deliveries (order_id uuid, buyer_id uuid, seller_id uuid, status text, slot_start timestamptz,
  slot_end timestamptz, delivered_at timestamptz, dropoff_area text, handoff text, reminded_hours integer[]);
CREATE TABLE public.notes (user_id uuid, kind text, title text, body text);
CREATE TABLE public.closes (order_id uuid, reason text, strike_side text, strike_reason text, why text);
CREATE TABLE public.completes (order_id uuid, by text);
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.is_test_subject(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $f$;
CREATE FUNCTION public.declutter_seller_out(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE plpgsql AS $f$
DECLARE o public.declutter_orders; BEGIN SELECT * INTO o FROM public.declutter_orders WHERE id = p;
IF NOT FOUND THEN RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'; END IF; RETURN o; END $f$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $f$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $f$;
CREATE FUNCTION public.declutter_pickup_anchor(timestamptz, date) RETURNS timestamptz LANGUAGE sql AS $f$ SELECT $1 $f$;
CREATE FUNCTION public.declutter_start_no_show_answer(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"result":"seller_told"}'::jsonb $f$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $f$ SELECT 'c' $f$;
CREATE FUNCTION public.declutter_order_items_named(uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '"Oak chair"' $f$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $f$ INSERT INTO public.notes VALUES (u, k, title, body) $f$;
CREATE FUNCTION public.declutter_notify_strict(u uuid, k text, title text, body text, link text, actor uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $f$ INSERT INTO public.notes VALUES (u, k, title, body) $f$;
CREATE FUNCTION public.declutter_notice_about(uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
CREATE FUNCTION public.declutter_close_paid_order(p uuid, r text, ss text, sr text, w text) RETURNS jsonb LANGUAGE plpgsql AS $f$
BEGIN INSERT INTO public.closes VALUES (p, r, ss, sr, w);
  UPDATE public.declutter_orders SET status = 'refunded', closed_at = now() WHERE id = p;
  RETURN '{"result":"cancelled"}'::jsonb; END $f$;
CREATE FUNCTION public.declutter_complete_handover(p uuid, by text) RETURNS jsonb LANGUAGE plpgsql AS $f$
BEGIN INSERT INTO public.completes VALUES (p, by); UPDATE public.declutter_orders SET status = 'handed_over' WHERE id = p;
  RETURN '{}'::jsonb; END $f$;
CREATE FUNCTION public.declutter_order_had_open_slot(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"auto_complete_hours":24,"reminders_hours":[24,1]}'::jsonb $f$;
CREATE FUNCTION public.declutter_delivery_when(timestamptz) RETURNS text LANGUAGE sql AS $f$ SELECT 'soon' $f$;
CREATE FUNCTION public.declutter_held_address_closed(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.declutter_pickup_remind(uuid, text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.defects VALUES (a, b, c) $f$;
`);
const base = [
  ["20261210231722_q4_95_no_show_and_handover.sql", "declutter_report_no_show"],
  ["20261210231722_q4_95_no_show_and_handover.sql", "declutter_my_handover"],
  ["20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql", "declutter_withdraw_problem"],
  ["20261213071506_dec_notices_clear_reopen_words_nudge_title.sql", "declutter_handover_sweep"],
];
for (const [f, n] of base) {
  try { await db.exec(fnFrom(f, n)); } catch (e) { check(`base ${n} from ${f} applies`, false, e.message); }
}
if (!skip) {
  const sql = readFileSync(DIR + NEW, "utf8");
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(sql); check(`the migration applies (run ${i} of 3)`, true); } catch (e) { check(`the migration applies (run ${i} of 3)`, false, e.message); }
  }
}

const as = async (uid, sql) => {
  try {
    await db.exec(`SELECT set_config('request.uid', '${uid ?? ""}', false)`);
    const r = await db.query(sql);
    return { rows: r.rows };
  } catch (e) { return { error: e.message }; }
};
const one = (r) => (r.rows?.[0] ? Object.values(r.rows[0])[0] : undefined);
const row = async (sql) => (await db.query(sql)).rows[0] ?? {};
async function order(n, { handover = "pickup_home", missed = true, paidWith = "card" } = {}) {
  await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, paid_with)
      VALUES ('${O(n)}', '${BUYER}', '${SELLER}', 'paid', '${handover}', '${paidWith}');
    INSERT INTO public.declutter_bookings (order_id, slot_start, slot_end, buyer_missed_at)
      VALUES ('${O(n)}', now() - interval '2 hours', now() - interval '90 minutes', ${missed ? "now() - interval '1 day'" : "NULL"});
    INSERT INTO public.declutter_handovers (order_id, code) VALUES ('${O(n)}', 'c');`);
}
const report = (uid, n) => as(uid, `SELECT public.declutter_report_no_show('${O(n)}') AS r`);
const answer = (n, note, uid = BUYER) => as(uid, `SELECT public.declutter_answer_buyer_no_show('${O(n)}', '${note}', '{}'::text[]) AS r`);
const age = (n) => db.exec(`UPDATE public.declutter_handovers SET buyer_no_show_answer_by = now() - interval '1 minute' WHERE order_id = '${O(n)}'`).catch(() => {});
// The sweep must run to the end each time, or a "nothing closed" check would pass on an error.
const sweep = async () => {
  const r = await as(null, `SELECT public.declutter_handover_sweep() AS r`);
  check("  (the sweep runs)", !r.error, r.error);
  return r;
};
const closes = async (n) => (await db.query(`SELECT * FROM public.closes WHERE order_id = '${O(n)}'`)).rows;

// 1. The seller's second report: the buyer is told and has 24 hours; nothing closes.
await order(1);
const r1 = one(await report(SELLER, 1));
check("the seller's second report answers buyer_told, with a time 24 hours on", r1?.result === "buyer_told" && !!r1?.answer_by, JSON.stringify(r1));
check("  and nothing is closed (no refund, no strike)", (await closes(1)).length === 0 && (await row(`SELECT status FROM public.declutter_orders WHERE id = '${O(1)}'`)).status === "paid");
const h1 = await row(`SELECT * FROM public.declutter_handovers WHERE order_id = '${O(1)}'`);
check("  the answer time is 24 hours from the report", h1.buyer_no_show_answer_by && Math.abs(new Date(h1.buyer_no_show_answer_by) - new Date(h1.buyer_no_show_reported_at) - 86_400_000) < 1000, JSON.stringify(h1));
const told = (await db.query(`SELECT * FROM public.notes WHERE user_id = '${BUYER}' AND title = 'The seller says you missed your pickup again'`)).rows;
check("  the buyer is told to answer within 24 hours, with the price and the strike named", told.length === 1 && /answer within 24 hours/.test(told[0].body) && /strike/.test(told[0].body), JSON.stringify(told));
check("the seller's report sent again answers the same", one(await report(SELLER, 1))?.result === "buyer_told" && (await closes(1)).length === 0);
check("the buyer can't report the seller back while it runs", /buyer_no_show_reported/.test((await report(BUYER, 1)).error ?? ""), JSON.stringify(await report(BUYER, 1)));
const my = one(await as(BUYER, `SELECT public.declutter_my_handover('${O(1)}') AS r`));
check("declutter_my_handover returns the buyer's answer time", !!my?.buyer_no_show_answer_by, JSON.stringify(my));

// 2. Within the 24 hours the sweep closes nothing.
await sweep();
check("inside the 24 hours the sweep closes nothing", (await closes(1)).length === 0);

// 3. No answer: after 24 hours the sweep closes it exactly as the one tap did.
await age(1);
await sweep();
const c1 = await closes(1);
check("after 24 hours with no answer the sweep closes it as before (buyer_no_show, buyer strike, same words)",
  c1.length === 1 && c1[0].reason === "buyer_no_show" && c1[0].strike_side === "buyer" && c1[0].strike_reason === "not_picked_up"
    && c1[0].why === "You missed a booked Declutter pickup again. The item price was refunded.", JSON.stringify(c1));

// 4. An answer: a problem for Louisiana Helpr, money held, nothing closed by the sweep.
await order(2);
await report(SELLER, 2);
check("someone who is not the buyer can't answer", /wrong_side/.test((await answer(2, "I was there.", SELLER)).error ?? ""));
check("an empty answer is refused", /note_required/.test((await answer(2, "  ")).error ?? ""));
const pid = one(await answer(2, "I was there at 3, I knocked twice."));
const p2 = await row(`SELECT * FROM public.declutter_problems WHERE order_id = '${O(2)}'`);
check("the buyer's answer opens one problem: the seller's report, the buyer's words as the other side",
  typeof pid === "string" && p2.id === pid && p2.reporter_id === SELLER && p2.reporter_side === "seller" && p2.reason === "no_show"
    && p2.other_side_note === "I was there at 3, I knocked twice." && p2.status === "open", JSON.stringify(p2));
check("  the same answer again answers the same problem", one(await answer(2, "I was there at 3, I knocked twice.")) === pid
  && Number((await row(`SELECT count(*) AS n FROM public.declutter_problems WHERE order_id = '${O(2)}'`)).n) === 1);
check("  the seller and the admins are told", (await db.query(`SELECT 1 FROM public.notes WHERE user_id = '${SELLER}' AND title = 'The buyer answered your report'`)).rows.length === 1
  && (await db.query(`SELECT 1 FROM public.notes WHERE user_id = '${ADMIN}' AND title = 'Declutter problem reported'`)).rows.length === 1);
await age(2);
await sweep();
check("  after the 24 hours the open problem holds it: nothing closed", (await closes(2)).length === 0);
check("a late answer is refused", /no_show_answer_late/.test((await answer(2, "Another try.")).error ?? ""));

// 5. The seller takes the problem back: the clock ends, so the sweep never strikes a buyer who answered.
await as(SELLER, `SELECT public.declutter_withdraw_problem('${pid}')`);
const h2 = await row(`SELECT * FROM public.declutter_handovers WHERE order_id = '${O(2)}'`);
check("a seller taking back the problem ends the buyer's clock", h2.buyer_no_show_reported_at == null && h2.buyer_no_show_answer_by == null, JSON.stringify(h2));
await sweep();
check("  and the sweep then strikes nobody", (await closes(2)).length === 0);

// 6. Porch: no auto-pay while the buyer's 24 hours run, and none when they pass with no answer (it closes instead).
await order(3, { handover: "porch" });
await db.exec(`UPDATE public.declutter_handovers SET set_out_at = now() - interval '2 days', set_out_photo_path = 'p' WHERE order_id = '${O(3)}';
  UPDATE public.declutter_bookings SET slot_start = now() - interval '2 days', porch_until = now() - interval '1 day' WHERE order_id = '${O(3)}'`);
await report(SELLER, 3);
await sweep();
check("porch: no auto-pay while the buyer's 24 hours run", (await db.query(`SELECT 1 FROM public.completes WHERE order_id = '${O(3)}'`)).rows.length === 0
  && (await closes(3)).length === 0);

// 7. The first miss is unchanged: rebook once.
await order(4, { missed: false });
check("the first miss still lets the buyer rebook (unchanged)", one(await report(SELLER, 4))?.result === "buyer_may_rebook");

const defects = (await db.query(`SELECT * FROM public.defects`)).rows;
check("the sweep logged no defect", defects.length === 0, JSON.stringify(defects));

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
