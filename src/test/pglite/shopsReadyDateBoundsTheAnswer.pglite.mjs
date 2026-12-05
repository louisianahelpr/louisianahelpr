#!/usr/bin/env node
/**
 * PGlite proof for 20261203155133_shops_ready_date_bounds_the_answer.sql (SHO-191, fix queue 12-03 Q1-02).
 *
 *   node src/test/pglite/shopsReadyDateBoundsTheAnswer.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReadyDateBoundsTheAnswer.pglite.mjs # RED: the newest CREATEs before it
 *
 * 1. A hold for a ready date already over goes back (cancel_hold, ready_date_passed); a same-day hold must be answered
 *    by the end of the ready date; a hold days out keeps 24 hours.
 * 2. Accept is refused once the ready date is over, even when accept_by (an older hold) is still ahead.
 * 3. A no-show is refused for an order accepted after its ready date ended; a same-day order accepted at 9 AM can
 *    still be reported the next day.
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature, is_caller_banned,
 * shop_owner_sell_block_reason, are_users_blocked, shop_day_count, shop_cottage_sales_cents, shop_order_is_service,
 * shop_owe_shop, shop_give_strike and declutter_notify (records the notice) are stubs; shop_lock_open_charged_order
 * returns the row.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261203155133_shops_ready_date_bounds_the_answer.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, daily_order_cap smallint, hidden_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, ban_status text, auto_suspended_until timestamptz,
  onboarding_fee_paid boolean, onboarding_fee_charged_at timestamptz);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, title text, stock_count integer, updated_at timestamptz,
  preorder_ready_by date, preorder_goal_missed_at timestamptz, preorder_goal_by date, preorder_cap integer);
CREATE TABLE public.shop_item_variants (id uuid PRIMARY KEY, stock_count integer, updated_at timestamptz);
CREATE TABLE public.shop_cottage_settings (id boolean PRIMARY KEY DEFAULT true, cap_cents bigint);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text, close_reason text, closed_at timestamptz, ready_date date, stripe_checkout_session_id text,
  stripe_payment_intent_id text, payment_livemode boolean, items_cents integer DEFAULT 1000, premium_cents integer DEFAULT 0,
  delivery_cents integer DEFAULT 0, tax_cents integer DEFAULT 0, total_cents integer, gift_cents integer DEFAULT 0,
  setup_fee_cents integer DEFAULT 0, setup_fee_state text, held_at timestamptz, accept_by timestamptz, accepted_at timestamptz,
  captured_at timestamptz, preorder_item_id uuid, fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz,
  handover_mode text DEFAULT 'in_person', created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid, variant_id uuid, title text, kind text, quantity integer, line_cents integer);
CREATE TABLE public.shop_handovers (order_id uuid, ready_at timestamptz);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owner_sell_block_reason(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_day_count(uuid, date, text[]) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_cottage_sales_cents(uuid) RETURNS bigint LANGUAGE sql AS 'SELECT 0::bigint';
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $f$;
CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owe_shop(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1000';
CREATE FUNCTION public.shop_give_strike(uuid, text, text, uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.shop_lock_open_charged_order(p uuid, b boolean) RETURNS public.shop_orders LANGUAGE sql AS
  $f$ SELECT * FROM public.shop_orders WHERE id = p $f$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (p_user, p_title, p_message) $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Pie Shop');
INSERT INTO public.profiles (user_id) VALUES ('${BUYER}'), ('${SELLER}');
`);
await db.exec(fnFrom("20261112075702_shops_cottage_limit_strict.sql", "shop_mark_order_held"));
await db.exec(fnFrom("20261112075702_shops_cottage_limit_strict.sql", "shops_accept_order"));
await db.exec(fnFrom("20261112084138_shops_service_no_show.sql", "shops_report_no_show"));
await db.exec(fnFrom("20261018164442_shops_orders_checkout.sql", "shop_order_sweep"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const as = (u) => db.exec(`SELECT set_config('test.uid', '${u}', false)`);
const tryQ = async (s) => { try { return { rows: await q(s) }; } catch (e) { return { error: e.message }; } };
const TODAY = "public.shop_local_today()";
let n = 0;
const awaiting = async (readyExpr) => {
  n += 1;
  return (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, stripe_checkout_session_id)
    VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'awaiting_hold', ${readyExpr}, 'cs_${n}') RETURNING id`))[0].id;
};
const hold = async (oid) => (await q(`SELECT public.shop_mark_order_held(o.stripe_checkout_session_id, 'pi_' || o.id, 1000, 0, false) AS r
  FROM public.shop_orders o WHERE o.id = '${oid}'`))[0].r;
const row = async (oid) => (await q(`SELECT status, close_reason, accept_by,
  accept_by <= ((ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS by_day_end,
  accept_by > now() + interval '23 hours' AS full_day FROM public.shop_orders WHERE id = '${oid}'`))[0];
try {
  // 1. Holding.
  const late = await awaiting(`${TODAY} - 1`);
  const r1 = await hold(late);
  check(r1.result === "cancel_hold" && r1.reason === "ready_date_passed", "a hold for a ready date already over goes back", JSON.stringify(r1));
  check((await row(late)).status === "expired", "that order is closed, nothing held");
  const sameDay = await awaiting(TODAY);
  const r2 = await hold(sameDay);
  const s2 = await row(sameDay);
  check(r2.result === "held" && s2.by_day_end === true, "a same-day hold must be answered by the end of the ready date", JSON.stringify(s2));
  const later = await awaiting(`${TODAY} + 5`);
  await hold(later);
  check((await row(later)).full_day === true, "a hold days out keeps its 24 hours");
  const sent = await q(`SELECT message FROM public.notices WHERE user_id = '${SELLER}' AND title = 'New order' ORDER BY message`);
  check(sent.some((m) => /by the end of/.test(m.message)) && sent.some((m) => /within 24 hours/.test(m.message)),
    "the New order notice names the shorter window only when it applies", JSON.stringify(sent));

  // 2. Accepting an older hold whose ready date is over (accept_by still ahead).
  const old = (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, accept_by)
    VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'held', ${TODAY} - 1, now() + interval '10 hours') RETURNING id`))[0].id;
  await as(SELLER);
  const a1 = await tryQ(`SELECT public.shops_accept_order('${old}') AS r`);
  check(/ready_date_passed/.test(a1.error ?? ""), "accept is refused once the ready date is over", a1.error ?? JSON.stringify(a1.rows));
  const a2 = await tryQ(`SELECT public.shops_accept_order('${later}') AS r`);
  check(a2.rows?.[0]?.r?.result === "accepted", "accept on time still works", a2.error);

  // 3. No-show.
  const accepted = async (acceptedAt) => {
    const id = (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, accepted_at)
      VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'accepted', ${TODAY} - 2, ${acceptedAt}) RETURNING id`))[0].id;
    await q(`INSERT INTO public.shop_handovers VALUES ('${id}', now() - interval '2 days')`);
    return id;
  };
  const lateAccept = await accepted(`((${TODAY} - 1)::timestamp + interval '10 hours') AT TIME ZONE 'America/Chicago'`);
  const n1 = await tryQ(`SELECT public.shops_report_no_show('${lateAccept}') AS r`);
  check(/accepted_after_ready_date/.test(n1.error ?? ""), "a no-show is refused for an order accepted after its ready date", n1.error ?? JSON.stringify(n1.rows));
  const morning = await accepted(`((${TODAY} - 2)::timestamp + interval '9 hours') AT TIME ZONE 'America/Chicago'`);
  const n2 = await tryQ(`SELECT public.shops_report_no_show('${morning}') AS r`);
  check(n2.rows?.[0]?.r?.result === "no_show", "a same-day order accepted at 9 AM can still be reported the next day", n2.error);

  // 4. The sweep's words.
  await q(`UPDATE public.shop_orders SET accept_by = now() - interval '1 minute' WHERE id = '${sameDay}'`);
  await q(`SELECT public.shop_order_sweep()`);
  const dropped = await q(`SELECT message FROM public.notices WHERE title IN ('Order not answered', 'Order dropped')`);
  check(dropped.length === 2 && dropped.every((d) => /in time/.test(d.message) && !/24 hours/.test(d.message)),
    "the sweep's notices say 'in time', not '24 hours'", JSON.stringify(dropped));
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
