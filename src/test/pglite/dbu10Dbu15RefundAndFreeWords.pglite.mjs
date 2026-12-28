#!/usr/bin/env node
/**
 * PGlite proof for 20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql.
 *   DBU-10: a refund our team decided reads as ours while the item goes back, with the amount that will be sent.
 *   DBU-15: a problem on a free item or a trade never says money is held; a paid sale's notices are unchanged.
 *
 *   node src/test/pglite/dbu10Dbu15RefundAndFreeWords.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dbu10Dbu15RefundAndFreeWords.pglite.mjs  # RED: the bodies before it
 *
 * The old bodies come verbatim from their newest CREATE before this migration; the helpers they call are plain stubs
 * (declutter_full_refund_cents answers 4000 for every order; notices are recorded).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
function cutFn(file, name) {
  const s = read(file);
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const body = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], body) + tag[1].length)};`;
}
const Q516 = "20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql";
const OLD = [
  cutFn("20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql", "declutter_refund_request_view"),
  cutFn(Q516, "declutter_report_problem"), cutFn(Q516, "declutter_answer_no_show"),
  cutFn("20261215210440_dec175_buyer_answers_seller_no_show.sql", "declutter_answer_buyer_no_show"),
  cutFn("20261207102543_declutter_admin_sales_waiting_on_a_check.sql", "declutter_admin_flagged_sale_to_problem"),
  cutFn("20261213071933_dec572_declutter_admin_stop_sale.sql", "declutter_admin_stop_sale"),
];
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN] = [1, 2, 3].map(id);
const db = await PGlite.create();
const fn = (sig, ret, body, lang = "sql") => `CREATE FUNCTION public.${sig} RETURNS ${ret} LANGUAGE ${lang} AS $$ ${body} $$;`;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, handover text DEFAULT 'porch', paid_with text DEFAULT 'card', buyer_id uuid, seller_id uuid,
  handed_over_at timestamptz DEFAULT now(), items_cents integer, premium_cents integer, total_cents integer, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, reason text, note text, answer_by timestamptz,
  photo_paths text[], offer_cents integer, offer_answer_by timestamptz, declined_at timestamptz, return_by timestamptz, returned_at timestamptz, created_at timestamptz DEFAULT now(),
  return_way text, return_day date, return_at timestamptz, return_dropped_off_at timestamptz, return_address text, return_lat numeric, return_lng numeric,
  seller_note text, seller_photo_paths text[], problem_id uuid, refund_id uuid, admin_refund_reason text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, refund_cents integer, status text);
CREATE TABLE public.declutter_payouts (order_id uuid);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[],
  status text NOT NULL DEFAULT 'open', decide_by timestamptz, other_side_note text, other_side_photo_paths text[], other_side_at timestamptz, is_seed boolean);
CREATE UNIQUE INDEX one_open ON public.declutter_problems (order_id) WHERE status = 'open';
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, no_show_reported_at timestamptz, no_show_answer_by timestamptz,
  buyer_no_show_reported_at timestamptz, buyer_no_show_answer_by timestamptz);
CREATE TABLE public.user_roles (user_id uuid, role text);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
CREATE TABLE public.notices (user_id uuid, title text, message text);
${fn("require_feature(k text)", "void", "SELECT")}
${fn("is_caller_banned()", "boolean", "SELECT false")}
${fn("is_test_subject(u uuid)", "boolean", "SELECT false")}
${fn("declutter_order_side(b uuid, s uuid, u uuid)", "text", "SELECT CASE WHEN b = u THEN 'buyer' WHEN s = u THEN 'seller' END")}
${fn("declutter_lock_order(p uuid)", "public.declutter_orders", "SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE")}
CREATE FUNCTION public.declutter_order_pickup_points(p uuid) RETURNS TABLE (address text) LANGUAGE sql AS $$ SELECT '1 Oak'::text $$;
${fn("declutter_sale_decided(p uuid)", "boolean", "SELECT false")}
${fn("declutter_payout_unsent(p uuid)", "boolean", "SELECT true")}
${fn("declutter_problem_window_open(p uuid)", "boolean", "SELECT true")}
${fn("declutter_full_refund_cents(p uuid)", "integer", "SELECT 4000")}
${fn("declutter_delivery_reserved_cents(p uuid)", "integer", "SELECT 0")}
${fn("declutter_shipping_reserved_cents(p uuid)", "integer", "SELECT NULL::integer")}
${fn("declutter_return_backstop_at(r public.declutter_refund_requests)", "timestamptz", "SELECT r.return_by")}
${fn("declutter_order_items_named(p uuid)", "text", "SELECT '\"Lamp\"'")}
${fn("declutter_notify(u uuid, y text, t text, m text, l text, o uuid DEFAULT NULL)", "void", "INSERT INTO public.notices VALUES (u, t, m)")}
SET check_function_bodies = off;
${OLD.join("\n")}
`);
const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) { try { await db.exec(read("20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql")); } catch (e) { applyError = String(e.message ?? e); break; } }
check(applyError === null, `applied x${runs} -> ${applyError ?? "ok"}`);

let n = 100;
const order = async (paidWith = "card", status = "paid") => {
  const o = id(++n);
  await db.exec(`INSERT INTO public.declutter_orders (id, status, paid_with, buyer_id, seller_id, items_cents, premium_cents, total_cents) VALUES ('${o}', '${status}', '${paidWith}', '${BUYER}', '${SELLER}', 4000, 270, 4270)`);
  return o;
};
const as = (u) => db.exec(`SELECT set_config('request.jwt.claim.sub', '${u}', false)`);
const view = async (o) => { await as(BUYER); return (await db.query(`SELECT public.declutter_refund_request_view('${o}') AS v`)).rows[0].v.request; };
const returning = async (adminReason) => {
  const o = await order("card", "handed_over");
  await db.exec(`INSERT INTO public.declutter_refund_requests (order_id, status, reason, note, answer_by, return_by, admin_refund_reason)
    VALUES ('${o}', 'returning', 'damaged', 'x', now(), now() + interval '3 days', ${adminReason ? `'${adminReason}'` : "NULL"})`);
  return view(o);
};
const seller = await returning(null), noFault = await returning("admin_no_fault"), buyerFault = await returning("admin_buyer_fault");
check(seller.admin_decided === false && seller.return_refund_cents === 4000 && seller.return_keeps_fee === false, `DBU-10 the seller agreed: theirs, the full refund -> ${JSON.stringify([seller.admin_decided, seller.return_refund_cents])}`);
check(noFault.admin_decided === true && noFault.return_refund_cents === 4000, `DBU-10 our decision, nobody's fault -> ${JSON.stringify([noFault.admin_decided, noFault.return_refund_cents])}`);
check(buyerFault.admin_decided === true && buyerFault.return_refund_cents === 4000 + 270 - 270 && buyerFault.return_keeps_fee === true, `DBU-10 against the buyer: what was paid less the service fee -> ${JSON.stringify([buyerFault.admin_decided, buyerFault.return_refund_cents, buyerFault.return_keeps_fee])}`);

// A delivery a Helpr already made (or postage used) is left out as well, and the view says so.
check(buyerFault.return_keeps_delivery === false, `DBU-10 no delivery was kept -> ${buyerFault.return_keeps_delivery}`);
await db.exec("CREATE OR REPLACE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 800 $$");
const withTrip = await returning("admin_buyer_fault");
check(withTrip.return_keeps_delivery === true && withTrip.return_refund_cents === 3200, `DBU-10 with a delivery kept too -> ${JSON.stringify([withTrip.return_keeps_delivery, withTrip.return_refund_cents])}`);
await db.exec("CREATE OR REPLACE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$");

const notices = async () => { const r = (await db.query("SELECT user_id, message FROM public.notices")).rows; await db.exec("DELETE FROM public.notices"); return r; };
const HELD = /money (stays|is) held/i;
for (const [kind, paidWith] of [["paid", "card"], ["free", "free"]]) {
  const o = await order(paidWith);
  await as(BUYER);
  await db.query(`SELECT public.declutter_report_problem('${o}', 'other', 'It is not there at all', '{}')`);
  const reported = await notices();
  const o2 = await order(paidWith);
  await db.exec(`INSERT INTO public.declutter_handovers VALUES ('${o2}', now(), now() + interval '1 day', NULL, NULL)`);
  await as(SELLER);
  await db.query(`SELECT public.declutter_answer_no_show('${o2}', 'I was there', '{}')`);
  const o3 = await order(paidWith);
  await db.exec(`INSERT INTO public.declutter_handovers VALUES ('${o3}', NULL, NULL, now(), now() + interval '1 day')`);
  await as(BUYER);
  await db.query(`SELECT public.declutter_answer_buyer_no_show('${o3}', 'I was there', '{}')`);
  // And the seller's answer to a problem the buyer already had open (the other branch of declutter_answer_no_show).
  const o4 = await order(paidWith);
  await db.exec(`INSERT INTO public.declutter_handovers VALUES ('${o4}', now(), now() + interval '1 day', NULL, NULL);
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note) VALUES ('${o4}', '${BUYER}', 'buyer', 'other', 'x')`);
  await as(SELLER);
  await db.query(`SELECT public.declutter_answer_no_show('${o4}', 'I was there', '{}')`);
  const answered = await notices();
  const all = [...reported, ...answered].filter((x) => x.user_id !== ADMIN);
  const toStaff = answered.filter((x) => x.user_id === ADMIN && /answered\./.test(x.message));
  check(toStaff.length === 2 && toStaff.every((x) => HELD.test(x.message) === (kind === "paid")), `DBU-15 ${kind}: staff notices of an answer -> ${toStaff[0]?.message}`);
  check(all.length === 4 && all.every((x) => HELD.test(x.message) === (kind === "paid")), `DBU-15 ${kind}: ${all.length} notices, money held said ${all.filter((x) => HELD.test(x.message)).length} times -> ${all[0]?.message}`);
  const staff = reported.find((x) => x.user_id === ADMIN)?.message ?? "";
  check(kind === "paid" ? /a paid sale/.test(staff) : /free item or a trade\. No money changed hands/.test(staff), `DBU-15 ${kind}: staff are told what it is -> ${staff}`);
}
for (const name of ["declutter_admin_flagged_sale_to_problem", "declutter_admin_stop_sale"]) {
  const src = (await db.query(`SELECT prosrc FROM pg_proc WHERE proname = '${name}'`)).rows[0].prosrc;
  const said = src.split("\n").filter((l) => /The money stays held until we decide/.test(l));
  check(said.length === 3 && said.every((l) => l.includes("o.paid_with = 'free'")), `DBU-15 ${name}: every held-money sentence asks if it is free`);
}
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
