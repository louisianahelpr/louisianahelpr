#!/usr/bin/env node
/**
 * PGlite proof for 20261217013059_shops_browse_hidden_left_out_for_owner.sql (SHO-027, Shops deep audit 12-03).
 * A shop Louisiana Helpr hid is left out of Browse for everyone, its owner too (it showed in the owner's own Browse as
 * a normal, open card). Everything else Browse lists is unchanged.
 *
 *   node src/test/pglite/shopsBrowseHiddenLeftOut.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsBrowseHiddenLeftOut.pglite.mjs # RED: the newest body before it
 *
 * Stubbed, and said so: the shop tables cut to the columns read; switches, standing and test-account reads from small
 * tables; shop_badges '{}', no ratings, shops_browse_photo_ref NULL (the photo refs are their own proof).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261217013059_shops_browse_hidden_left_out_for_owner.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a2f-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND f.audience = 'everyone') THEN
    RAISE EXCEPTION 'feature_off' USING ERRCODE = '42501'; END IF; END $f$;
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, group_slug text, group_label text, label text, position int);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, category text, area_label text,
  pin_lat numeric, pin_lng numeric, paused boolean NOT NULL DEFAULT false, offers_selling boolean NOT NULL DEFAULT true,
  is_seed boolean NOT NULL DEFAULT false, hidden_at timestamptz, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, status text, title text);
CREATE TABLE public.shop_hours (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, weekday smallint, opens_local time, closes_local time);
CREATE TABLE public.banned (id uuid);
CREATE TABLE public.test_accounts (id uuid);
CREATE FUNCTION public.seed_hidden_for(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.id = p) $f$;
CREATE FUNCTION public.feature_enabled_for_user(k text, p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND f.audience = 'everyone') $f$;
CREATE FUNCTION public.shop_owner_in_good_standing(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT NOT EXISTS (SELECT 1 FROM public.banned b WHERE b.id = p) $f$;
CREATE FUNCTION public.shop_publicly_visible(p_shop uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop AND s.hidden_at IS NULL AND NOT s.is_seed
                 AND public.shop_owner_in_good_standing(s.owner_id)) $f$;
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 0 WHERE false';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$;
CREATE FUNCTION public.shops_browse_photo_ref(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
INSERT INTO public.feature_switches VALUES ('shops', 'everyone');
INSERT INTO public.shop_categories VALUES ('bakery', 'food', 'Food', 'Bakery', 1);
`);
await db.exec(fnFrom("20261207103734_shops_close_keeps_reviews.sql", "shop_visible_to"));
if (skip) {
  await db.exec(fnFrom("20261209083627_shops_browse_photo_refs.sql", "shops_browse"));
  await db.exec(`GRANT EXECUTE ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer, text) TO authenticated;`);
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const OWNER = U(1), BUYER = U(2);
const OPEN = U(10), HIDDEN = U(11), PAUSED = U(12);
await db.exec(`
INSERT INTO public.shops (id, owner_id, name, category, area_label, pin_lat, pin_lng, hidden_at, paused) VALUES
  ('${OPEN}', '${OWNER}', 'Sweet Spot', 'bakery', 'Uptown', 29.93, -90.10, NULL, false),
  ('${HIDDEN}', '${OWNER}', 'Hidden Ovens', 'bakery', 'Uptown', 29.94, -90.10, now(), false),
  ('${PAUSED}', '${U(3)}', 'Napping Pies', 'bakery', 'Uptown', 29.95, -90.10, NULL, true);
`);
const browse = async (uid) => {
  await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated;`);
  try {
    return { rows: (await db.query(`SELECT id FROM public.shops_browse(p_lat => 29.95, p_lng => -90.07)`)).rows.map((r) => r.id) };
  } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE;`); }
};
const own = await browse(OWNER);
check(!own.err && !own.rows.includes(HIDDEN), "SHO-027: the owner's own Browse leaves their hidden shop out", JSON.stringify(own));
check(!own.err && own.rows.includes(OPEN) && own.rows.includes(PAUSED), "the owner still sees their open shop and others' shops", JSON.stringify(own));
const buyer = await browse(BUYER);
check(!buyer.err && !buyer.rows.includes(HIDDEN) && buyer.rows.includes(OPEN) && buyer.rows.includes(PAUSED),
  "a buyer's Browse is unchanged (hidden out, open and paused in)", JSON.stringify(buyer));
const vis = (await db.query(`SELECT public.shop_visible_to('${HIDDEN}', '${OWNER}') AS v`)).rows[0].v;
check(vis === true, "the owner can still read their hidden shop's own row (dashboard, shop page)", String(vis));
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
