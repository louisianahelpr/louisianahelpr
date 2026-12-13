#!/usr/bin/env node
/**
 * PGlite proof for 20261213071636_declutter_public_moving_sale (DEC-311).
 *
 *   node src/test/pglite/declutterPublicMovingSale.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPublicMovingSale.pglite.mjs  # RED: a guest gets no sale
 *
 * Stubs: public_profile_by_handle answers {handle} for a handle in profiles (prod's page rules are its own); the
 * switches, hidden / out sellers read small tables. declutter_open_to_guests is prod's (12-13).
 *
 *   M1 [fix]  a guest opening the seller's page gets the sale: date, name, start, its live + reserved items, cover path
 *   M2 [keep] no draft, sold, hidden, test or not-in-sale item; nothing about an address
 *   M3 [keep] NULL for: a member caller, a passed move-out date, a hidden seller, a seller who is out, an unknown
 *             handle, moving-out mode not open to everyone
 *   M4 [keep] authenticated and PUBLIC cannot execute; anon can
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261213071636_declutter_public_moving_sale.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), MEMBER = U(2), HIDDEN_SELLER = U(3), OUT_SELLER = U(4), PAST_SELLER = U(5);
const A = U(101), B = U(102), DRAFT = U(103), SOLD = U(104), HID = U(105), SEED = U(106), NOT_SALE = U(107), H2 = U(108), O2 = U(109), P2 = U(110);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text);
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter' AND s.audience = 'everyone') $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, handle text, street_address text);
CREATE FUNCTION public.public_profile_by_handle(p text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT jsonb_build_object('handle', handle) FROM public.profiles WHERE handle = p $$;
CREATE TABLE public.hidden_sellers (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.declutter_seller_hidden(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.hidden_sellers WHERE user_id = p) $$;
CREATE TABLE public.sellers_out (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.sellers_out WHERE user_id = p) $$;
CREATE TABLE public.declutter_items (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL, title text, current_price_cents int,
  in_moving_sale boolean NOT NULL DEFAULT false, seller_hidden boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false,
  live_at timestamptz, category text
);
CREATE TABLE public.declutter_item_private (
  item_id uuid PRIMARY KEY, move_out_on date, sale_name text, sale_starts_on date, pickup_address text, updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, storage_path text, position smallint);
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone'), ('declutter_moving_out', 'everyone');
INSERT INTO public.profiles VALUES ('${SELLER}', 'eli-b', '12 Secret St'), ('${MEMBER}', 'mo', NULL),
  ('${HIDDEN_SELLER}', 'hid', NULL), ('${OUT_SELLER}', 'out', NULL), ('${PAST_SELLER}', 'past', NULL);
INSERT INTO public.hidden_sellers VALUES ('${HIDDEN_SELLER}');
INSERT INTO public.sellers_out VALUES ('${OUT_SELLER}');
INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents, in_moving_sale, seller_hidden, is_seed, live_at) VALUES
  ('${A}', '${SELLER}', 'live', 'Couch', 4000, true, false, false, now() - interval '2 days'),
  ('${B}', '${SELLER}', 'reserved', 'Lamp', 1000, true, false, false, now() - interval '1 day'),
  ('${DRAFT}', '${SELLER}', 'draft', 'Draft', 100, true, false, false, NULL),
  ('${SOLD}', '${SELLER}', 'sold', 'Sold', 100, true, false, false, now()),
  ('${HID}', '${SELLER}', 'live', 'Hidden', 100, true, true, false, now()),
  ('${SEED}', '${SELLER}', 'live', 'Seed', 100, true, false, true, now()),
  ('${NOT_SALE}', '${SELLER}', 'live', 'Not in sale', 100, false, false, false, now()),
  ('${H2}', '${HIDDEN_SELLER}', 'live', 'x', 100, true, false, false, now()),
  ('${O2}', '${OUT_SELLER}', 'live', 'x', 100, true, false, false, now()),
  ('${P2}', '${PAST_SELLER}', 'live', 'x', 100, true, false, false, now());
INSERT INTO public.declutter_item_private (item_id, move_out_on, sale_name, sale_starts_on, pickup_address)
  SELECT id, CASE WHEN seller_id = '${PAST_SELLER}' THEN current_date - 3 ELSE current_date + 10 END,
         CASE WHEN id = '${B}' THEN 'Eli moves out' END, CASE WHEN id = '${B}' THEN current_date + 2 END, '12 Secret St'
    FROM public.declutter_items;
INSERT INTO public.declutter_item_photos (item_id, storage_path, position) VALUES
  ('${A}', 'a/declutter/a/1.jpg', 1), ('${A}', 'a/declutter/a/0.jpg', 0), ('${B}', 'a/declutter/b/0.jpg', 0);
`);
if (!skip) {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
async function as(role, uid, sql) {
  try {
    await db.exec(`${uid ? `SET request.jwt.claim.sub = '${uid}';` : ""} SET ROLE ${role};`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e) };
  } finally {
    await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`);
  }
}
const sale = async (handle, uid = null) => {
  const r = await as(uid ? "authenticated" : "anon", uid, `SELECT public.declutter_public_moving_sale('${handle}') AS s`);
  return Array.isArray(r) ? r[0].s : r;
};

// M1
const s = await sale("eli-b");
const ids = (s?.items ?? []).map((i) => i.id);
ok(!!s && !s.error && s.sale_name === "Eli moves out" && !("move_out_on" in (s ?? {})) && !!s.sale_starts_on, `M1 [fix] a guest gets the sale's name and start, never the move-out date (${JSON.stringify(s)?.slice(0, 160)})`);
ok(JSON.stringify(ids) === JSON.stringify([B, A]), `M1 [fix] its live and reserved items, newest first (${ids.length})`);
ok(s?.items?.find((i) => i.id === A)?.photo_path === "a/declutter/a/0.jpg", "M1 [fix] each item carries its cover photo (position 0)");
// M2
ok(!ids.some((x) => [DRAFT, SOLD, HID, SEED, NOT_SALE].includes(x)), "M2 [keep] no draft, sold, hidden, test or not-in-sale item");
ok(!JSON.stringify(s ?? {}).includes("Secret"), "M2 [keep] no address anywhere in the answer");
// M3
ok((await sale("eli-b", MEMBER)) && (await sale("eli-b", MEMBER)).error, "M3 [keep] a member cannot call it (members read the member banner)");
ok((await sale("past")) === null, "M3 [keep] NULL once the move-out date has passed");
ok((await sale("hid")) === null, "M3 [keep] NULL for a hidden seller");
ok((await sale("out")) === null, "M3 [keep] NULL for a seller who is out");
ok((await sale("nobody")) === null, "M3 [keep] NULL for an unknown handle");
await db.exec(`UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter_moving_out'`);
ok((await sale("eli-b")) === null, "M3 [keep] NULL while moving-out mode is not open to everyone");
await db.exec(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter_moving_out'`);
// M4
const acl = skip ? "" : (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_public_moving_sale'`)).rows[0]?.a ?? "";
ok(!skip && /anon=X/.test(acl) && !/authenticated=X/.test(acl) && !/(^|[{,])=X/.test(acl), `M4 [keep] anon only (${acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
