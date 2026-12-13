#!/usr/bin/env node
/**
 * PGlite proof for DEC-572 (Declutter deep audit 12-03): 20261213071933_dec572_declutter_admin_stop_sale.sql, applied 3x.
 * declutter_admin_stop_sale on a reported listing a buyer has:
 *   reserved (unpaid): the cart line goes, the order closes superseded/not_payable, the listing is removed, the buyer
 *     hears nothing was charged, the seller reads the reason, the reports are resolved; answers 'removed'.
 *   paid: a system problem opens (once, a second call adds none), both sides are told, the item stays sold (the money
 *     stays held), the reports are resolved; answers 'problem_opened'.
 * Refused: a member, the buyer (another admin decides), a live listing (Take It Down is its path), a blank reason.
 *
 *   node src/test/pglite/dec572AdminStopSale.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec572AdminStopSale.pglite.mjs  # RED: the function does not exist
 *
 * Stubs: auth.uid (request.uid), has_role, require_feature, is_caller_banned, declutter_notify (records), and
 * declutter_lock_order (SELECT ... FOR UPDATE, its real shape). pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const FILE = new URL("../../../supabase/migrations/20261213071933_dec572_declutter_admin_stop_sale.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `57200000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(9), SELLER = U(1), BUYER = U(2), MEMBER = U(3);
const ITEM_R = U(11), ITEM_S = U(12), ITEM_L = U(13);
const ORDER_R = U(21), ORDER_S = U(22);
const REPORT_R = U(31), REPORT_S = U(32);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT u = '${ADMIN}' $f$;
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE TABLE public.notes (user_id uuid, kind text, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_actor uuid)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_user, p_kind, p_title, p_message, p_link) $f$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, status text, updated_at timestamptz);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, review_note text, updated_at timestamptz);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, close_reason text,
    closed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
    AS $f$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $f$;
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid,
    order_id uuid, status text, closed_at timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
    close_reason text, closed_at timestamptz, updated_at timestamptz);
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid,
    reporter_side text, reason text, note text, photo_paths text[], status text NOT NULL DEFAULT 'open', is_seed boolean DEFAULT false);
  CREATE UNIQUE INDEX declutter_problems_one_open ON public.declutter_problems (order_id) WHERE status = 'open';
  CREATE TABLE public.reports (id uuid PRIMARY KEY, reported_type text, reported_id uuid, status text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);

  INSERT INTO public.declutter_items VALUES ('${ITEM_R}', '${SELLER}', 'Lamp', 'reserved', now()),
    ('${ITEM_S}', '${SELLER}', 'Chair', 'sold', now()), ('${ITEM_L}', '${SELLER}', 'Rug', 'live', now());
  INSERT INTO public.declutter_item_private (item_id) VALUES ('${ITEM_R}'), ('${ITEM_S}'), ('${ITEM_L}');
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status) VALUES
    ('${ORDER_R}', '${BUYER}', '${SELLER}', 'awaiting_payment'), ('${ORDER_S}', '${BUYER}', '${SELLER}', 'paid');
  INSERT INTO public.declutter_cart_items (item_id, buyer_id, order_id, status) VALUES
    ('${ITEM_R}', '${BUYER}', '${ORDER_R}', 'in_cart'), ('${ITEM_S}', '${BUYER}', '${ORDER_S}', 'paid');
  INSERT INTO public.reports VALUES ('${REPORT_R}', 'declutter_item', '${ITEM_R}', 'pending'),
    ('${REPORT_S}', 'declutter_item', '${ITEM_S}', 'pending');
`);
if (!skip) {
  const sql = readFileSync(FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const as = async (uid, q) => {
  await db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
  try { return { rows: (await db.query(q)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const one = async (q) => (await db.query(q)).rows[0];
const call = (item, note = "Prohibited item", report = "NULL") => `SELECT public.declutter_admin_stop_sale('${item}', '${note}', ${report === "NULL" ? "NULL" : `'${report}'`}) AS a`;

check(/not_admin/.test((await as(MEMBER, call(ITEM_R))).error ?? ""), "a member is refused");
check(/not_admin/.test((await as(BUYER, call(ITEM_R))).error ?? ""), "the buyer (a member) is refused");
check(/sale_not_stoppable/.test((await as(ADMIN, call(ITEM_L))).error ?? ""), "a live listing is refused (Take It Down is its path)");
check(/review_note_required/.test((await as(ADMIN, call(ITEM_R, "  "))).error ?? ""), "a blank reason is refused");

const r1 = await as(ADMIN, call(ITEM_R, "Prohibited item", REPORT_R));
check(r1.rows?.[0]?.a === "removed", "an unpaid reserved sale answers removed", r1);
check((await one(`SELECT status FROM public.declutter_items WHERE id = '${ITEM_R}'`))?.status === "removed", "the reserved listing comes down");
const ord = await one(`SELECT status, close_reason FROM public.declutter_orders WHERE id = '${ORDER_R}'`);
check(ord?.status === "superseded" && ord?.close_reason === "not_payable", "its awaiting_payment order closes not_payable (a late payment is refunded in full)", ord);
check((await one(`SELECT status FROM public.declutter_cart_items WHERE item_id = '${ITEM_R}'`))?.status === "removed", "the cart line leaves the cart");
check(/Nothing was charged/.test((await one(`SELECT message FROM public.notes WHERE user_id = '${BUYER}' AND title = 'Item taken down'`))?.message ?? ""), "the buyer hears nothing was charged");
check(/Prohibited item/.test((await one(`SELECT message FROM public.notes WHERE user_id = '${SELLER}' AND title = 'Your listing was taken down'`))?.message ?? ""), "the seller reads the reason");
check((await one(`SELECT status FROM public.reports WHERE id = '${REPORT_R}'`))?.status === "resolved", "the report is resolved");

const r2 = await as(ADMIN, call(ITEM_S, "Prohibited item", REPORT_S));
check(r2.rows?.[0]?.a === "problem_opened", "a paid sale answers problem_opened", r2);
const prob = await one(`SELECT reporter_side, reason, note, status FROM public.declutter_problems WHERE order_id = '${ORDER_S}'`);
check(prob?.reporter_side === "system" && prob?.reason === "other" && prob?.status === "open", "a system problem opens on the paid order", prob);
check(!/Prohibited item/.test(prob?.note ?? "x"), "the problem note both sides read is not the admin's words", prob?.note);
check((await one(`SELECT status FROM public.declutter_orders WHERE id = '${ORDER_S}'`))?.status === "paid", "the paid order is left paid (the money stays held for the decision)");
check(Number((await one(`SELECT count(*) AS n FROM public.notes WHERE title = 'Louisiana Helpr is looking at this order'`))?.n) === 2, "both sides are told");
check((await one(`SELECT status FROM public.reports WHERE id = '${REPORT_S}'`))?.status === "resolved", "the paid listing's report is resolved");
await as(ADMIN, call(ITEM_S));
check(Number((await one(`SELECT count(*) AS n FROM public.declutter_problems WHERE order_id = '${ORDER_S}'`))?.n) === 1, "a second stop opens no second problem");
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
