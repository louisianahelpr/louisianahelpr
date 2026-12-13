#!/usr/bin/env node
/**
 * PGlite proof for 20261213071322_declutter_set_photo_order (DEC-330).
 *
 *   node src/test/pglite/declutterSetPhotoOrder.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSetPhotoOrder.pglite.mjs  # RED: no way to reorder uploaded photos
 *
 * The photos table is the foundation's shape (UNIQUE (item_id, position), CHECK 0..11, not deferrable), as prod read
 * 2026-12-13 (pg_constraint: declutter_item_photos_position_key condeferrable = false).
 *
 *   P1 [fix]  a full reversal of 12 photos on the seller's draft (no spare position) lands in that order
 *   P2 [fix]  "Make cover": the 3rd photo moves to position 0, the rest keep their order
 *   P3 [keep] another member's draft, a partial list, a repeated id or another item's photo are refused
 *   P4 [keep] a sold item is refused; the order is unchanged after each refusal
 *   P5 [keep] anon cannot execute; a plain duplicate position outside the function is still refused at once
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261213071322_declutter_set_photo_order.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), OTHER = U(2);
const DRAFT = U(101), OTHER_DRAFT = U(102), SOLD = U(103);
const ph = (item, n) => U(item === DRAFT ? 1000 + n : item === OTHER_DRAFT ? 2000 + n : 3000 + n);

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
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(p boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF; END $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL, updated_at timestamptz);
CREATE TABLE public.declutter_item_photos (
  id uuid PRIMARY KEY,
  item_id uuid NOT NULL REFERENCES public.declutter_items(id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 11),
  CONSTRAINT declutter_item_photos_position_key UNIQUE (item_id, position)
);
INSERT INTO auth.users VALUES ('${SELLER}'), ('${OTHER}');
INSERT INTO public.declutter_items (id, seller_id, status) VALUES
  ('${DRAFT}', '${SELLER}', 'draft'), ('${OTHER_DRAFT}', '${OTHER}', 'draft'), ('${SOLD}', '${SELLER}', 'sold');
INSERT INTO public.declutter_item_photos (id, item_id, position)
  SELECT ('00000000-0000-4000-8000-' || lpad((1000 + g)::text, 12, '0'))::uuid, '${DRAFT}', g FROM generate_series(0, 11) g;
INSERT INTO public.declutter_item_photos (id, item_id, position)
  SELECT ('00000000-0000-4000-8000-' || lpad((2000 + g)::text, 12, '0'))::uuid, '${OTHER_DRAFT}', g FROM generate_series(0, 1) g;
INSERT INTO public.declutter_item_photos (id, item_id, position)
  SELECT ('00000000-0000-4000-8000-' || lpad((3000 + g)::text, 12, '0'))::uuid, '${SOLD}', g FROM generate_series(0, 1) g;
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
const order = async (item) => (await db.query(`SELECT id FROM public.declutter_item_photos WHERE item_id = '${item}' ORDER BY position`)).rows.map((r) => r.id);
const setOrder = (uid, item, ids) =>
  as("authenticated", uid, `SELECT public.declutter_set_photo_order('${item}'::uuid, ARRAY[${ids.map((x) => `'${x}'`).join(",")}]::uuid[])`);

const start = Array.from({ length: 12 }, (_, i) => ph(DRAFT, i));
// P1
const reversed = [...start].reverse();
const r1 = await setOrder(SELLER, DRAFT, reversed);
ok(!r1.error && JSON.stringify(await order(DRAFT)) === JSON.stringify(reversed), `P1 [fix] 12 photos reversed on the seller's draft (${r1.error ?? "ok"})`);
// P2
const now = await order(DRAFT);
const cover = [now[2], ...now.filter((_, i) => i !== 2)];
const r2 = await setOrder(SELLER, DRAFT, cover);
ok(!r2.error && JSON.stringify(await order(DRAFT)) === JSON.stringify(cover), `P2 [fix] the 3rd photo made the cover, the rest in order (${r2.error ?? "ok"})`);
// P3
const before = JSON.stringify(await order(DRAFT));
const otherIds = [ph(OTHER_DRAFT, 1), ph(OTHER_DRAFT, 0)];
const r3a = await setOrder(SELLER, OTHER_DRAFT, otherIds);
const r3b = await setOrder(SELLER, DRAFT, cover.slice(0, 11));
const r3c = await setOrder(SELLER, DRAFT, [...cover.slice(0, 11), cover[0]]);
const r3d = await setOrder(SELLER, DRAFT, [...cover.slice(0, 11), ph(OTHER_DRAFT, 0)]);
ok(!!r3a.error && /item_not_found|does not exist/.test(r3a.error), `P3 [keep] another member's draft refused (${r3a.error})`);
ok(!!r3b.error && !!r3c.error && !!r3d.error, `P3 [keep] partial list, repeated id and a foreign photo refused`);
ok(JSON.stringify(await order(DRAFT)) === before, "P3 [keep] the order is unchanged after the refusals");
// P4
const r4 = await setOrder(SELLER, SOLD, [ph(SOLD, 1), ph(SOLD, 0)]);
ok(!!r4.error, `P4 [keep] a sold item is refused (${r4.error})`);
ok(JSON.stringify(await order(SOLD)) === JSON.stringify([ph(SOLD, 0), ph(SOLD, 1)]), "P4 [keep] the sold item's order is unchanged");
// P5
const r5 = await as("anon", null, `SELECT public.declutter_set_photo_order('${DRAFT}'::uuid, ARRAY[]::uuid[])`);
ok(!!r5.error && /permission denied|does not exist/.test(r5.error), `P5 [keep] anon cannot execute (${r5.error})`);
let dup = null;
try { await db.exec(`UPDATE public.declutter_item_photos SET position = 0 WHERE id = '${ph(OTHER_DRAFT, 1)}'`); } catch (e) { dup = String(e.message); }
ok(!!dup && /duplicate key/.test(dup), `P5 [keep] a duplicate position outside the function is refused at once (${dup})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
