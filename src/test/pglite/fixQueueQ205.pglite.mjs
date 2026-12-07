#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-05:
 *   20261206201702_shops_badge_reads_shop_price.sql
 *     SHO-228  my_badge_reads' shop_orders objects carry 'fulfillment' and 'delivery_cents', so Home's to-do can show
 *              what the shop gets (items + its own delivery fee) from the badge-seeded rows.
 *   20261206201740_shops_helpr_task_open_until_eve.sql
 *     SHO-256  shop_delivery_open_task keeps a Helpr task open until the eve of the ready date (8 PM Louisiana time),
 *              not 48 hours after the shop accepts; an order ready within two days keeps its 48 hours.
 *   20261206202338_shops_admin_refund_preview.sql
 *     SHO-298  shops_admin_refund_preview answers each Refund-dialog reason's refund_cents, for admins only.
 *   20261206202741_shops_my_strikes_notes_and_strike_links.sql
 *     SHO-418  the strike notice names its reason and links the side's own strikes page; an admin strike keeps its
 *              note (member_note), which shops_my_strikes returns; the removal notice links the side's page too.
 *   20261206203140_shops_admin_queue_problem_context.sql
 *     SHO-445  shops_admin_queue's problems carry buyer_name, lines and is_digital (admin only, as before).
 *
 *   node src/test/pglite/fixQueueQ205.pglite.mjs                     # ALL PASS (each migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ205.pglite.mjs  # RED: the previous definitions
 *
 * World: the PREVIOUS definitions created first, VERBATIM from their newest migrations (my_badge_reads 20261106053703,
 * shop_delivery_open_task 20261106194913; both md5-equal to prod's prosrc, read 2026-12-06). Stubbed, and said so:
 * helpr_task_create only records the open_until / latest_pickup it was given; has_role reads a user_roles table;
 * shop_refund_amounts answers a fixed refund per reason (its real body is proven in its own migrations' proofs);
 * declutter_notify records (user, title, message, link); require_feature passes; shop_active_strike_count counts
 * active rows. shop_strikes is the table of 20261018164444 (+ removed_* of 20261019071055), unique index included. Only the 'shop_orders' badge key is
 * asked, so the other keys' functions are never called.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const BADGE = find("_shops_badge_reads_shop_price.sql");
const OPEN_UNTIL = find("_shops_helpr_task_open_until_eve.sql");
const PREVIEW = find("_shops_admin_refund_preview.sql");
const STRIKES = find("_shops_my_strikes_notes_and_strike_links.sql");
const QUEUE = find("_shops_admin_queue_problem_context.sql");
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const prevBadge = fnFrom("20261106053703_my_badge_reads_delivery_online.sql", "CREATE OR REPLACE FUNCTION public.my_badge_reads(");
const prevOpen = fnFrom("20261106194913_shops_helpr_delivery.sql", "CREATE OR REPLACE FUNCTION public.shop_delivery_open_task(");
const prevGive = fnFrom("20261203210504_shops_admin_review_words.sql", "CREATE OR REPLACE FUNCTION public.shop_give_strike(");
const prevAdminGive = fnFrom("20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.shops_admin_give_strike(");
const prevAdminRemove = fnFrom("20261103050349_declutter_orders_talk_admin_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.shops_admin_remove_strike(");
const prevQueue = fnFrom("20261205191413_shops_admin_queue_strike_names_payout_waits.sql", "CREATE OR REPLACE FUNCTION public.shops_admin_queue(");
const prevMine = fnFrom("20261111011855_shops_my_strikes.sql", "CREATE OR REPLACE FUNCTION public.shops_my_strikes(");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const SHOP_OWNER = "11111111-0000-0000-0000-000000000001";
const BUYER = "11111111-0000-0000-0000-000000000002";
const SHOP = "22222222-0000-0000-0000-000000000001";
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text,
    close_reason text, ready_date date, cancel_policy text, ready_tap_cancel boolean, note text, decline_reason text,
    items_cents integer, premium_cents integer, tax_cents integer, total_cents integer,
    created_at timestamptz NOT NULL DEFAULT now(), held_at timestamptz, accept_by timestamptz, accepted_at timestamptz,
    captured_at timestamptz, closed_at timestamptz, handover_mode text, handed_over_at timestamptz,
    fulfillment text NOT NULL DEFAULT 'pickup', delivery_cents integer, card_fee_cents integer, is_digital boolean NOT NULL DEFAULT false, delivery_miles numeric, helpr_unfilled_at timestamptz,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, title text,
    kind text, unit_cents integer, quantity integer, line_cents integer, at_buyer boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, line1 text, line2 text, city text, postal_code text,
    lat double precision, lng double precision);
  CREATE TABLE public.shop_order_delivery_addresses (order_id uuid PRIMARY KEY, line1 text, line2 text, city text,
    postal_code text, lat double precision, lng double precision);
  CREATE TABLE public.task_calls (order_id uuid, open_until timestamptz, latest_pickup timestamptz);
  -- STUB: records what the task would open with.
  CREATE FUNCTION public.helpr_task_create(p_kind text, p_source uuid, p_size text, p_title text, p_pickup_city text,
    p_pickup_address text, p_pickup_lat double precision, p_pickup_lng double precision, p_drop_city text, p_drop_address text,
    p_drop_lat double precision, p_drop_lng double precision, p_miles integer, p_pay_cents integer, p_customer uuid,
    p_pickup_contact uuid, p_open_until timestamptz, p_latest_pickup timestamptz, p_is_seed boolean)
  RETURNS uuid LANGUAGE plpgsql AS $f$
  BEGIN
    INSERT INTO public.task_calls VALUES (p_source, p_open_until, p_latest_pickup);
    RETURN gen_random_uuid();
  END $f$;
  CREATE TABLE public.user_roles (user_id uuid, role text);
  CREATE FUNCTION public.has_role(p_user uuid, p_role text) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role = p_role) $f$;
  -- STUB: a fixed refund per reason for any order.
  CREATE FUNCTION public.shop_refund_amounts(p_order_id uuid, p_reason text)
  RETURNS TABLE (fee_policy text, refund_cents integer) LANGUAGE sql STABLE AS $f$
    SELECT 'x'::text, CASE p_reason WHEN 'problem_no_fault' THEN 2012 ELSE 2139 END
     WHERE EXISTS (SELECT 1 FROM public.shop_orders WHERE id = p_order_id) $f$;
  CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, offender_side text NOT NULL,
    reason text NOT NULL, order_id uuid, given_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
    removed_at timestamptz, removed_by uuid, removed_note text, is_seed boolean NOT NULL DEFAULT false);
  CREATE UNIQUE INDEX shop_strikes_one_per_order ON public.shop_strikes (order_id, user_id, reason) WHERE order_id IS NOT NULL;
  CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_from uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $f$;
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.shop_active_strike_count(p_user uuid) RETURNS integer LANGUAGE sql STABLE AS
    $f$ SELECT count(*)::integer FROM public.shop_strikes WHERE user_id = p_user AND removed_at IS NULL AND expires_at > now() $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, ready_photo_path text,
    ready_at timestamptz, problem_photo_path text);
  CREATE TABLE public.helpr_tasks (source_kind text, source_id uuid, pickup_photo_path text, dropoff_photo_path text);
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text,
    refund_cents integer, status text, attempts integer, last_error text, created_at timestamptz DEFAULT now(), next_attempt_at timestamptz);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, amount_cents integer, status text,
    attempts integer, last_error text, review_reason text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.payout_holds (helper_id uuid, reason text);
  CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid, category text, first_waiting_at timestamptz);
  CREATE FUNCTION public.facilitated_la_sales_cents(p_year integer) RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT 0::bigint $f$;
  INSERT INTO public.profiles VALUES ('${BUYER}', 'Tom Hebert');
  INSERT INTO public.user_roles VALUES ('44444444-0000-0000-0000-000000000001', 'admin');
  INSERT INTO public.shops VALUES ('${SHOP}', '${SHOP_OWNER}', 'Cajun Sweets');
  INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '1 Main St', NULL, 'Lafayette', '70501', 30.2, -92.0);
`);
await db.exec(prevBadge);
await db.exec(prevOpen);
for (const f of [prevGive, prevAdminGive, prevAdminRemove, prevMine, prevQueue]) await db.exec(f);
// The previous grants, as their migrations left them.
await db.exec(`
  REVOKE ALL ON FUNCTION public.my_badge_reads(text[]) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.my_badge_reads(text[]) TO authenticated;
  REVOKE ALL ON FUNCTION public.shop_delivery_open_task(uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.shop_delivery_open_task(uuid) TO service_role;
  REVOKE ALL ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) TO service_role;
  REVOKE ALL ON FUNCTION public.shops_admin_queue() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.shops_admin_queue() TO authenticated, service_role;
  REVOKE ALL ON FUNCTION public.shops_my_strikes() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.shops_my_strikes() TO authenticated, service_role;
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
for (let i = 0; i < runs; i++) {
  await db.exec(readFileSync(MIG_DIR + BADGE, "utf8"));
  await db.exec(readFileSync(MIG_DIR + OPEN_UNTIL, "utf8"));
  await db.exec(readFileSync(MIG_DIR + PREVIEW, "utf8"));
  await db.exec(readFileSync(MIG_DIR + STRIKES, "utf8"));
  await db.exec(readFileSync(MIG_DIR + QUEUE, "utf8"));
}
console.log(runs ? `new migrations applied ${runs}x` : "NEW_MIGRATION=skip: previous definitions");

// ---- SHO-228: the badge's shop_orders rows carry fulfillment and delivery_cents.
await db.exec(`
  INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, ready_date, items_cents, premium_cents, tax_cents,
    total_cents, accept_by, fulfillment, delivery_cents)
  VALUES ('${O(1)}', '${BUYER}', '${SHOP_OWNER}', '${SHOP}', 'held', current_date + 3, 2000, 113, 158, 2771,
    now() + interval '20 hours', 'shop_delivers', 500);
  INSERT INTO public.shop_order_lines (order_id, title, kind, unit_cents, quantity, line_cents)
  VALUES ('${O(1)}', 'King cake', 'made', 2000, 1, 2000);
`);
await db.exec(`SET request.jwt.claim.sub = '${SHOP_OWNER}'`);
const badge = (await db.query(`SELECT public.my_badge_reads(ARRAY['shop_orders']) AS r`)).rows[0].r;
await db.exec(`RESET request.jwt.claim.sub`);
const row = (badge.shop_orders ?? [])[0] ?? {};
check(row.id === O(1), "SHO-228: the shop's held order is in the badge read");
check(row.fulfillment === "shop_delivers", "SHO-228: the badge row says how the order is handed over (fulfillment)");
check(row.delivery_cents === 500, "SHO-228: the badge row carries the shop's delivery fee (delivery_cents)");
// What Home shows (shopGetsCents): items + the shop's own delivery fee, never the buyer's total.
const shopGets = row.items_cents + (row.fulfillment === "shop_delivers" ? row.delivery_cents ?? 0 : 0);
check(shopGets === 2500 && row.total_cents === 2771, "SHO-228: the shop's figure from the badge row is $25.00, not the buyer's $27.71");

// ---- SHO-256: open_until runs to the eve of the ready date.
async function openFor(n, readyInDays) {
  await db.exec(`
    INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, ready_date, items_cents, total_cents,
      captured_at, fulfillment, delivery_cents, delivery_miles)
    VALUES ('${O(n)}', '${BUYER}', '${SHOP_OWNER}', '${SHOP}', 'accepted',
      ((now() AT TIME ZONE 'America/Chicago')::date + ${readyInDays}), 3000, 3800, now(), 'helpr_delivers', 800, 6);
    INSERT INTO public.shop_order_delivery_addresses VALUES ('${O(n)}', '9 Oak St', NULL, 'Lafayette', '70503', 30.21, -92.01);
  `);
  await db.query(`SELECT public.shop_delivery_open_task($1::uuid)`, [O(n)]);
  return (await db.query(`
    SELECT open_until, latest_pickup,
           ((((now() AT TIME ZONE 'America/Chicago')::date + ${readyInDays} - 1)::timestamp + interval '20 hours') AT TIME ZONE 'America/Chicago') AS eve,
           extract(epoch FROM open_until - now()) / 3600 AS hours_open
      FROM public.task_calls WHERE order_id = $1::uuid`, [O(n)])).rows[0];
}
const far = await openFor(2, 8);
check(Number(far.hours_open) > 6 * 24, `SHO-256: an order ready in 8 days stays open past 6 days (open ${Math.round(Number(far.hours_open))} h)`);
check(new Date(far.open_until).getTime() === new Date(far.eve).getTime(), "SHO-256: it stays open until 8 PM the day before the ready date");
check(new Date(far.open_until) <= new Date(far.latest_pickup), "SHO-256: never past the latest pickup");
const near = await openFor(3, 1);
check(Math.abs(Number(near.hours_open) - 48) < 0.1, `SHO-256: an order ready tomorrow keeps its 48 hours (open ${Number(near.hours_open).toFixed(2)} h)`);
const ready = await openFor(4, 0);
check(new Date(ready.open_until) <= new Date(ready.latest_pickup) && Number(ready.hours_open) > 0,
  "SHO-256: an order ready today still opens, capped at the latest pickup");

// ---- SHO-298: the Refund dialog's amounts, for admins only.
const ADMIN = "44444444-0000-0000-0000-000000000001";
async function previewAs(uid, orderId) {
  if (uid) await db.exec(`SET request.jwt.claim.sub = '${uid}'`);
  try {
    return { ok: (await db.query(`SELECT public.shops_admin_refund_preview($1::uuid) AS r`, [orderId])).rows[0].r };
  } catch (e) {
    return { err: e.message, code: e.code };
  } finally {
    await db.exec(`RESET request.jwt.claim.sub`);
  }
}
const asAdmin = await previewAs(ADMIN, O(1));
check(JSON.stringify(asAdmin.ok) === JSON.stringify({ problem_no_fault: 2012, problem_shop_fault: 2139, problem_our_mistake: 2139 }),
  `SHO-298: an admin gets each reason's refund (${JSON.stringify(asAdmin.ok ?? asAdmin.err)})`);
const asMember = await previewAs(SHOP_OWNER, O(1));
check(asMember.code === "42501" && /admin_only/.test(asMember.err ?? ""), "SHO-298: an ordinary member is refused (admin_only, 42501)");
const signedOut = await previewAs(null, O(1));
check(signedOut.code === "42501", "SHO-298: signed out is refused");
const unknown = await previewAs(ADMIN, O(99));
check(unknown.code === "PT404" && /order_not_found/.test(unknown.err ?? ""), "SHO-298: an unknown order is order_not_found (PT404)");
const previewAcl = (await db.query(`SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'shops_admin_refund_preview'`)).rows[0]?.acl ?? "";
check(/authenticated=X/.test(previewAcl) && !/anon=X/.test(previewAcl) && !/(^|[{,])=X/.test(previewAcl), "grants: shops_admin_refund_preview is not PUBLIC or anon");

// ---- SHO-418: strike notices say why and open the side's own strikes page; an admin strike keeps its note.
await db.exec(`SELECT public.shop_give_strike('${BUYER}', 'buyer', 'buyer_no_show', '${O(1)}')`);
await db.exec(`SELECT public.shop_give_strike('${SHOP_OWNER}', 'shop', 'shop_cancelled', '${O(2)}')`);
const nBuyer = (await db.query(`SELECT * FROM public.notices WHERE user_id = $1 AND title = 'Shops strike'`, [BUYER])).rows[0] ?? {};
const nShop = (await db.query(`SELECT * FROM public.notices WHERE user_id = $1 AND title = 'Shops strike'`, [SHOP_OWNER])).rows[0] ?? {};
check(/^You got a Shops strike \(1 of 3\): you didn't pick up an order\. /.test(nBuyer.message ?? ""), `SHO-418: the buyer's notice says why (${nBuyer.message})`);
check(nBuyer.link === "/shops/orders", "SHO-418: a buyer's strike opens My orders (which shows strikes now)");
check(/: your shop cancelled an accepted order\./.test(nShop.message ?? ""), "SHO-418: the shop's notice says why");
check(nShop.link === "/shops/dashboard", `SHO-418: a shop's strike opens the shop dashboard (${nShop.link})`);
await db.exec(`SET request.jwt.claim.sub = '${ADMIN}'`);
let adminGive = null;
try {
  adminGive = (await db.query(`SELECT public.shops_admin_give_strike($1::uuid, 'buyer', 'Kept the order and asked for a refund twice') AS r`, [O(3)])).rows[0].r;
} catch (e) { adminGive = { err: e.message }; }
await db.exec(`RESET request.jwt.claim.sub`);
await db.exec(`SET request.jwt.claim.sub = '${BUYER}'`);
let mine = [];
try { mine = (await db.query(`SELECT * FROM public.shops_my_strikes()`)).rows; } catch (e) { mine = [{ err: e.message }]; }
await db.exec(`RESET request.jwt.claim.sub`);
const adminRow = mine.find((r) => r.reason === "admin_strike") ?? {};
check(adminGive?.result === "given", `SHO-418: an admin can still give a strike (${JSON.stringify(adminGive)})`);
check(adminRow.member_note === "Kept the order and asked for a refund twice", `SHO-418: the member reads the admin's note on the strike (${JSON.stringify(adminRow)})`);
check(mine.length === 2 && mine.filter((r) => r.member_note == null).length === 1, "SHO-418: other strikes carry no note, and only the member's own strikes come back");
const shopStrike = (await db.query(`SELECT id FROM public.shop_strikes WHERE user_id = $1`, [SHOP_OWNER])).rows[0].id;
await db.exec(`SET request.jwt.claim.sub = '${ADMIN}'`);
await db.query(`SELECT public.shops_admin_remove_strike($1::uuid, 'Shop showed the buyer cancelled first')`, [shopStrike]);
await db.exec(`RESET request.jwt.claim.sub`);
const nRemoved = (await db.query(`SELECT * FROM public.notices WHERE user_id = $1 AND title = 'Shops strike removed'`, [SHOP_OWNER])).rows[0] ?? {};
check(nRemoved.link === "/shops/dashboard", `SHO-418: a removed shop strike's notice opens the shop dashboard (${nRemoved.link})`);
let tooLong = "";
try { await db.exec(`UPDATE public.shop_strikes SET member_note = repeat('x', 501)`); } catch (e) { tooLong = e.message; }
check(/shop_strikes_member_note_len/.test(tooLong), "SHO-418: member_note is capped at 500 characters");
const strikeAcl = (await db.query(`SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname IN ('shop_give_strike', 'shops_my_strikes')`)).rows;
const giveAcl = strikeAcl.find((r) => r.proname === "shop_give_strike")?.acl ?? "";
const mineAcl = strikeAcl.find((r) => r.proname === "shops_my_strikes")?.acl ?? "";
check(/service_role=X/.test(giveAcl) && !/authenticated=X/.test(giveAcl) && !/anon=X/.test(giveAcl), "grants: shop_give_strike is service_role only");
check(/authenticated=X/.test(mineAcl) && !/anon=X/.test(mineAcl) && !/(^|[{,])=X/.test(mineAcl), "grants: shops_my_strikes is authenticated, not anon");

// ---- SHO-445: the problem card's context.
await db.exec(`
  UPDATE public.shop_orders SET status = 'accepted' WHERE id = '${O(1)}';
  INSERT INTO public.shop_order_lines (order_id, title, kind, unit_cents, quantity, line_cents) VALUES ('${O(1)}', 'Pralines', 'made', 500, 2, 1000);
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ('${O(1)}', now(), 'Nobody was there');
`);
async function queueAs(uid) {
  await db.exec(`SET request.jwt.claim.sub = '${uid}'`);
  try { return { ok: (await db.query(`SELECT public.shops_admin_queue() AS q`)).rows[0].q }; }
  catch (e) { return { err: e.message, code: e.code }; }
  finally { await db.exec(`RESET request.jwt.claim.sub`); }
}
const q = await queueAs(ADMIN);
const prob = (q.ok?.problems ?? [])[0] ?? {};
check(prob.buyer_name === "Tom Hebert", `SHO-445: the problem names the buyer (${prob.buyer_name})`);
check(prob.is_digital === false && prob.fulfillment === "shop_delivers", "SHO-445: the problem says if it is a download, and how it was handed over");
check(JSON.stringify((prob.lines ?? []).map((l) => [l.title, l.quantity])) === JSON.stringify([["King cake", 1], ["Pralines", 2]]),
  `SHO-445: the problem lists the order's lines (${JSON.stringify(prob.lines)})`);
check(Array.isArray(q.ok?.refunds) && Array.isArray(q.ok?.payouts) && Array.isArray(q.ok?.strikes), "SHO-445: the other sections still come back");
const qMember = await queueAs(BUYER);
check(qMember.code === "42501", "SHO-445: an ordinary member is still refused");

// Grants unchanged.
const acl = (await db.query(`SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname IN ('my_badge_reads', 'shop_delivery_open_task')`)).rows;
const badgeAcl = acl.find((r) => r.proname === "my_badge_reads")?.acl ?? "";
const openAcl = acl.find((r) => r.proname === "shop_delivery_open_task")?.acl ?? "";
check(/authenticated=X/.test(badgeAcl) && !/anon=X/.test(badgeAcl) && !/(^|[{,])=X/.test(badgeAcl), "grants: my_badge_reads is authenticated only");
check(/service_role=X/.test(openAcl) && !/authenticated=X/.test(openAcl) && !/anon=X/.test(openAcl), "grants: shop_delivery_open_task is service_role only");

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
