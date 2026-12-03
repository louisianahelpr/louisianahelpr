#!/usr/bin/env node
/**
 * PGlite proof for 20261203175523_declutter_door_place_and_quiet_porch_alert.sql (fix queue 12-03 Q1-06: DEC-159,
 * DEC-160) and its review follow-up 20261203201745_declutter_quiet_porch_alert_names_the_order.sql (the staff alert
 * names the order; Admin > Declutter "Waiting orders"), on top of 20261027205028_declutter_pickup_reminders (the
 * sweep's newest definition before them).
 *
 *   node src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs                            # ALL PASS (each applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs         # RED: the old sweep
 *   NEW_MIGRATION=skip-review node src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs  # RED: 20261203175523 only
 *
 *   DEC-159: the seller's 1-hour door reminder names the place the buyer picked at checkout (its label and address);
 *            an order with no frozen place reads as before; the buyer's reminder is unchanged.
 *   DEC-160: a paid porch order 72 hours past its time with no porch photo and no "I got it" alerts each admin once;
 *            not 1 minute early, not twice, not with a photo, an open problem, a waiting no-show report, a seed order
 *            or a test member's order, and never a door pickup.
 *            Review: the alert names the item and the order's short id, carries declutter_ref = the order and links to
 *            /admin?view=declutter&order=<id>; declutter_admin_waiting_orders lists the order for an admin only.
 * declutter_notify is the repo's newest shape (bell row, seed isolation); net.http_post and vault are stubs.
 * is_test_subject is a stub that reads a list (its own rules have their own proof, adminAlertsSkipTestAccounts).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const BASE = readFileSync(url("20261027205028_declutter_pickup_reminders.sql"), "utf8");
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261203175523_declutter_door_place_and_quiet_porch_alert.sql"), "utf8");
const REVIEW = readFileSync(url("20261203201745_declutter_quiet_porch_alert_names_the_order.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
const skipReview = skip || process.env.NEW_MIGRATION === "skip-review";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD sweep (expect FAILs)");
else if (skipReview) console.log("NEW_MIGRATION=skip-review: running 20261203175523 without its review follow-up (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN1, ADMIN2, TESTER] = [1, 2, 3, 4, 5].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA net; CREATE SCHEMA vault; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE net.calls (id serial PRIMARY KEY, url text, body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb DEFAULT '{}', body jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
  RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls (url, body) VALUES (url, body) RETURNING id::bigint $$;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean NOT NULL DEFAULT false, full_name text);
CREATE TABLE public.error_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), severity text NOT NULL DEFAULT 'error', message text NOT NULL, tags jsonb NOT NULL DEFAULT '{}', context jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid NOT NULL, type text, title text, message text, link text, declutter_ref uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, handover text NOT NULL, is_seed boolean NOT NULL DEFAULT false,
  paid_at timestamptz NOT NULL DEFAULT now() - interval '5 days', total_cents integer NOT NULL DEFAULT 2500);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid NOT NULL, seller_id uuid NOT NULL, slot_start timestamptz, slot_end timestamptz,
  pickup_day date, porch_mode text, porch_until timestamptz, is_seed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, set_out_photo_path text, picked_up_at timestamptz,
  confirmed_at timestamptz, no_show_reported_at timestamptz, seller_confirmed_at timestamptz, held_nudged_at timestamptz);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, label text, area text, address text);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p_user uuid, p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role = p_role::text) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p_full), ' ', 1), ''), p_fallback) $$;
-- The repo's newest bodies (20261028210552, 20261102113853), verbatim in what they do.
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT CASE count(*)
           WHEN 0 THEN 'your item'
           WHEN 1 THEN format('"%s"', (array_agg(i.title ORDER BY c.created_at, c.id))[1])
           WHEN 2 THEN format('"%s" and "%s"', (array_agg(i.title ORDER BY c.created_at, c.id))[1], (array_agg(i.title ORDER BY c.created_at, c.id))[2])
           ELSE format('"%s" and %s more items', (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1)
         END
    FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = p_order_id;
$fn$;
CREATE FUNCTION public.declutter_notice_ref(p_ref uuid) RETURNS void LANGUAGE sql AS
  $fn$ SELECT set_config('declutter.notice_ref', COALESCE(p_ref::text, ''), true); $fn$;
CREATE TABLE public.test_list (user_id uuid PRIMARY KEY);
CREATE TABLE public.cron_work_expectations (jobname text PRIMARY KEY, expected_max_gap interval, note text, work_visibility text, work_exempt_reason text);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_list t WHERE t.user_id = p) $$;
CREATE FUNCTION public.declutter_pickup_anchor(p_slot_start timestamptz, p_pickup_day date) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN p_pickup_day IS NOT NULL THEN ((p_pickup_day + 1)::timestamp AT TIME ZONE 'America/Chicago') ELSE p_slot_start END $$;
CREATE OR REPLACE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
  INSERT INTO public.notifications (user_id, type, title, message, link, declutter_ref)
  SELECT p_user, p_type, p_title, p_message, p_link,
         CASE WHEN current_setting('declutter.notice_ref', true) ~ '^[0-9a-f]{8}-' THEN current_setting('declutter.notice_ref', true)::uuid END
   WHERE p_user IS NOT NULL
     AND (p_other IS NULL
          OR NOT COALESCE((SELECT o.is_seed FROM public.profiles o WHERE o.user_id = p_other), false)
          OR COALESCE((SELECT r.is_seed FROM public.profiles r WHERE r.user_id = p_user), false));
  -- Q2659: one notice only.
  SELECT set_config('declutter.notice_ref', '', true);
$fn$;
INSERT INTO public.profiles VALUES ('${BUYER}', false), ('${SELLER}', false), ('${TESTER}', false);
INSERT INTO public.user_roles VALUES ('${ADMIN1}', 'admin'), ('${ADMIN2}', 'admin'), ('${BUYER}', 'user');
INSERT INTO public.test_list VALUES ('${TESTER}');
`);
await db.exec(BASE);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
if (!skipReview) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(REVIEW); ok(true, `the review migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the review migration applies (run ${i + 1}): ${e.message}`); }
  }
}

const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
let n = 100;
async function sale({ inMin, handover = "pickup_home", title = "Oak dresser", place = null, buyer = BUYER, seed = false }) {
  const oid = id(++n);
  const iid = id(++n);
  await q(`INSERT INTO public.declutter_orders VALUES ($1, $2, $3, 'paid', $4, $5)`, [oid, buyer, SELLER, handover, seed]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, $2)`, [iid, title]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id) VALUES ($1, $2)`, [iid, oid]);
  await q(`INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
           VALUES ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 30))`, [oid, buyer, SELLER, inMin]);
  await q(`INSERT INTO public.declutter_handovers (order_id) VALUES ($1)`, [oid]);
  if (place) await q(`INSERT INTO public.declutter_order_porch_places VALUES ($1, $2, $3, $4)`, [oid, place.label, place.area, place.address]);
  return oid;
}
const sweep = async () => { const r = await q(`SELECT public.declutter_pickup_reminder_sweep() AS n`); return Array.isArray(r) ? r[0].n : r.error; };
const msgs = async (uid) => (await q(`SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY id`, [uid])) ?? [];
const last = async (uid, re) => (await msgs(uid)).filter((m) => re.test(m.message)).at(-1)?.message ?? "";

// DEC-159: the door reminder names the place.
await sale({ inMin: 55, title: "Lamp", place: { label: "Office", area: "Lafayette", address: "412 Jefferson St, Lafayette" } });
await sweep();
const sellerDoor = await last(SELLER, /Lamp/);
ok(/^The buyer comes for Lamp at \d{1,2}:\d{2} [AP]M (today|tomorrow), at Office \(412 Jefferson St, Lafayette\)\. Have it ready at the door\.$/.test(sellerDoor),
   `DEC-159 the seller's door reminder names the place the buyer picked (${sellerDoor})`);
const buyerDoor = await last(BUYER, /Lamp/);
ok(/^Your pickup of Lamp at /.test(buyerDoor) || /^Your pickup of Lamp is at /.test(buyerDoor), `DEC-159   the buyer's reminder is unchanged (${buyerDoor})`);
await sale({ inMin: 55, title: "Rug", place: { label: null, area: "Lafayette", address: "9 Pine St" } });
await sweep();
ok(/comes for Rug at .*, at 9 Pine St\. Have it ready at the door\.$/.test(await last(SELLER, /Rug/)), `DEC-159   a place with no label names its address (${await last(SELLER, /Rug/)})`);
await sale({ inMin: 55, title: "Desk" });
await sweep();
ok(/^The buyer comes for Desk at \d{1,2}:\d{2} [AP]M (today|tomorrow)\. Have it ready at the door\.$/.test(await last(SELLER, /Desk/)), `DEC-159   an order with no frozen place reads as before (${await last(SELLER, /Desk/)})`);

// DEC-160: a quiet porch order alerts staff once at 72 hours.
const alerts = async (uid) => (await msgs(uid)).filter((m) => m.title === "Porch pickup with no photo").length;
const QUIET = await sale({ inMin: -(72 * 60 - 1), handover: "porch", title: "Crib" });
await sweep();
ok((await alerts(ADMIN1)) === 0, "DEC-160 1 minute before 72 hours: no alert");
await q(`UPDATE public.declutter_bookings SET slot_start = slot_start - interval '2 minutes' WHERE order_id = $1`, [QUIET]);
await sweep();
ok((await alerts(ADMIN1)) === 1 && (await alerts(ADMIN2)) === 1, `DEC-160 72 hours past the time with no photo and no "I got it": each admin is alerted (${await alerts(ADMIN1)}, ${await alerts(ADMIN2)})`);
ok((await alerts(BUYER)) === 0, "DEC-160   a member who is not an admin is not");
const alertMsg = (await msgs(ADMIN1)).find((m) => m.title === "Porch pickup with no photo")?.message ?? "";
ok(/72 hours past its time with no porch photo and no "I got it"\. The money is held\./.test(alertMsg), `DEC-160   says what is wrong and that the money is held (${alertMsg})`);
await sweep();
ok((await alerts(ADMIN1)) === 1, "DEC-160   a later run does not alert again");
const marked = (await q(`SELECT porch_quiet_alerted_at FROM public.declutter_handovers WHERE order_id = $1`, [QUIET]))?.[0]?.porch_quiet_alerted_at;
ok(!!marked, "DEC-160   the order is marked (porch_quiet_alerted_at)");

// Q1-06 review (DEC-160): staff can find the order the alert is about.
const alertRow = (await q(`SELECT message, link, declutter_ref FROM public.notifications WHERE user_id = $1 AND title = 'Porch pickup with no photo'`, [ADMIN1]))?.[0] ?? {};
ok(/^The porch pickup of "Crib" \(order [0-9a-f]{8}\) is 72 hours past/.test(alertRow.message ?? "") && (alertRow.message ?? "").includes(`(order ${QUIET.slice(0, 8)})`),
   `DEC-160 review: the alert names the item and the order's short id (${alertRow.message})`);
ok(alertRow.declutter_ref === QUIET, `DEC-160 review: the alert carries declutter_ref = the order (${alertRow.declutter_ref})`);
ok(alertRow.link === `/admin?view=declutter&order=${QUIET}`, `DEC-160 review: the alert opens Admin > Declutter at the order (${alertRow.link})`);
const refs2 = (await q(`SELECT declutter_ref FROM public.notifications WHERE user_id = $1 AND title = 'Porch pickup with no photo'`, [ADMIN2]))?.[0]?.declutter_ref;
ok(refs2 === QUIET, `DEC-160 review:   every admin's alert carries the ref, not only the first (${refs2})`);
const asUser = async (uid, sql, params) => { await q(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]); const r = await q(sql, params); await q(`SELECT set_config('test.uid', '', false)`); return r; };
const waiting = await asUser(ADMIN1, `SELECT * FROM public.declutter_admin_waiting_orders(false)`);
const w = Array.isArray(waiting) ? waiting.find((r) => r.order_id === QUIET) : null;
ok(!!w && w.items === '"Crib"' && w.handover === "porch" && !!w.porch_quiet_alerted_at && w.total_cents === 2500,
   `DEC-160 review: Waiting orders lists the order for an admin, with its item and the alert time (${JSON.stringify(w ?? waiting)})`);
const refused = await asUser(BUYER, `SELECT * FROM public.declutter_admin_waiting_orders(false)`);
ok(!!refused?.error && /not_admin/.test(refused.error), `DEC-160 review:   a member who is not an admin is refused (${JSON.stringify(refused)})`);
const DOOR_WAIT = await sale({ inMin: -(30 * 60), title: "Door chair" });
const SOON = await sale({ inMin: -(20 * 60), title: "Too soon" });
const waiting2 = await asUser(ADMIN1, `SELECT order_id, porch_quiet_alerted_at FROM public.declutter_admin_waiting_orders(false)`);
const ids2 = Array.isArray(waiting2) ? waiting2.map((r) => r.order_id) : [];
ok(ids2.includes(DOOR_WAIT), "DEC-160 review:   a door pickup 30 hours past its time with no tap is listed (no staff alert for door)");
ok(!ids2.includes(SOON), "DEC-160 review:   one only 20 hours past its time is not listed yet");
await q(`UPDATE public.declutter_handovers SET seller_confirmed_at = now() WHERE order_id = $1`, [DOOR_WAIT]);
const waiting3 = await asUser(ADMIN1, `SELECT order_id FROM public.declutter_admin_waiting_orders(false)`);
ok(Array.isArray(waiting3) && !waiting3.some((r) => r.order_id === DOOR_WAIT), "DEC-160 review:   once a side taps (\"Picked up\"), it leaves the list");

async function quietWith(mutate, label) {
  const before = await alerts(ADMIN1);
  const oid = await sale({ inMin: -(73 * 60), handover: label === "door" ? "pickup_home" : "porch", title: `Q ${label}`, buyer: label === "tester" ? TESTER : BUYER, seed: label === "seed" });
  if (mutate) await mutate(oid);
  await sweep();
  ok((await alerts(ADMIN1)) === before, `DEC-160 no alert for ${label}`);
}
await quietWith((o) => q(`UPDATE public.declutter_handovers SET set_out_at = now() - interval '70 hours', set_out_photo_path = 'p' WHERE order_id = $1`, [o]), "a porch photo that is in");
await quietWith((o) => q(`UPDATE public.declutter_handovers SET confirmed_at = now() WHERE order_id = $1`, [o]), "the buyer's \"I got it\"");
await quietWith((o) => q(`INSERT INTO public.declutter_problems VALUES ($1, 'open')`, [o]), "an open problem");
await quietWith((o) => q(`UPDATE public.declutter_handovers SET no_show_reported_at = now() WHERE order_id = $1`, [o]), "a no-show report waiting for its answer");
await quietWith(null, "seed");
await quietWith(null, "tester");
await quietWith(null, "door");
await quietWith((o) => q(`UPDATE public.declutter_orders SET status = 'refunded' WHERE id = $1`, [o]), "a closed order");

// Q1-06 review: test data is off the Waiting orders list unless the admin asks for it ("Show test listings").
const SEEDW = await sale({ inMin: -(30 * 60), title: "Seed lamp", seed: true });
const TESTW = await sale({ inMin: -(30 * 60), title: "Tester lamp", buyer: TESTER });
const plain = await asUser(ADMIN1, `SELECT order_id FROM public.declutter_admin_waiting_orders(false)`);
const withTest = await asUser(ADMIN1, `SELECT order_id FROM public.declutter_admin_waiting_orders(true)`);
const has = (rows, oid) => Array.isArray(rows) && rows.some((r) => r.order_id === oid);
ok(!has(plain, SEEDW) && !has(plain, TESTW), "DEC-160 review: a seed order and a test member's order are not on the list");
ok(has(withTest, SEEDW) && has(withTest, TESTW), "DEC-160 review:   with Show test listings they are");

// Grants as before.
const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_pickup_reminder_sweep'`);
ok(Array.isArray(acl) && acl.length === 1 && !/anon=|authenticated=|(^|[{,])=X/.test(acl[0].a), `the sweep stays service_role only (${JSON.stringify(acl)})`);
if (!skipReview) {
  const acl2 = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_admin_waiting_orders'`);
  ok(Array.isArray(acl2) && acl2.length === 1 && !/anon=|(^|[{,])=X/.test(acl2[0].a) && /authenticated=X/.test(acl2[0].a),
     `Waiting orders: never anon or PUBLIC; authenticated (the admin check is inside) (${JSON.stringify(acl2)})`);
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
