#!/usr/bin/env node
/**
 * PGlite proof for 20261212191645_declutter_item_views_one_person_per_device (DEC-033, Declutter fix round 2 12-12).
 *
 *   node src/test/pglite/declutterItemViewsOnePerson.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterItemViewsOnePerson.pglite.mjs  # RED: 20261105163501's function
 *   (the [keep] counts cascade from the [fix] rows there, so they fail too before)
 *
 * World and stubs: as src/test/pglite/declutterItemViews.pglite.mjs (copied), with 20261105163501 and its primary key
 * (20261105232356) applied once first.
 *
 *   D1 [fix]  a guest view, then the same device signed in: one person, not two
 *   D2 [fix]  the seller's signed-out views of their own items go once they view anything signed in on that device
 *   D3 [keep] other devices' guest views stay; the seller's look at someone else's item counts once, as a member
 *   D4 [keep] a member call with no device id still counts once; the seller still never counts
 *   D5 [keep] no PUBLIC EXECUTE
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestDefinition } from "../../../scripts/declutter/slice3Harness.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILE = "20261105163501_declutter_item_views.sql";
const PK_FILE = "20261105232356_declutter_item_views_pk.sql";
const skipPk = process.env.NEW_PK === "skip";
const skip = process.env.NEW_MIGRATION === "skip";
const NEW_FILE = "20261212191645_declutter_item_views_one_person_per_device.sql";

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), BUYER2 = U(3), ADMIN = U(4), TESTER = U(5), SEEDY = U(6), OFF = U(7), LATER_TEST = U(8);
const LIVE = U(101), SEED_ITEM = U(102), DRAFT = U(103), HIDDEN = U(104), OTHER_LIVE = U(105);
const DEV1 = U(201), DEV2 = U(202);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
-- prod's default ACL: every new function is EXECUTE for anon and authenticated, so a REVOKE that forgets one shows.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false);
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text);
CREATE TABLE public.switch_off (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.switch_off WHERE user_id = auth.uid()) $$;
CREATE TABLE public.declutter_items (
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL,
  is_seed boolean NOT NULL DEFAULT false, seller_hidden boolean NOT NULL DEFAULT false
);
`);
await db.exec(newestDefinition("is_test_member").stmt);
await db.exec(newestDefinition("declutter_open_to_guests").stmt);
await db.exec(`
INSERT INTO auth.users (id) SELECT unnest(ARRAY['${SELLER}','${BUYER}','${BUYER2}','${ADMIN}','${TESTER}','${SEEDY}','${OFF}','${LATER_TEST}']::uuid[]);
INSERT INTO public.profiles (user_id, is_seed) SELECT id, id = '${SEEDY}' FROM auth.users;
INSERT INTO public.test_accounts (user_id) VALUES ('${TESTER}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.switch_off VALUES ('${OFF}');
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone');
INSERT INTO public.declutter_items (id, seller_id, status, is_seed, seller_hidden) VALUES
  ('${LIVE}', '${SELLER}', 'live', false, false),
  ('${SEED_ITEM}', '${SELLER}', 'live', true, false),
  ('${DRAFT}', '${SELLER}', 'draft', false, false),
  ('${HIDDEN}', '${SELLER}', 'reserved', false, true),
  ('${OTHER_LIVE}', '${BUYER2}', 'live', false, false);
`);
// The base table and its primary key always; this migration (3x) unless NEW_MIGRATION=skip.
await db.exec(readFileSync(MIG_DIR + FILE, "utf8"));
if (!skipPk) await db.exec(readFileSync(MIG_DIR + PK_FILE, "utf8"));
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
const view = (uid, item, dev = null) =>
  as(uid ? "authenticated" : "anon", uid, `SELECT public.declutter_record_item_view('${item}'::uuid, ${dev ? `'${dev}'::uuid` : "NULL"})`);
const counts = async (uid) => {
  const r = await as("authenticated", uid, `SELECT item_id, views FROM public.declutter_my_item_view_counts()`);
  return Array.isArray(r) ? new Map(r.map((x) => [x.item_id, x.views])) : r;
};
const rows = async (item) => {
  try { return Number((await db.query(`SELECT count(*)::int AS n FROM public.declutter_item_views WHERE item_id = '${item}'`)).rows[0].n); }
  catch { return -1; }
};

const DEV3 = U(203), DEV4 = U(204);
// D1
await view(null, LIVE, DEV1);
await view(BUYER, LIVE, DEV1);
const d1 = (await db.query(`SELECT count(*)::int AS n, count(viewer_id)::int AS m FROM public.declutter_item_views WHERE item_id = '${LIVE}'`)).rows[0];
ok(d1.n === 1 && d1.m === 1, `D1 [fix] a guest view then the same device signed in count as one person (${d1.n} rows)`);
// D2 + D3
await view(null, LIVE, DEV2); await view(null, OTHER_LIVE, DEV2); await view(null, LIVE, DEV3);
await db.exec(`INSERT INTO public.declutter_items (id, seller_id, status) VALUES ('${U(107)}', '${SELLER}', 'live')`);
await view(null, U(107), DEV2);
ok((await rows(LIVE)) === 3 && (await rows(U(107))) === 1, "D2 setup: the seller's signed-out views were recorded");
await view(SELLER, OTHER_LIVE, DEV2);
ok((await rows(LIVE)) === 2 && (await rows(U(107))) === 0, `D2 [fix] the seller's own signed-out views are gone (${await rows(LIVE)}, ${await rows(U(107))})`);
const d3 = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_item_views WHERE device_id = '${DEV3}' OR (device_id = '${DEV2}' AND item_id = '${OTHER_LIVE}')`)).rows[0].n;
ok(d3 === 1, `D3 [keep] another device's view stays (${d3})`);
const other = (await db.query(`SELECT count(*)::int AS n, count(viewer_id)::int AS m FROM public.declutter_item_views WHERE item_id = '${OTHER_LIVE}'`)).rows[0];
ok(other.n === 1 && other.m === 1, `D3 [keep] the seller viewing someone else's item counts once, as a member (${other.n})`);
// D4
await view(BUYER2, LIVE); await view(BUYER2, LIVE); await view(SELLER, LIVE, DEV4);
ok((await rows(LIVE)) === 3, `D4 [keep] a member with no device counts once; the seller never counts (${await rows(LIVE)})`);
// D5
const acl = await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_record_item_view'`);
ok(acl.rows.length === 1 && !/(^|[{,])=X/.test(acl.rows[0].a), `D5 [keep] no PUBLIC EXECUTE (${acl.rows[0]?.a})`);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
