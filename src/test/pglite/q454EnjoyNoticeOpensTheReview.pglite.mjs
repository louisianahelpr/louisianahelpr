#!/usr/bin/env node
/**
 * PGlite proof for 20261209213000_q4_54_enjoy_notice_opens_the_review.sql (fix queue 12-03, packet Q4-54, DEC-495).
 *
 *   node src/test/pglite/q454EnjoyNoticeOpensTheReview.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q454EnjoyNoticeOpensTheReview.pglite.mjs # RED: the old body (20261120184430)
 *
 * The buyer's "Enjoy your item" notice, paid (buyer's "I got it", and an admin's decision) and free, links to
 * /declutter?tab=buying&order=<this order>&review=1 after the REAL link writers (declutter_notice_link and
 * declutter_notice_order_link, the same two calls declutter_notify_strict makes). The seller's "Handover done" links
 * are unchanged (?tab=selling), the order still closes as handed_over and the payout row is still written.
 * Everything else the function calls is stubbed. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261209213000_q4_54_enjoy_notice_opens_the_review.sql");
const OLD = read("20261120184430_declutter_no_id_no_setup_fee.sql");
const LINK = read("20261030155159_declutter_cart_links_open_buying.sql");
const ORDER_LINK = read("20261102124421_declutter_offer_notices_open_the_offer.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD function body (expect FAILs)");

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
const O_PAID = "c0000000-0000-4000-8000-000000000001";
const O_FREE = "c0000000-0000-4000-8000-000000000002";
const O_ADMIN = "c0000000-0000-4000-8000-000000000003";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
  paid_with text, items_cents integer, delivery_cents integer, close_reason text, handed_over_at timestamptz, closed_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (order_id uuid, item_id uuid, status text);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, confirmed_at timestamptz, confirmed_by text);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, status text, stuck_stage text);
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, seller_id uuid,
  items_cents integer, delivery_cents integer, manager_share_cents integer, debt_cents integer, amount_cents integer, status text);
CREATE TABLE public.declutter_order_manager_shares (order_id uuid, grant_id uuid, manager_id uuid, share_type text, share_pct numeric);
CREATE TABLE public.declutter_manager_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE,
  seller_payout_id uuid, grant_id uuid, seller_id uuid, manager_id uuid, share_cents integer, amount_cents integer, status text);
CREATE TABLE public.profiles (user_id uuid, stripe_account_id text);
CREATE TABLE public.declutter_offers (id uuid, seller_id uuid, buyer_id uuid);
CREATE TABLE public.notes (user_id uuid, title text, body text, link text);
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE FUNCTION public.declutter_order_items_named(uuid) RETURNS text LANGUAGE sql AS $$ SELECT '"Oak chair"' $$;
CREATE FUNCTION public.declutter_manager_share_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_consume_fee_debt(uuid, text, integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_manager_first_name(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Bea' $$;
CREATE FUNCTION public.declutter_delivery_tip_open(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.helpr_task_confirm(uuid, text, text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.helpr_task_close(uuid, text, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_delivery_refund(uuid, text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, paid_with, items_cents, delivery_cents) VALUES
  ('${O_PAID}', '${BUYER}', '${SELLER}', 'paid', 'meetup', 'card', 2000, 0),
  ('${O_FREE}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', 'free', 0, 0),
  ('${O_ADMIN}', '${BUYER}', '${SELLER}', 'paid', 'pickup_home', 'card', 1500, 0);
INSERT INTO public.profiles VALUES ('${SELLER}', 'acct_1');
`);
// The real link writers, then a notify stub that stores what declutter_notify_strict would (its v_link line).
await db.exec(fnBody(LINK, "declutter_notice_link"));
await db.exec(fnBody(ORDER_LINK, "declutter_notice_order_link"));
await db.exec(`
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, other uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notes VALUES (u, title, body, public.declutter_notice_order_link(u, other, public.declutter_notice_link(link))) $$;
`);
if (skip) {
  await db.exec(fnBody(OLD, "declutter_complete_handover"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
}

const done = async (order, by) => (await db.query(`SELECT public.declutter_complete_handover('${order}'::uuid, '${by}') AS v`)).rows[0].v;
const paid = await done(O_PAID, "buyer");
const free = await done(O_FREE, "buyer");
const admin = await done(O_ADMIN, "admin");
const buyerNotes = (await db.query(`SELECT title, body, link FROM public.notes WHERE user_id = '${BUYER}' ORDER BY body`)).rows;
const sellerNotes = (await db.query(`SELECT title, link FROM public.notes WHERE user_id = '${SELLER}'`)).rows;

const enjoy = (order) => buyerNotes.find((n) => n.title === "Enjoy your item" && n.link === `/declutter?tab=buying&order=${order}&review=1`);
check("paid (buyer's I got it): Enjoy your item opens this order with the review sheet", !!enjoy(O_PAID), JSON.stringify(buyerNotes.map((n) => n.link)));
check("paid: the words are unchanged (24 hours to ask, leave the seller a review)",
  enjoy(O_PAID)?.body === 'The handover of "Oak chair" is done. If something is wrong with it, you can ask the seller for a refund within 24 hours. Leave the seller a review.', enjoy(O_PAID)?.body);
check("free claim: Enjoy your item opens this order with the review sheet", !!enjoy(O_FREE));
check("free claim: the words are unchanged (leave the giver a review)", enjoy(O_FREE)?.body === 'The handover of "Oak chair" is done. Leave the giver a review.', enjoy(O_FREE)?.body);
check("admin decision: Enjoy your item opens this order with the review sheet", !!enjoy(O_ADMIN));
check("no buyer notice still lands on the bare Buying tab", buyerNotes.every((n) => n.link !== "/declutter?tab=buying"), JSON.stringify(buyerNotes.map((n) => n.link)));
check("seller's Handover done links are unchanged (?tab=selling)", sellerNotes.length === 3 && sellerNotes.every((n) => n.title === "Handover done" && n.link === "/declutter?tab=selling"), JSON.stringify(sellerNotes));
check("the sale still closes: results handed_over", paid.result === "handed_over" && free.result === "handed_over" && free.free === true && admin.result === "handed_over", JSON.stringify([paid, free, admin]));
const rows = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_orders WHERE status = 'handed_over'`)).rows[0].n;
const payouts = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_payouts`)).rows[0].n;
check("orders handed over and a payout row per paid order (unchanged)", rows === 3 && payouts === 2, `${rows} ${payouts}`);
const again = await done(O_PAID, "buyer");
check("a second call is already_handed_over (unchanged)", again.result === "already_handed_over");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
