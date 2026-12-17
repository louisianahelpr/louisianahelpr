#!/usr/bin/env node
/**
 * PGlite proof for the Shops deep audit lane sho-05: 20261217021244_shops_audit_ml_sho05.sql, each piece applied 3x.
 *   SHO-343 shops_my_custom_requests returns the priced kind (goods say "Pickup only", a service never does).
 *   SHO-348 the price notice names the day and time it ends, not "It stands for 7 days".
 *   SHO-340 only one unpaid (awaiting_hold) order per buyer and shop: a second concurrent insert is refused, the
 *           writers' UPDATE ... RETURNING INTO never sees two rows, and old duplicates are superseded (newest kept).
 *   SHO-366 clearing an item's option lists brings back its own price and stock, not the cheapest combination's.
 *   SHO-376 (reverted in the landing train) a preorder marked ready still waits for its ready-by date like every order.
 *
 *   node src/test/pglite/auditMlSho05.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/auditMlSho05.pglite.mjs  # RED: the bodies before it
 *
 * World: the functions VERBATIM from the lane migration (or the bodies before it); tables cut to the columns read; every
 * gate, fee, statement and limit helper is a fixed stub; declutter_notify records.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261217021244_shops_audit_ml_sho05.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s) + tag.length + 3;
  return `${t.slice(s, t.indexOf(tag, open) + tag.length)};`;
}
function blockFrom(file, start, end) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.indexOf(start);
  return t.slice(s, t.indexOf(end, s) + end.length);
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, daily_order_cap smallint, hidden_at timestamptz,
  paused boolean DEFAULT false, custom_orders text DEFAULT 'full_hold', cancel_policy text DEFAULT 'flexible');
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint);
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text);
INSERT INTO public.shop_item_subtypes VALUES ('woodwork', 'made'), ('cleaning', 'service');
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, status text,
  description text DEFAULT 'A bench', wanted_date date, quote_cents integer, quote_note text, subtype text, statements text[],
  statements_at timestamptz, quoted_at timestamptz, expires_at timestamptz, updated_at timestamptz, closed_at timestamptz,
  order_id uuid, payment_plan text DEFAULT 'full_hold', ready_from date, closed_reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_cottage_confirmations (owner_id uuid, limit_year integer);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text DEFAULT 'awaiting_hold', close_reason text, closed_at timestamptz, stripe_checkout_session_id text,
  created_at timestamptz DEFAULT now(), captured_at timestamptz, fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz,
  handover_mode text DEFAULT 'in_person', ready_date date, preorder_item_id uuid);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, ready_at timestamptz, shop_confirmed_at timestamptz,
  confirmed_at timestamptz, problem_at timestamptz);
CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, kind text, option_names text[] NOT NULL DEFAULT '{}', price_cents integer,
  stock_count integer, updated_at timestamptz);
CREATE TABLE public.shop_item_variants (item_id uuid, price_cents integer, stock_count integer, active boolean DEFAULT true);
CREATE TABLE public.notes (who uuid, title text, body text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_item_required_statements(text, text) RETURNS text[] LANGUAGE sql AS $f$ SELECT ARRAY['ok'] $f$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT DATE '2026-12-06' $f$;
CREATE FUNCTION public.shop_cottage_year() RETURNS integer LANGUAGE sql AS 'SELECT 2026';
CREATE FUNCTION public.shop_cottage_would_reach(uuid, bigint) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.declutter_notify(p_to uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid)
  RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_to, p_title, p_body) $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Benches by Bea');
INSERT INTO public.shop_hours SELECT '${SHOP}', d FROM generate_series(1, 6) d;
`);
const BEFORE = "20261206213618_shops_custom_price_ready_from.sql";
const src = skip ? BEFORE : FIX;
const readerSrc = skip ? "20261207112408_shops_close_request_reason.sql" : FIX;
// Two old duplicates and a third newer one, as two tabs could leave them before the index.
await db.exec(`INSERT INTO public.shop_orders (buyer_id, seller_id, stripe_checkout_session_id, created_at) VALUES
  ('${BUYER}', '${SELLER}', 'cs_a', now() - interval '3 minutes'), ('${BUYER}', '${SELLER}', 'cs_b', now() - interval '2 minutes')`);
for (let n = 0; n < 3; n++) {
  await db.exec(fnFrom(src, "shops_quote_custom_request"));
  await db.exec(fnFrom(readerSrc, "shops_my_custom_requests"));
  if (!skip) await db.exec(blockFrom(FIX, "-- SHO-340: clear any duplicate", "WHERE status = 'awaiting_hold';"));
  await db.exec(fnFrom(skip ? "20261112081213_shops_notice_words_s011_s017.sql" : FIX, "shops_mark_handed_over"));
  if (skip) await db.exec(fnFrom("20261106165310_shops_item_variants.sql", "shop_items_variant_rollup"));
  else await db.exec(blockFrom(FIX, "-- SHO-366: the item's own price", "REVOKE ALL ON FUNCTION public.shop_items_variant_rollup() FROM PUBLIC, anon, authenticated;"));
}

await db.exec(`DROP TRIGGER IF EXISTS trg ON public.shop_items; CREATE TRIGGER trg BEFORE UPDATE ON public.shop_items
  FOR EACH ROW EXECUTE FUNCTION public.shop_items_variant_rollup()`);
const as = (uid) => db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
const tryQ = async (sql) => {
  try { return { row: (await db.query(sql)).rows[0] }; } catch (e) { return { err: e.message }; }
};

// SHO-340
const left = (await db.query(`SELECT stripe_checkout_session_id AS s, status FROM public.shop_orders ORDER BY created_at`)).rows;
check(JSON.stringify(left) === JSON.stringify([{ s: "cs_a", status: "superseded" }, { s: "cs_b", status: "awaiting_hold" }]),
  "SHO-340 an older duplicate unpaid page is superseded, the newest kept", left);
const dup = await tryQ(`INSERT INTO public.shop_orders (buyer_id, seller_id, stripe_checkout_session_id) VALUES ('${BUYER}', '${SELLER}', 'cs_c')`);
check(/duplicate key|unique/.test(dup.err ?? ""), "SHO-340 a second unpaid page for the same buyer and shop is refused", dup.err ?? "inserted");
const other = await tryQ(`INSERT INTO public.shop_orders (buyer_id, seller_id, stripe_checkout_session_id) VALUES ('${U(9)}', '${SELLER}', 'cs_d')`);
check(!other.err, "SHO-340 another buyer's unpaid page with the same shop is fine", other.err);
const sup = await tryQ(`DO $d$ DECLARE v text; BEGIN
  UPDATE public.shop_orders SET status = 'superseded' WHERE buyer_id = '${BUYER}' AND seller_id = '${SELLER}' AND status = 'awaiting_hold'
  RETURNING stripe_checkout_session_id INTO v; END $d$`);
check(!sup.err, "SHO-340 the writers' supersede (UPDATE ... RETURNING INTO) runs", sup.err);

// SHO-348 + SHO-343
const id = U(100);
await db.exec(`INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status) VALUES ('${id}', '${SHOP}', '${BUYER}', 'requested')`);
await as(SELLER);
const q = await tryQ(`SELECT public.shops_quote_custom_request(p_request_id => '${id}', p_quote_cents => 4000, p_note => NULL,
  p_subtype => 'woodwork', p_statements => ARRAY['ok'], p_ready_from => '2026-12-18') AS r`);
check(!q.err, "the price is sent", q.err);
const note = (await db.query(`SELECT body FROM public.notes WHERE title = 'Your custom order has a price'`)).rows.at(-1)?.body ?? "";
check(/^Benches by Bea sent a price of \$40\.00 for your custom order, ready from December 18\. Order it by (January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2} at \d{1,2}:\d{2} [AP]M in Shops > Orders\.$/.test(note),
  "SHO-348 the buyer's notice names when the price ends", note);
await as(BUYER);
const mine = (await db.query(`SELECT public.shops_my_custom_requests() AS r`)).rows[0].r;
check(mine[0]?.kind === "made" && mine[0]?.subtype === "woodwork", "SHO-343 the buyer's list carries the priced kind", mine[0]);

// SHO-366: a $20 candle (5 on hand) gets Small $12 (3) / Large $25 (4), then the lists are cleared.
for (const [id, kind] of [[U(400), "made"], [U(401), "service"]]) {
  await db.exec(`INSERT INTO public.shop_items (id, kind, price_cents, stock_count) VALUES ('${id}', '${kind}', 2000, ${kind === "made" ? 5 : "NULL"})`);
  await db.exec(`UPDATE public.shop_items SET option_names = ARRAY['Size'] WHERE id = '${id}'`);
  await db.exec(`INSERT INTO public.shop_item_variants (item_id, price_cents, stock_count) VALUES ('${id}', 1200, 3), ('${id}', 2500, 4)`);
  await db.exec(`UPDATE public.shop_items SET updated_at = now() WHERE id = '${id}'`);
}
const rolled = (await db.query(`SELECT price_cents AS p, stock_count AS n FROM public.shop_items WHERE id = '${U(400)}'`)).rows[0];
check(rolled.p === 1200 && rolled.n === 7, "SHO-366 with options the item shows the cheapest price and summed stock", rolled);
for (const id of [U(400), U(401)]) {
  await db.exec(`UPDATE public.shop_items SET option_names = '{}' WHERE id = '${id}'`);
  await db.exec(`DELETE FROM public.shop_item_variants WHERE item_id = '${id}'`);
  await db.exec(`UPDATE public.shop_items SET updated_at = now() WHERE id = '${id}'`);
}
const back = (await db.query(`SELECT price_cents AS p, stock_count AS n FROM public.shop_items WHERE id = '${U(400)}'`)).rows[0];
check(back.p === 2000 && back.n === 5, "SHO-366 clearing the lists brings back the item's own $20 and its 5", back);
const svc = (await db.query(`SELECT price_cents AS p, stock_count AS n FROM public.shop_items WHERE id = '${U(401)}'`)).rows[0];
check(svc.p === 2000 && svc.n === null, "SHO-366 a service comes back to its price with no stock count", svc);

// SHO-376 (today is 2026-12-06 in this world)
await db.exec(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, captured_at, ready_date, preorder_item_id) VALUES
  ('${U(201)}', '${U(8)}', '${SELLER}', 'accepted', now(), '2026-12-15', '${U(300)}'),
  ('${U(202)}', '${U(8)}', '${SELLER}', 'accepted', now(), '2026-12-15', '${U(300)}'),
  ('${U(203)}', '${U(7)}', '${SELLER}', 'accepted', now(), '2026-12-15', NULL)`);
await db.exec(`INSERT INTO public.shop_handovers (order_id, ready_at) VALUES ('${U(201)}', now()), ('${U(203)}', now())`);
await as(SELLER);
const early = await tryQ(`SELECT public.shops_mark_handed_over('${U(201)}') AS r`);
// SHO-376 was reverted in the landing train: a preorder marked ready still waits for ready-by too.
check(/not_ready_date_yet/.test(early.err ?? ""), "SHO-376 (reverted) a preorder marked ready still waits for ready-by", early.err ?? early.row);
const notReady = await tryQ(`SELECT public.shops_mark_handed_over('${U(202)}') AS r`);
check(/not_ready_date_yet/.test(notReady.err ?? ""), "SHO-376 a preorder not marked ready still waits for ready-by", notReady.err ?? notReady.row);
const plain = await tryQ(`SELECT public.shops_mark_handed_over('${U(203)}') AS r`);
check(/not_ready_date_yet/.test(plain.err ?? ""), "SHO-376 an ordinary order still waits for its ready date", plain.err ?? plain.row);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
