#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-46: 20261209171446_q4_46_declutter_refund_reads_and_notices.sql, applied
 * 3x for replay-safety.
 *   DEC-233  declutter_my_refunded_cents returns a gift-only order's refund (part, after handover); card orders as before;
 *            a late-paid expired order still comes from the DEC-137 branch, once.
 *   DEC-234  declutter_full_refund_cents equals the refund_cents declutter_record_refund writes for
 *            declutter_refund_after_handover('refund_request_full') (paid = total - delivery kept, fee =
 *            declutter_card_fee_left), for plain, Helpr-delivery, mixed-gift, gift-only and setup-fee orders.
 *   DEC-243  declutter_my_refund_todos lists returns waiting on the caller (seller: dropped off / collect soon; buyer: no
 *            photo / no address), due at the backstop, and nothing for the side not waited on.
 *   DEC-246  declutter_selling_home (restated over FTU-1782, whose free-item rules it keeps): a bundle sale earns
 *            items_cents (no second discount), a part refund comes off, a
 *            full refund after handover is no sale and earns 0.
 *   DEC-256  declutter_report_problem tells the buyer about their purchase (the seller about their sale), and says to add
 *            their side and that we usually decide within 2 days.
 *
 *   node src/test/pglite/fixQueueQ446Reads.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ446Reads.pglite.mjs  # RED: each function's previous newest CREATE
 *
 * Real: the five functions, declutter_record_refund (20261105042758), declutter_card_fee_left, declutter_card_fee_estimate,
 * declutter_order_gift_net_cents, declutter_return_backstop_at. Stubbed, and said so: tables cut to the columns read;
 * auth.uid from request.uid; require_feature / feature_enabled_for always on; declutter_delivery_reserved_cents reads a
 * one-column table; declutter_lock_order / declutter_order_side / declutter_problem_window_open / is_caller_banned /
 * declutter_order_items_named are one-liners; declutter_notify records. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261209171446_q4_46_declutter_refund_reads_and_notices.sql";
const OLD = {
  declutter_my_refunded_cents: "20261203191951_declutter_refunded_cents_late_pay.sql",
  declutter_full_refund_cents: "20261026155251_declutter_refund_requests.sql",
  declutter_my_refund_todos: "20261102002217_declutter_my_refund_todos.sql",
  declutter_selling_home: "20261209083513_free_items_not_sales_ftu1782.sql",
  declutter_report_problem: "20261103222939_q2390_helpr_answer_take_item_report_problem_answer_no_show_fault_report_copy_not_found_is_404.sql",
};
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: each function's previous newest CREATE (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 3) + tag.length + 1);
}
const U = (n) => `4a460000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), ADMIN = U(9);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.feature_enabled_for(p text) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE TABLE public.user_roles (user_id uuid, role text);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
    items_cents integer NOT NULL DEFAULT 0, bundle_discount_cents integer NOT NULL DEFAULT 0, total_cents integer NOT NULL DEFAULT 0,
    delivery_cents integer NOT NULL DEFAULT 0, card_fee_cents integer, gift_cents integer NOT NULL DEFAULT 0,
    setup_fee_cents integer NOT NULL DEFAULT 0, setup_fee_state text, stripe_payment_intent_id text, paid_at timestamptz);
  CREATE TABLE public.reserved (order_id uuid PRIMARY KEY, cents integer);
  CREATE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql STABLE
    AS $f$ SELECT COALESCE((SELECT cents FROM public.reserved WHERE order_id = p), 0) $f$;
  CREATE TABLE public.gift_cards (amount numeric, restored_from_declutter_order_id uuid, restored_declutter_refund_key text);
  -- DEC-140 (20261215194701): the gift net subtracts the give-back ledger too.
  CREATE TABLE public.declutter_gift_restores (refund_key text, order_id uuid, restore_cents integer);
  CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_payment_intent_id text UNIQUE,
    reason text, fee_policy text, paid_cents integer, card_fee_cents integer, kept_cents integer DEFAULT 0, refund_cents integer,
    gift_refund_cents integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'pending', stripe_refund_ref text);
  CREATE UNIQUE INDEX ON public.declutter_refunds (order_id) WHERE stripe_payment_intent_id IS NULL;
  CREATE TABLE public.declutter_hand_refunds (stripe_refund_id text, stripe_payment_intent_id text, amount_cents integer, failed_at timestamptz);
  CREATE TABLE public.declutter_delivery_refunds (order_id uuid, stripe_payment_intent_id text, refund_cents integer, status text);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, seller_id uuid, status text,
    current_price_cents integer, live_at timestamptz, sale_mode text, drop_pct integer);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, item_title text,
    created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, answer_by timestamptz,
    offer_answer_by timestamptz, return_way text, return_by timestamptz, return_day date, return_at timestamptz,
    return_address text, return_dropped_off_at timestamptz, returned_at timestamptz, problem_id uuid);
  CREATE TABLE public.declutter_payouts (order_id uuid PRIMARY KEY, refunded_cents integer NOT NULL DEFAULT 0);
  CREATE TABLE public.declutter_item_views (item_id uuid, viewer_id uuid, device_id uuid, created_at timestamptz);
  CREATE TABLE public.declutter_watchlist (item_id uuid, user_id uuid, created_at timestamptz);
  CREATE TABLE public.declutter_item_private (item_id uuid, drops_stopped boolean);
  CREATE TABLE public.declutter_saver_offer_sends (item_id uuid, created_at timestamptz);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid,
    reporter_side text, reason text, note text, photo_paths text[], status text NOT NULL DEFAULT 'open');
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
    AS $f$ SELECT * FROM public.declutter_orders WHERE id = p $f$;
  CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
    AS $f$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $f$;
  CREATE FUNCTION public.declutter_problem_window_open(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '"Oak chair"' $f$;
  CREATE TABLE public.told (user_id uuid, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS $f$ INSERT INTO public.told VALUES (u, ti, m, l) $f$;
`);
for (const name of ["declutter_card_fee_left", "declutter_card_fee_estimate", "declutter_order_gift_net_cents",
  "declutter_return_backstop_at"]) await db.exec(newestFunction(name).stmt);
await db.exec(fnFrom("20261105042758_declutter_gift_refund_rows.sql", "declutter_record_refund"));
if (skip) for (const [name, file] of Object.entries(OLD)) await db.exec(fnFrom(file, name));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => { await db.exec(`SET request.uid = '${uid}'`); try { return await q(sql, p); } finally { await db.exec("RESET request.uid"); } };

// ---------- DEC-234: what the screens say vs what is sent ----------
const cases = [
  // id, total, card fee, reserved (delivery kept), gift, setup fee / state, pi
  { n: 11, label: "plain card order", total: 4270, fee: 154, reserved: 0, gift: 0 },
  { n: 12, label: "Helpr delivery ($60, $16 kept, $2.04 fee: the finding's example)", total: 6000, fee: 204, reserved: 1600, gift: 0 },
  { n: 13, label: "mixed gift + card", total: 5000, fee: 60, reserved: 0, gift: 3000 },
  { n: 14, label: "gift only", total: 2500, fee: null, reserved: 0, gift: 2500, pi: null },
  { n: 15, label: "seller delivery, no fee read", total: 3500, fee: null, reserved: 0, gift: 0 },
  { n: 16, label: "charge carried the setup fee", total: 4000, fee: 155, reserved: 0, gift: 0, setup: 200, state: "claimed" },
];
for (const c of cases) {
  const pi = c.pi === null ? null : `pi_${c.n}`;
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, card_fee_cents, gift_cents,
           setup_fee_cents, setup_fee_state, stripe_payment_intent_id, items_cents)
           VALUES ($1, $2, $3, 'handed_over', $4, $5, $6, $7, $8, $9, $4)`,
    [U(c.n), BUYER, SELLER, c.total, c.fee, c.gift, c.setup ?? 0, c.state ?? null, pi]);
  if (c.reserved) await q(`INSERT INTO public.reserved VALUES ($1, $2)`, [U(c.n), c.reserved]);
  const shown = (await q(`SELECT public.declutter_full_refund_cents($1) AS c`, [U(c.n)]))[0].c;
  // Exactly declutter_refund_after_handover's 'refund_request_full' call (20261118002340).
  await q(`SELECT public.declutter_record_refund(o.id, o.stripe_payment_intent_id, 'refund_request_full',
             o.total_cents - public.declutter_delivery_reserved_cents(o.id),
             public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id)))
           FROM public.declutter_orders o WHERE o.id = $1`, [U(c.n)]);
  const sent = (await q(`SELECT refund_cents FROM public.declutter_refunds WHERE order_id = $1`, [U(c.n)]))[0].refund_cents;
  check(shown === sent, `DEC-234 ${c.label}: the full refund shown equals the refund sent`, { shown, sent });
}

// ---------- DEC-233: a gift-only order's refund is counted ----------
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, gift_cents, items_cents)
         VALUES ($1, $2, $3, 'handed_over', 3000, 3000, 3000)`, [U(21), BUYER, SELLER]);
await q(`INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, card_fee_cents,
         refund_cents, gift_refund_cents, status) VALUES ($1, NULL, 'refund_request_part', 'agreed_part', 3000, 0, 1000, 1000, 'succeeded')`, [U(21)]);
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, items_cents, stripe_payment_intent_id)
         VALUES ($1, $2, $3, 'handed_over', 3000, 3000, 'pi_22')`, [U(22), BUYER, SELLER]);
await q(`INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, card_fee_cents,
         refund_cents, status) VALUES ($1, 'pi_22', 'refund_request_part', 'agreed_part', 3000, 0, 700, 'succeeded')`, [U(22)]);
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, items_cents)
         VALUES ($1, $2, $3, 'expired', 3000, 3000)`, [U(23), BUYER, SELLER]);
await q(`INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, card_fee_cents,
         refund_cents, status) VALUES ($1, 'pi_late23', 'order_closed', 'full_platform_absorbs', 3000, 0, 3000, 'succeeded')`, [U(23)]);
const ref = await as(BUYER, `SELECT order_id, refunded_cents FROM public.declutter_my_refunded_cents($1::uuid[]) ORDER BY order_id`,
  [`{${U(21)},${U(22)},${U(23)}}`]);
const by = Object.fromEntries(ref.map((r) => [r.order_id, r.refunded_cents]));
check(by[U(21)] === 1000, "DEC-233 a gift-only order's part refund is counted", by[U(21)]);
check(by[U(22)] === 700, "DEC-233 control: a card order's part refund as before", by[U(22)]);
check(ref.filter((r) => r.order_id === U(23)).length === 1 && by[U(23)] === 3000, "DEC-233 control: a late-paid expired order once (DEC-137)", ref);

// ---------- DEC-243: returns that wait on someone ----------
const R = (n) => U(300 + n);
const ret = [
  // n, way, dropped off, address, return_at (h), whose row
  { n: 1, way: "drop_off", dropped: false, addr: null, at: null, waits: "buyer" },
  { n: 2, way: "drop_off", dropped: true, addr: null, at: null, waits: "seller" },
  { n: 3, way: "collect", dropped: false, addr: null, at: 30, waits: "buyer" },
  { n: 4, way: "collect", dropped: false, addr: "12 Elm St", at: 6, waits: "seller" },
  { n: 5, way: "collect", dropped: false, addr: "12 Elm St", at: 40, waits: null },
];
for (const r of ret) {
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, items_cents) VALUES ($1, $2, $3, 'handed_over', 2000, 2000)`,
    [R(r.n), BUYER, SELLER]);
  await q(`INSERT INTO public.declutter_cart_items (order_id, item_title) VALUES ($1, 'Lamp')`, [R(r.n)]);
  await q(`INSERT INTO public.declutter_refund_requests (id, order_id, status, return_way, return_by, return_day, return_at,
           return_address, return_dropped_off_at) VALUES ($1, $1, 'returning', $2, now() + interval '3 days', $3,
           CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(hours => $4::int) END, $5, CASE WHEN $6 THEN now() END)`,
    [R(r.n), r.way, r.way === "drop_off" ? new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) : null, r.at, r.addr, r.dropped]);
}
const sellerTodos = await as(SELLER, `SELECT request_id, status, due_at FROM public.declutter_my_refund_todos()`);
const buyerTodos = await as(BUYER, `SELECT request_id, status, due_at FROM public.declutter_my_refund_todos()`);
for (const r of ret) {
  const inS = sellerTodos.some((t) => t.request_id === R(r.n));
  const inB = buyerTodos.some((t) => t.request_id === R(r.n));
  check(inS === (r.waits === "seller") && inB === (r.waits === "buyer"),
    `DEC-243 ${r.way}${r.dropped ? " dropped off" : ""}${r.addr ? " with address" : ""}${r.at ? ` at +${r.at}h` : ""}: waits on ${r.waits ?? "nobody yet"}`, { inS, inB });
}
const due = buyerTodos.find((t) => t.request_id === R(1));
const backstop = (await q(`SELECT public.declutter_return_backstop_at(r) AS b FROM public.declutter_refund_requests r WHERE id = $1`, [R(1)]))[0].b;
check(!!due && due.status === "returning" && +new Date(due.due_at) === +new Date(backstop), "DEC-243 a return is due at its backstop", due);

// ---------- DEC-246: selling home earnings ----------
const S2 = U(5);
const sale = async (n, items, bundle, refunded) => {
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, items_cents, bundle_discount_cents, total_cents, paid_at)
           VALUES ($1, $2, $3, 'handed_over', $4, $5, $4, now() - interval '1 day')`, [U(n), BUYER, S2, items, bundle]);
  await q(`INSERT INTO public.declutter_payouts VALUES ($1, $2)`, [U(n), refunded]);
};
await sale(41, 4500, 500, 0);     // bundle: three items listed at $50 sold for $45 (items_cents is already $45)
await sale(42, 3000, 0, 1000);    // part refund after handover
await sale(43, 2000, 0, 2000);    // full refund after handover
await sale(44, 0, 0, 0);          // a free item handed over (FTU-1782: a giveaway, not a sale; kept in the restatement)
await q(`INSERT INTO public.declutter_items (seller_id, status, current_price_cents) VALUES ($1, 'live', 0), ($1, 'live', 1500)`, [S2]);
const home = (await as(S2, `SELECT public.declutter_selling_home() AS h`))[0].h;
check(home.week.earnings_cents === 4500 + 2000 + 0, "DEC-246 earnings: bundle not discounted twice, refunds come off", home.week.earnings_cents);
check(home.week.sales === 2, "DEC-246 a sale refunded in full after handover is no sale", home.week.sales);
check(home.live_count === 1 && home.live_value_cents === 1500, "FTU-1782 kept: a free listing is not an item for sale", { n: home.live_count, v: home.live_value_cents });

// ---------- DEC-256: the problem notice ----------
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, items_cents, total_cents) VALUES ($1, $2, $3, 'paid', 2000, 2000),
         ($4, $2, $3, 'paid', 2000, 2000)`, [U(51), BUYER, SELLER, U(52)]);
await as(SELLER, `SELECT public.declutter_report_problem($1, 'no_show', 'The buyer never came', '{}')`, [U(51)]);
await as(BUYER, `SELECT public.declutter_report_problem($1, 'damaged', 'Leg is cracked', '{}')`, [U(52)]);
const toBuyer = (await q(`SELECT title, message FROM public.told WHERE user_id = $1`, [BUYER]))[0];
const toSeller = (await q(`SELECT title, message FROM public.told WHERE user_id = $1`, [SELLER]))[0];
check(toBuyer?.title === "A problem was reported on your purchase", "DEC-256 the buyer is told about their purchase, not a sale", toBuyer?.title);
check(toSeller?.title === "A problem was reported on your sale", "DEC-256 control: the seller is told about their sale", toSeller?.title);
check(/^The seller reported a problem with "Oak chair"\. Add your side, with photos, from your order/.test(toBuyer?.message ?? "")
  && /usually within 2 days\.$/.test(toBuyer?.message ?? ""), "DEC-256 the notice says who reported, to add your side, and when we decide", toBuyer?.message);
check(/^The buyer reported a problem with "Oak chair"\./.test(toSeller?.message ?? "") && !/may ask you for photos/.test(toSeller?.message ?? ""),
  "DEC-256 the seller's notice names the buyer and drops \"we may ask you for photos\"", toSeller?.message);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
