#!/usr/bin/env node
/**
 * PGlite proof for 20261213071635_declutter_item_seller_delivery_terms (DEC-065).
 *
 *   node src/test/pglite/declutterItemSellerDeliveryTerms.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterItemSellerDeliveryTerms.pglite.mjs  # RED: no public read of the terms
 *
 * Stubs: feature_enabled_for reads a per-user off list; declutter_open_to_guests is prod's (12-13 pg_get_functiondef);
 * declutter_seller_out, are_users_blocked and seed_hidden_in_discovery read small tables.
 *
 *   T1 [fix]  a guest and a member read "$10 within 15 miles, free over $50" for a live listing with seller delivery
 *   T2 [fix]  a free-delivery seller answers rate 0
 *   T3 [keep] nothing for: way not ticked, delivery off, a draft, a hidden seller, a seller who is out, a blocked pair,
 *             a test listing for a guest, the switch off for this member, the switch not 'everyone' for a guest
 *   T4 [keep] the answer carries only rate, range and free-over (no address); PUBLIC holds no EXECUTE
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261213071635_declutter_item_seller_delivery_terms.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), FREE_SELLER = U(3), OFF_SELLER = U(4), OUT_SELLER = U(5), BLOCKED = U(6), SWITCH_OFF = U(7);
const LIVE = U(101), FREE_LIVE = U(102), NOT_TICKED = U(103), OFF_LIVE = U(104), DRAFT = U(105), HIDDEN = U(106), OUT = U(107), SEED = U(108);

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
CREATE TABLE public.switch_off (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.switch_off WHERE user_id = auth.uid()) $$;
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter' AND s.audience = 'everyone') $$;
CREATE TABLE public.sellers_out (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.sellers_out WHERE user_id = p) $$;
CREATE TABLE public.blocks (a uuid, b uuid);
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (a = x AND b = y) OR (a = y AND b = x)) $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE public.declutter_items (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL, seller_hidden boolean NOT NULL DEFAULT false,
  is_seed boolean NOT NULL DEFAULT false, handovers text[]
);
CREATE TABLE public.declutter_seller_delivery (
  seller_id uuid PRIMARY KEY, enabled boolean NOT NULL DEFAULT false, rate_cents integer NOT NULL, radius_miles integer NOT NULL,
  free_over_cents integer, pickup_address text DEFAULT '12 Secret St'
);
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone'), ('declutter_seller_delivery', 'everyone');
INSERT INTO public.switch_off VALUES ('${SWITCH_OFF}');
INSERT INTO public.sellers_out VALUES ('${OUT_SELLER}');
INSERT INTO public.blocks VALUES ('${BLOCKED}', '${SELLER}');
INSERT INTO public.declutter_seller_delivery (seller_id, enabled, rate_cents, radius_miles, free_over_cents) VALUES
  ('${SELLER}', true, 1000, 15, 5000), ('${FREE_SELLER}', true, 0, 1, NULL), ('${OFF_SELLER}', false, 500, 10, NULL),
  ('${OUT_SELLER}', true, 500, 10, NULL);
INSERT INTO public.declutter_items (id, seller_id, status, seller_hidden, is_seed, handovers) VALUES
  ('${LIVE}', '${SELLER}', 'live', false, false, ARRAY['porch','seller_delivery']),
  ('${FREE_LIVE}', '${FREE_SELLER}', 'reserved', false, false, ARRAY['seller_delivery']),
  ('${NOT_TICKED}', '${SELLER}', 'live', false, false, ARRAY['porch']),
  ('${OFF_LIVE}', '${OFF_SELLER}', 'live', false, false, ARRAY['seller_delivery']),
  ('${DRAFT}', '${SELLER}', 'draft', false, false, ARRAY['seller_delivery']),
  ('${HIDDEN}', '${SELLER}', 'live', true, false, ARRAY['seller_delivery']),
  ('${OUT}', '${OUT_SELLER}', 'live', false, false, ARRAY['seller_delivery']),
  ('${SEED}', '${SELLER}', 'live', false, true, ARRAY['seller_delivery']);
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
const terms = (uid, item) => as(uid ? "authenticated" : "anon", uid, `SELECT * FROM public.declutter_item_seller_delivery_terms('${item}'::uuid)`);
const one = (r) => (Array.isArray(r) && r.length === 1 ? r[0] : null);
const none = (r) => Array.isArray(r) && r.length === 0;

// T1
const g = one(await terms(null, LIVE));
const m = one(await terms(BUYER, LIVE));
ok(g && g.rate_cents === 1000 && g.radius_miles === 15 && g.free_over_cents === 5000, `T1 [fix] a guest reads $10 within 15 miles, free over $50 (${JSON.stringify(g ?? (await terms(null, LIVE)))})`);
ok(m && m.rate_cents === 1000 && m.radius_miles === 15, `T1 [fix] a member reads the same terms (${JSON.stringify(m)})`);
// T2
const f = one(await terms(BUYER, FREE_LIVE));
ok(f && f.rate_cents === 0 && f.radius_miles === 1, `T2 [fix] a free-delivery seller answers rate 0 (${JSON.stringify(f)})`);
// T3
for (const [label, uid, item] of [
  ["way not ticked", BUYER, NOT_TICKED], ["delivery off", BUYER, OFF_LIVE], ["a draft", BUYER, DRAFT], ["a hidden seller", BUYER, HIDDEN],
  ["a seller who is out", BUYER, OUT], ["a blocked pair", BLOCKED, LIVE], ["a test listing for a guest", null, SEED],
  ["a test listing for a member", BUYER, SEED], ["the switch off for this member", SWITCH_OFF, LIVE],
]) {
  const r = await terms(uid, item);
  ok(none(r), `T3 [keep] nothing for ${label} (${JSON.stringify(r)})`);
}
await db.exec(`UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter_seller_delivery'`);
const gOff = await terms(null, LIVE);
ok(none(gOff), `T3 [keep] nothing for a guest while seller delivery is not open to everyone (${JSON.stringify(gOff)})`);
await db.exec(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter_seller_delivery'`);
// T4
const cols = Object.keys(one(await terms(null, LIVE)) ?? {}).sort().join(",");
ok(cols === "free_over_cents,radius_miles,rate_cents", `T4 [keep] only rate, range and free-over come back (${cols})`);
const acl = skip ? "" : (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_item_seller_delivery_terms'`)).rows[0]?.a ?? "";
ok(!skip && !/(^|[{,])=X/.test(acl) && /anon=X/.test(acl), `T4 [keep] anon may execute, PUBLIC may not (${acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
