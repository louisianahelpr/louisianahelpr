#!/usr/bin/env node
/**
 * PGlite proof for 20261209083627_shops_browse_photo_refs.sql (SHO-020, fix queue 1203 Q1-04): shops_browse hands a
 * member signed photo refs (logo_ref, cover_ref), never the storage path '<owner uid>/shops/...', and
 * shops_browse_photo_path (the shop-photo function's ?r= lookup, service_role only) turns a valid, unexpired ref back
 * into the path only while the shop is not hidden, not closed, its owner in good standing and Shops not switched off.
 *
 *   node src/test/pglite/shopsBrowsePhotoRefs.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsBrowsePhotoRefs.pglite.mjs # RED: 20261207124247's paths
 *   MIGRATION_PATH=<planted copy> node ...                                  # RED on a planted defect
 *
 * Real: shop_visible_to (20261114233422), the previous shops_browse (20261207124247), the Homes serve key table and
 * rentals_photo_sig (20261019071203). Stubbed, and said so: tables cut to the columns read; require_feature reads
 * feature_switches; shop_publicly_visible is "not hidden, owner not banned, not a test shop"; seed_hidden_for is "not an
 * enrolled test account"; shop_owner_in_good_standing is "not banned"; shop_owner_rating no rows; shop_badges '{}'.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SELF = process.env.MIGRATION_PATH ?? MIG_DIR + "20261209083627_shops_browse_photo_refs.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a1f-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.feature_switches (key text, audience text);
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND f.audience IN ('testers', 'everyone')) THEN
    RAISE EXCEPTION 'feature_off' USING ERRCODE = '42501'; END IF; END $f$;
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, group_slug text, group_label text, label text, position int);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, category text, area_label text,
  pin_lat numeric, pin_lng numeric, paused boolean NOT NULL DEFAULT false, offers_selling boolean NOT NULL DEFAULT true, is_seed boolean NOT NULL DEFAULT false, hidden_at timestamptz, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_photos (id uuid PRIMARY KEY, shop_id uuid, photo_kind text, storage_path text);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, status text, title text);
CREATE TABLE public.banned (id uuid);
CREATE TABLE public.shop_hours (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, weekday smallint, opens_local time, closes_local time);
CREATE TABLE public.test_accounts (id uuid);
CREATE FUNCTION public.seed_hidden_for(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.id = p) $f$;
CREATE FUNCTION public.feature_enabled_for_user(k text, p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND (f.audience = 'everyone'
                 OR (f.audience = 'testers' AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.id = p)))) $f$;
CREATE FUNCTION public.shop_owner_in_good_standing(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT NOT EXISTS (SELECT 1 FROM public.banned b WHERE b.id = p) $f$;
CREATE FUNCTION public.shop_publicly_visible(p_shop uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop AND s.hidden_at IS NULL AND NOT s.is_seed
                 AND public.shop_owner_in_good_standing(s.owner_id)) $f$;
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 0 WHERE false';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$;
-- The Homes serve key, as 20261019071203 creates it.
CREATE TABLE public.rentals_photo_serve_keys (id smallint PRIMARY KEY CHECK (id = 1), secret bytea NOT NULL CHECK (octet_length(secret) >= 32));
REVOKE ALL ON TABLE public.rentals_photo_serve_keys FROM PUBLIC, anon, authenticated;
INSERT INTO public.rentals_photo_serve_keys (id, secret)
VALUES (1, decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex'));
INSERT INTO public.feature_switches VALUES ('shops', 'testers');
INSERT INTO public.shop_categories VALUES ('bakery', 'food', 'Food', 'Bakery', 1);
`);
await db.exec(fnFrom("20261019071203_rentals_listing_photos_private.sql", "rentals_photo_sig"));
await db.exec(`REVOKE ALL ON FUNCTION public.rentals_photo_sig(text) FROM PUBLIC, anon, authenticated, service_role;`);
await db.exec(fnFrom("20261114233422_shops_test_accounts_see_test_shops.sql", "shop_visible_to"));
// The newest shops_browse before this one: 20261207124247 (SHO-011), the paths.
await db.exec(readFileSync(MIG_DIR + "20261207124247_shops_browse_returns_card_hours_and_cover.sql", "utf8"));
if (!skip) {
  const mig = readFileSync(SELF, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}

const OWNER = U(1), BANNED = U(2), BUYER = U(3), TESTER = U(4), SEED_OWNER = U(5);
const BAKERY = U(10), PAUSED = U(11), SEED = U(12), BANNED_SHOP = U(13);
await db.exec(`
INSERT INTO public.test_accounts VALUES ('${TESTER}');
INSERT INTO public.banned VALUES ('${BANNED}');
INSERT INTO public.shops (id, owner_id, name, category, area_label, pin_lat, pin_lng, paused, is_seed) VALUES
  ('${BAKERY}', '${OWNER}', 'Sweet Spot', 'bakery', 'Uptown', 29.93, -90.10, false, false),
  ('${PAUSED}', '${OWNER}', 'Resting Ovens', 'bakery', 'Uptown', 29.94, -90.10, true, false),
  ('${SEED}', '${SEED_OWNER}', 'TEST Boudin shop', 'bakery', 'Broussard', 30.15, -91.96, false, true),
  ('${BANNED_SHOP}', '${BANNED}', 'Banned Bakes', 'bakery', 'Uptown', 29.93, -90.10, false, false);
INSERT INTO public.shop_photos (id, shop_id, photo_kind, storage_path) VALUES
  ('${U(30)}', '${BAKERY}', 'cover', '${OWNER}/shops/bakery-cover.jpg'),
  ('${U(31)}', '${BAKERY}', 'logo', '${OWNER}/shops/bakery-logo.jpg'),
  ('${U(32)}', '${PAUSED}', 'cover', '${OWNER}/shops/paused-cover.jpg'),
  ('${U(33)}', '${SEED}', 'logo', '${SEED_OWNER}/shops/seed-logo.jpg'),
  ('${U(34)}', '${BANNED_SHOP}', 'cover', '${BANNED}/shops/banned-cover.jpg');
`);
const as = async (uid, role, sql, params = []) => {
  await db.exec(`SET request.jwt.claim.sub = '${uid ?? ""}'; SET ROLE ${role};`);
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE;`); }
};
const browse = (uid) => as(uid, "authenticated", `SELECT * FROM public.shops_browse(29.95, -90.07)`);
const pathOf = async (ref, role = "service_role") => {
  const r = await as(null, role, `SELECT public.shops_browse_photo_path($1) AS p`, [ref]);
  return r.err ? { err: r.err } : r.rows[0].p;
};
const REF_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9]{10}\.[0-9a-f]{32}$/;

const mine = await browse(BUYER);
const bakery = mine.rows?.find((x) => x.id === BAKERY);
check(!mine.err && !!bakery, "a member's Browse still lists the shop", JSON.stringify(mine));
check(!!bakery && REF_RE.test(bakery.logo_ref ?? "") && REF_RE.test(bakery.cover_ref ?? ""), "SHO-020: logo_ref and cover_ref are signed refs", JSON.stringify(bakery));
const leak = JSON.stringify(mine.rows ?? []);
check(!mine.err && !leak.includes(OWNER) && !leak.includes("/shops/"), "SHO-020: no row carries an owner's user id or a storage path", leak.slice(0, 300));
check(!!bakery && !("logo_path" in bakery) && !("cover_path" in bakery), "SHO-020: the path columns are gone", JSON.stringify(Object.keys(bakery ?? {})));
check(JSON.stringify((mine.rows ?? []).map((x) => x.id)) === JSON.stringify([PAUSED, BAKERY]), "nearest first, the test shop and the banned owner's shop left out (unchanged)", JSON.stringify((mine.rows ?? []).map((x) => x.id)));

let p = await pathOf(bakery?.cover_ref);
check(p === `${OWNER}/shops/bakery-cover.jpg`, "the shop-photo lookup turns the cover ref into its path", JSON.stringify(p));
p = await pathOf(bakery?.logo_ref);
check(p === `${OWNER}/shops/bakery-logo.jpg`, "and the logo ref into the logo's path", JSON.stringify(p));
const paused = mine.rows?.find((x) => x.id === PAUSED);
p = await pathOf(paused?.cover_ref);
check(p === `${OWNER}/shops/paused-cover.jpg`, "a paused shop's card photo still serves (Browse shows paused shops)", JSON.stringify(p));
check(paused?.logo_ref === null, "a shop with no logo has a null logo_ref", JSON.stringify(paused));

const tester = await browse(TESTER);
const seed = tester.rows?.find((x) => x.id === SEED);
check(!!seed && REF_RE.test(seed.logo_ref ?? ""), "an enrolled test account gets the test shop's logo ref", JSON.stringify(tester));
p = await pathOf(seed?.logo_ref);
check(p === `${SEED_OWNER}/shops/seed-logo.jpg`, "and it serves (the public by-id rule would refuse the test shop)", JSON.stringify(p));

// Refusals: one answer (NULL) for every one.
const ref = bakery?.cover_ref ?? "";
const [rid = "", rexp = "", rsig = ""] = ref.split(".");
p = await pathOf(`${rid}.${rexp}.${rsig.replace(/^./, (c) => (c === "0" ? "1" : "0"))}`);
check(p === null, "a changed signature is refused", JSON.stringify(p));
p = await pathOf(`${U(31)}.${rexp}.${rsig}`);
check(p === null, "another photo's id under this signature is refused", JSON.stringify(p));
const signed = async (msg) => (await db.query(`SELECT public.rentals_photo_sig($1) AS s`, [msg])).rows[0].s;
const past = Math.floor(Date.now() / 1000) - 60;
p = await pathOf(`${rid}.${past}.${await signed(`shop.${rid}.${past}`)}`);
check(p === null, "an expired ref is refused", JSON.stringify(p));
const far = Math.floor(Date.now() / 1000) + 3 * 3600;
p = await pathOf(`${rid}.${far}.${await signed(`shop.${rid}.${far}`)}`);
check(p === null, "a ref further out than any this database mints is refused", JSON.stringify(p));
p = await pathOf(`${rid}.${rexp}.${await signed(`${rid}.${rexp}`)}`);
check(p === null, "a signature without the 'shop.' domain is refused", JSON.stringify(p));
p = await pathOf(`${rid}.m.${rexp}.${await signed(`${rid}.m.${rexp}`)}`);
check(p === null, "a Homes-shaped ref is refused", JSON.stringify(p));
p = await pathOf(`${OWNER}/shops/bakery-cover.jpg`);
check(p === null, "a raw path is refused", JSON.stringify(p));
p = await pathOf(null);
check(p === null, "null is refused", JSON.stringify(p));

await db.exec(`UPDATE public.shops SET hidden_at = now() WHERE id = '${BAKERY}';`);
p = await pathOf(ref);
check(p === null, "an admin-hidden shop's ref stops serving at once", JSON.stringify(p));
await db.exec(`UPDATE public.shops SET hidden_at = NULL, closed_at = now() WHERE id = '${BAKERY}';`);
p = await pathOf(ref);
check(p === null, "a closed shop's ref stops serving", JSON.stringify(p));
await db.exec(`UPDATE public.shops SET closed_at = NULL WHERE id = '${BAKERY}'; INSERT INTO public.banned VALUES ('${OWNER}');`);
p = await pathOf(ref);
check(p === null, "a banned owner's shop ref stops serving", JSON.stringify(p));
await db.exec(`DELETE FROM public.banned WHERE id = '${OWNER}'; UPDATE public.feature_switches SET audience = 'off';`);
p = await pathOf(ref);
check(p === null, "Shops switched off: nothing serves", JSON.stringify(p));
await db.exec(`UPDATE public.feature_switches SET audience = 'testers';`);
p = await pathOf(ref);
check(p === `${OWNER}/shops/bakery-cover.jpg`, "back on: it serves again (control)", JSON.stringify(p));

// Who may call what.
for (const role of ["authenticated", "anon"]) {
  const r = await pathOf(ref, role);
  check(!!r?.err && /permission denied/.test(r.err), `${role} cannot call shops_browse_photo_path`, JSON.stringify(r));
}
for (const role of ["authenticated", "anon", "service_role"]) {
  const r = await as(BUYER, role, `SELECT public.shops_browse_photo_ref($1) AS r`, [U(30)]);
  check(!!r.err && /permission denied/.test(r.err), `${role} cannot mint a ref`, JSON.stringify(r));
}
const r = await as(null, "anon", `SELECT * FROM public.shops_browse(NULL, NULL)`);
check(!!r.err && /permission denied/.test(r.err), "anon still cannot run shops_browse", JSON.stringify(r));
const sigs = (await db.query(`SELECT p.oid::regprocedure::text AS s FROM pg_proc p WHERE p.proname = 'shops_browse'`)).rows.map((x) => x.s);
check(sigs.length === 1 && /integer,text\)$/.test(sigs[0]), "one shops_browse only", JSON.stringify(sigs));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
