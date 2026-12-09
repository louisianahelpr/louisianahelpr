#!/usr/bin/env node
/**
 * PGlite proof for 20261208010000_declutter_reminders_meetup_open_the_order.sql (fix queue 12-03 Q4-18: DEC-162,
 * DEC-163, DEC-164), on top of the newest bodies it restates (20261203201745's sweep, 20261102031000's book-by sweep,
 * 20261031181404's declutter_pickup_remind), taken from those files.
 *
 *   node src/test/pglite/declutterRemindersMeetupOpenOrder.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterRemindersMeetupOpenOrder.pglite.mjs  # RED: the old bodies
 *
 *   DEC-162: a booked meetup 55 minutes out reminds both sides once, "Meetup in 1 hour", naming the spot; a porch and a
 *            door pickup read as before.
 *   DEC-163: the 1-hour reminder's and the book-by reminder's bell rows AND emails open the order (&order=<id>).
 *   DEC-164: the book-by reminder says the fee is kept and it counts as a strike; a free claim says only the strike; a
 *            meetup's title says "Book a time to meet".
 * declutter_notice_link, declutter_notice_order_link and declutter_notice_about are the repo's newest bodies, read from
 * their files. declutter_notify_strict keeps the newest link line (notice_order_link(notice_link(...))); the item naming
 * and price words are identity stubs. net.http_post records the email body.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const read = (p) => readFileSync(url(p), "utf8");
/** One function's CREATE ... $fn$; block (and the REVOKE/GRANT lines are left out), from a migration file. */
function fn(file, name) {
  const src = read(file);
  const start = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`${name} not in ${file}`);
  const m = /\n\$(fn|function)\$;/.exec(src.slice(start));
  return src.slice(start, start + m.index + m[0].length);
}
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261208010000_declutter_reminders_meetup_open_the_order.sql"), "utf8");
const OLD = [
  fn("20261203201745_declutter_quiet_porch_alert_names_the_order.sql", "declutter_door_place_line"),
  fn("20261203201745_declutter_quiet_porch_alert_names_the_order.sql", "declutter_pickup_reminder_sweep"),
  fn("20261102031000_declutter_seller_delivery_book_by.sql", "declutter_book_by_reminder_sweep"),
  fn("20261031181404_declutter_notices_name_the_item_sweep_remind_task.sql", "declutter_pickup_remind"),
].join("\n");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD bodies (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER] = [1, 2].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA net; CREATE SCHEMA vault;
CREATE TABLE net.calls (id serial PRIMARY KEY, url text, body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb DEFAULT '{}', body jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
  RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls (url, body) VALUES (url, body) RETURNING id::bigint $$;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url', 'https://x.test'), ('service_role_key', 'k');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false, full_name text);
CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), severity text NOT NULL DEFAULT 'error', message text NOT NULL, tags jsonb NOT NULL DEFAULT '{}', context jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid NOT NULL, type text, title text, message text, link text, declutter_ref uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, handover text NOT NULL,
  is_seed boolean NOT NULL DEFAULT false, paid_with text NOT NULL DEFAULT 'card', premium_cents integer NOT NULL DEFAULT 150,
  book_by timestamptz, book_by_reminded_24_at timestamptz, book_by_reminded_2_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, slot_start timestamptz, slot_end timestamptz,
  pickup_day date, porch_mode text, reminded_slot_start timestamptz);
CREATE TABLE public.declutter_seller_deliveries (order_id uuid PRIMARY KEY, status text);
CREATE TABLE public.declutter_order_meetups (order_id uuid PRIMARY KEY, spot_name text NOT NULL);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, picked_up_at timestamptz,
  confirmed_at timestamptz, no_show_reported_at timestamptz, porch_quiet_alerted_at timestamptz);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, label text, address text);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_pickup_anchor(p_slot_start timestamptz, p_pickup_day date) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT p_slot_start $$;
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'your item' $$;
CREATE FUNCTION public.declutter_notice_ref(p_ref uuid) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (p_user, p_type, p_title, p_message, p_link) $$;
CREATE FUNCTION public.declutter_price_words(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT p $$;
CREATE FUNCTION public.declutter_notice_names_item(p_user uuid, p_other uuid, p_link text, p_message text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT p_message $$;
`);
await db.exec(fn("20261030155159_declutter_cart_links_open_buying.sql", "declutter_notice_link"));
await db.exec(fn("20261102124421_declutter_offer_notices_open_the_offer.sql", "declutter_notice_order_link"));
await db.exec(fn("20261028191646_declutter_notices_name_the_item.sql", "declutter_notice_about"));
// declutter_notify_strict's link line, verbatim from its newest body (20261205191740).
await db.exec(`
CREATE OR REPLACE FUNCTION public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE
  v_link text := public.declutter_notice_order_link(p_user, p_other, public.declutter_notice_link(p_link));
BEGIN
  INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (p_user, p_type, p_title, p_message, v_link);
END;
$fn$;
INSERT INTO public.profiles VALUES ('${BUYER}', false), ('${SELLER}', false);
`);
await db.exec(OLD);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
let n = 100;
async function order({ handover, title, inMin = null, bookByHours = null, free = false, premium = 150, spot = null }) {
  const oid = id(++n);
  const iid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, paid_with, premium_cents, book_by)
           VALUES ($1, $2, $3, 'paid', $4, $5, $6, CASE WHEN $7::numeric IS NULL THEN NULL ELSE TIMESTAMPTZ '2026-12-09 18:00:00+00' + make_interval(secs => $7::numeric * 3600) END)`,
    [oid, BUYER, SELLER, handover, free ? "free" : "card", premium, bookByHours]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, $2)`, [iid, title]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id) VALUES ($1, $2)`, [iid, oid]);
  if (inMin != null) {
    await q(`INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
             VALUES ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 30))`, [oid, BUYER, SELLER, inMin]);
    await q(`INSERT INTO public.declutter_handovers (order_id) VALUES ($1)`, [oid]);
  }
  if (spot) await q(`INSERT INTO public.declutter_order_meetups VALUES ($1, $2)`, [oid, spot]);
  return oid;
}
const rows = async (uid, re) => ((await q(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY id`, [uid])) ?? []).filter((m) => re.test(m.message));
const emails = async (uid, re) => ((await q(`SELECT body FROM net.calls ORDER BY id`)) ?? []).map((c) => c.body).filter((b) => b.user_id === uid && re.test(b.message));

// DEC-162 + DEC-163: the 1-hour reminders.
const meet = await order({ handover: "meetup", title: "Rocking chair", inMin: 55, spot: "Lafayette Police HQ lobby" });
const porch = await order({ handover: "porch", title: "Floor lamp", inMin: 55 });
const door = await order({ handover: "pickup_home", title: "Oak dresser", inMin: 55 });
const r1 = await q(`SELECT public.declutter_pickup_reminder_sweep() AS n`);
ok(Array.isArray(r1), `the sweep runs (${Array.isArray(r1) ? r1[0].n : r1.error})`);
const bm = await rows(BUYER, /Rocking chair/);
const sm = await rows(SELLER, /Rocking chair/);
ok(bm.length === 1 && bm[0].title === "Meetup in 1 hour" && /Lafayette Police HQ lobby/.test(bm[0].message) && /I'm here/.test(bm[0].message),
  `DEC-162 the buyer of a booked meetup gets "Meetup in 1 hour" naming the spot (${JSON.stringify(bm)})`);
ok(sm.length === 1 && sm[0].title === "Meetup in 1 hour" && /Lafayette Police HQ lobby/.test(sm[0].message),
  `DEC-162 the seller of a booked meetup gets it too (${JSON.stringify(sm)})`);
await q(`SELECT public.declutter_pickup_reminder_sweep()`);
ok((await rows(BUYER, /Rocking chair/)).length === 1, "DEC-162 a second run does not remind the meetup again");
ok(bm[0]?.link === `/declutter?tab=buying&order=${meet}` && sm[0]?.link === `/declutter?tab=selling&order=${meet}`,
  `DEC-163 the meetup reminder's bell rows open the order (${bm[0]?.link} / ${sm[0]?.link})`);
const bp = await rows(BUYER, /Floor lamp/);
ok(bp.length === 1 && bp[0].title === "Porch pickup in 1 hour", `the porch reminder reads as before (${bp[0]?.title})`);
ok(bp[0]?.link === `/declutter?tab=buying&order=${porch}`, `DEC-163 the porch reminder opens the order (${bp[0]?.link})`);
const sd = await rows(SELLER, /Oak dresser/);
ok(sd.length === 1 && sd[0].title === "Pickup in 1 hour" && sd[0].link === `/declutter?tab=selling&order=${door}`,
  `DEC-163 the door reminder reads as before and opens the order (${JSON.stringify(sd)})`);
const de = await emails(BUYER, /Oak dresser/);
ok(de.length === 1 && de[0].link === `/declutter?tab=buying&order=${door}`, `DEC-163 the reminder EMAIL opens the order too (${de[0]?.link})`);

// DEC-163 + DEC-164: the book-by reminders (p_now = Wed 12:00 PM Central, outside quiet hours).
const NOW = "2026-12-09 18:00:00+00";
const paid = await order({ handover: "pickup_home", title: "Bar stools", bookByHours: 10 });
const free = await order({ handover: "porch", title: "Free crib", bookByHours: 10, free: true });
const meetBy = await order({ handover: "meetup", title: "Bike rack", bookByHours: 1 });
const r2 = await q(`SELECT public.declutter_book_by_reminder_sweep($1::timestamptz) AS n`, [NOW]);
ok(Array.isArray(r2) && r2[0].n === 3, `the book-by sweep sends 3 (${Array.isArray(r2) ? r2[0].n : r2.error})`);
const bs = (await rows(BUYER, /Bar stools/))[0];
ok(/you get the item price back,/.test(bs?.message ?? "") && /strike/.test(bs?.message ?? ""),
  `DEC-164 the book-by reminder says the item price comes back and it counts as a strike (${bs?.message})`);
ok(bs?.link === `/declutter?tab=buying&order=${paid}`, `DEC-163 the book-by reminder opens the order (${bs?.link})`);
const be = await emails(BUYER, /Bar stools/);
ok(be[0]?.link === `/declutter?tab=buying&order=${paid}`, `DEC-163 the book-by EMAIL opens the order (${be[0]?.link})`);
// Owner 2026-10-25: members see only the amount, never a fee name (the bell and the email).
ok(!/\bfee\b/i.test(bs?.message ?? "") && be.length === 1 && !/\bfee\b/i.test(be[0]?.message ?? ""),
  `DEC-164 the book-by reminder names no fee, bell or email (${be[0]?.message})`);
const fc = (await rows(BUYER, /Free crib/))[0];
ok(/strike/.test(fc?.message ?? "") && !/fee|price back|refund/.test(fc?.message ?? ""),
  `DEC-164 a free claim's reminder says only the strike, no money words (${fc?.message})`);
const mb = (await rows(BUYER, /Bike rack/))[0];
ok(mb?.title === "Book a time to meet: 2 hours left" && /^Book a time to meet for Bike rack/.test(mb?.message ?? ""),
  `DEC-164 a meetup's book-by title says meet, not pickup (${mb?.title})`);
ok(mb?.link === `/declutter?tab=buying&order=${meetBy}`, `DEC-163 the meetup book-by reminder opens its own order (${mb?.link})`);
const errs = await q(`SELECT count(*)::int AS n FROM public.error_logs`);
ok(errs[0]?.n === 0, `no reminder failed (${errs[0]?.n})`);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
