#!/usr/bin/env node
/**
 * PGlite proof for 20261112203620_shops_browse_searches_item_titles.sql (Shops audit 11-12 S043): shops_browse takes
 * p_query and every word must appear in the shop's name / category label / area or in one of its LIVE item titles.
 * Then 20261207111018's shops_browse (SHO-036: a closed shop is left out, the newest body before this one), then
 * 20261207124247_shops_browse_returns_card_hours_and_cover.sql (SHO-011): the same function also returns the card's
 * cover, hours, category name and group, so an enrolled test account gets the test shop's hours and cover (the real
 * shop_visible_to and the real row policies of shops / shop_photos / shop_hours, with the launch hide on).
 *
 *   node src/test/pglite/shopsBrowseSearch.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsBrowseSearch.pglite.mjs # RED: 20261017061155's body (no p_query)
 *   CARD_MIGRATION=skip node ...                                         # RED: no cover, hours, label or group
 *   MIGRATION_PATH=<planted copy> node ...                               # RED on a planted defect (the newest migration)
 *
 * Stubbed, and said so: tables cut to the columns read; require_feature reads feature_switches; shop_publicly_visible is
 * "not hidden, owner not banned, not a test shop" and seed_hidden_for is "not an enrolled test account" (shop_visible_to
 * itself is the real one, 20261114233422); shop_owner_rating no rows; shop_badges '{}'.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SEARCH = MIG_DIR + "20261112203620_shops_browse_searches_item_titles.sql";
const CARD = process.env.MIGRATION_PATH ?? MIG_DIR + "20261207124247_shops_browse_returns_card_hours_and_cover.sql";
const skipCard = process.env.CARD_MIGRATION === "skip";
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
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND f.audience = 'everyone') THEN
    RAISE EXCEPTION 'feature_off' USING ERRCODE = '42501'; END IF; END $f$;
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, group_slug text, group_label text, label text, position int);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, category text, area_label text,
  pin_lat numeric, pin_lng numeric, paused boolean NOT NULL DEFAULT false, offers_selling boolean NOT NULL DEFAULT true, is_seed boolean NOT NULL DEFAULT false, hidden_at timestamptz, closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, status text, title text);
CREATE TABLE public.banned (id uuid);
CREATE TABLE public.shop_hours (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, weekday smallint, opens_local time, closes_local time);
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
-- The real row policies (20261017061155): the card's old second read went through these.
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_hours ENABLE ROW LEVEL SECURITY;
CREATE POLICY p1 ON public.shops FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.shop_publicly_visible(id));
CREATE POLICY p2 ON public.shop_photos FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id));
CREATE POLICY p3 ON public.shop_hours FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_id));
GRANT SELECT ON public.shops, public.shop_photos, public.shop_hours TO authenticated;
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 0 WHERE false';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$;
INSERT INTO public.feature_switches VALUES ('shops', 'everyone');
INSERT INTO public.shop_categories VALUES ('bakery', 'food', 'Food', 'Bakery', 1), ('woodwork', 'crafts', 'Crafts', 'Woodworking', 2);
`);
await db.exec(fnFrom("20261114233422_shops_test_accounts_see_test_shops.sql", "shop_visible_to"));
if (skip) {
  await db.exec(fnFrom("20261017061155_shops_profiles.sql", "shops_browse"));
  await db.exec(`GRANT EXECUTE ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer) TO authenticated;`);
} else {
  const search = readFileSync(SEARCH, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(search); } catch (e) { err = e.message; }
    check(!err, `search migration applies (run ${k})`, err ?? "");
  }
  // The newest body before SHO-011's: 20261207111018 (SHO-036, a closed shop left out). CREATE OR REPLACE, same shape.
  await db.exec(fnFrom("20261207111018_shops_closed_left_out_for_owner.sql", "shops_browse"));
  if (!skipCard) {
    const card = readFileSync(CARD, "utf8");
    for (let k = 1; k <= 3; k++) {
      let err = null;
      try { await db.exec(card); } catch (e) { err = e.message; }
      check(!err, `card migration applies (run ${k})`, err ?? "");
    }
  }
}
const OWNER = U(1), BANNED = U(2), BUYER = U(3);
const BAKERY = U(10), WOOD = U(11), HIDDEN = U(12), BANNED_SHOP = U(13), FAR = U(14);
await db.exec(`
INSERT INTO public.banned VALUES ('${BANNED}');
INSERT INTO public.shops (id, owner_id, name, category, area_label, pin_lat, pin_lng, hidden_at) VALUES
  ('${BAKERY}', '${OWNER}', 'Sweet Spot', 'bakery', 'Uptown', 29.93, -90.10, NULL),
  ('${WOOD}', '${OWNER}', 'Bayou Boards', 'woodwork', 'Mid-City', 29.97, -90.09, NULL),
  ('${HIDDEN}', '${OWNER}', 'Hidden Ovens', 'bakery', 'Uptown', 29.93, -90.10, now()),
  ('${BANNED_SHOP}', '${BANNED}', 'Banned Bakes', 'bakery', 'Uptown', 29.93, -90.10, NULL),
  ('${FAR}', '${OWNER}', 'Far Pies 100%', 'bakery', 'Shreveport', 32.50, -93.75, NULL);
INSERT INTO public.shop_items (id, shop_id, status, title) VALUES
  ('${U(20)}', '${BAKERY}', 'live', 'King Cake (cream cheese)'),
  ('${U(21)}', '${BAKERY}', 'draft', 'Secret Praline Box'),
  ('${U(22)}', '${WOOD}', 'live', 'Cypress cutting board'),
  ('${U(23)}', '${WOOD}', 'removed', 'Pecan rocking chair'),
  ('${U(24)}', '${HIDDEN}', 'live', 'Hidden king cake'),
  ('${U(25)}', '${BANNED_SHOP}', 'live', 'Banned king cake'),
  ('${U(26)}', '${FAR}', 'live', 'Sweet potato pie');
`);
const browse = async (args, uid = BUYER, role = "authenticated") => {
  await db.exec(`SET request.jwt.claim.sub = '${uid ?? ""}'; SET ROLE ${role};`);
  try {
    const keys = Object.keys(args);
    const sql = `SELECT id, name FROM public.shops_browse(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
    return { rows: (await db.query(sql, keys.map((k) => args[k]))).rows };
  } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE;`); }
};
const ids = (r) => (r.rows ?? []).map((x) => x.id);
const near = { p_lat: 29.95, p_lng: -90.07 };
const same = (r, want) => !r.err && JSON.stringify(ids(r)) === JSON.stringify(want);

let r = await browse({ ...near });
check(same(r, [WOOD, BAKERY, FAR]), "no query: every visible shop, nearest first (unchanged)", JSON.stringify(r));
r = await browse({ ...near, p_query: "king cake" });
check(same(r, [BAKERY]), "a LIVE item's title finds its shop ('king cake')", JSON.stringify(r));
r = await browse({ ...near, p_query: "CYPRESS" });
check(same(r, [WOOD]), "case does not matter ('CYPRESS')", JSON.stringify(r));
r = await browse({ ...near, p_query: "praline" });
check(same(r, []), "a draft item's title finds nothing", JSON.stringify(r));
r = await browse({ ...near, p_query: "rocking" });
check(same(r, []), "a removed item's title finds nothing", JSON.stringify(r));
r = await browse({ ...near, p_query: "sweet" });
check(same(r, [BAKERY, FAR]), "a shop name and an item title both match ('sweet')", JSON.stringify(r));
r = await browse({ ...near, p_query: "woodworking" });
check(same(r, [WOOD]), "the category label matches", JSON.stringify(r));
r = await browse({ ...near, p_query: "mid-city" });
check(same(r, [WOOD]), "the area matches", JSON.stringify(r));
r = await browse({ ...near, p_query: "  uptown   king  " });
check(same(r, [BAKERY]), "words may come from the area and an item title, extra spaces ignored", JSON.stringify(r));
r = await browse({ ...near, p_query: "uptown\tking\n" });
check(same(r, [BAKERY]), "a tab or newline also separates words", JSON.stringify(r));
r = await browse({ ...near, p_query: "king chair" });
check(same(r, []), "every word must match somewhere in the shop", JSON.stringify(r));
r = await browse({ ...near, p_query: "%" });
check(same(r, [FAR]), "% is a plain character, not a wildcard (only 'Far Pies 100%')", JSON.stringify(r));
r = await browse({ ...near, p_query: "_" });
check(same(r, []), "_ is a plain character, not a wildcard", JSON.stringify(r));
r = await browse({ ...near, p_query: "   " });
check(same(r, [WOOD, BAKERY, FAR]), "a blank query is no search", JSON.stringify(r));
r = await browse({ ...near, p_query: "hidden" });
check(same(r, []), "a hidden shop's name or items are never found", JSON.stringify(r));
r = await browse({ ...near, p_query: "banned" });
check(same(r, []), "a banned owner's shop is never found", JSON.stringify(r));
r = await browse({ ...near, p_query: "cake", p_category: "woodwork" });
check(same(r, []), "the query and the category filter both apply", JSON.stringify(r));
r = await browse({ ...near, p_query: "pie", p_limit: 1, p_offset: 0 });
check(same(r, [FAR]), "paging with a query (page 1)", JSON.stringify(r));
r = await browse({ ...near, p_query: "e", p_limit: 1, p_offset: 1 });
check(same(r, [BAKERY]), "paging with a query (offset 1)", JSON.stringify(r));
await db.exec(`UPDATE public.shops SET offers_selling = false WHERE id = '${WOOD}';`);
r = await browse({ ...near, p_query: "cypress" });
check(same(r, []), "a shop that stopped selling is not found by its items' titles (review note 1)", JSON.stringify(r));
r = await browse({ ...near, p_query: "bayou" });
check(same(r, [WOOD]), "but still by its name", JSON.stringify(r));
await db.exec(`UPDATE public.shops SET offers_selling = true, paused = true WHERE id = '${WOOD}';`);
r = await browse({ ...near, p_query: "cypress" });
check(same(r, []), "a paused shop is not found by its items' titles (its page shows none, S044)", JSON.stringify(r));
await db.exec(`UPDATE public.shops SET paused = false WHERE id = '${WOOD}';`);
r = await browse({ ...near, p_query: "cypress" });
check(same(r, [WOOD]), "back to selling and open: found again", JSON.stringify(r));
r = await browse({ ...near, p_query: "king" }, null);
check(!!r.err && /not_authenticated/.test(r.err), "signed out is still refused", JSON.stringify(r));
r = await browse({ ...near, p_query: "king" }, BUYER, "anon");
check(!!r.err && /permission denied/.test(r.err), "anon cannot run it", JSON.stringify(r));
// SHO-011: the card's cover, hours, category name and group come with the row.
const TESTER = U(4), SEED = U(15);
await db.exec(`
INSERT INTO public.test_accounts VALUES ('${TESTER}');
INSERT INTO public.shops (id, owner_id, name, category, area_label, pin_lat, pin_lng, is_seed) VALUES
  ('${SEED}', '${U(5)}', 'TEST Boudin shop', 'bakery', 'Broussard', 30.15, -91.96, true);
INSERT INTO public.shop_photos (id, shop_id, photo_kind, storage_path) VALUES
  ('${U(30)}', '${SEED}', 'cover', '${U(5)}/shops/cover.jpg'),
  ('${U(31)}', '${SEED}', 'logo', '${U(5)}/shops/logo.jpg'),
  ('${U(32)}', '${SEED}', 'gallery', '${U(5)}/shops/gallery.jpg'),
  ('${U(33)}', '${BAKERY}', 'cover', '${OWNER}/shops/bakery.jpg');
INSERT INTO public.shop_hours (shop_id, weekday, opens_local, closes_local) VALUES
  ('${SEED}', 2, '13:00', '17:30'), ('${SEED}', 2, '08:00', '12:00'), ('${SEED}', 1, '09:00', '17:00'),
  ('${BAKERY}', 5, '06:30', '14:00');
`);
const card = async (shop, uid) => {
  await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated;`);
  try {
    return (await db.query(`SELECT logo_path, cover_path, hours, category_label, group_slug FROM public.shops_browse(NULL, NULL) WHERE id = $1`, [shop])).rows[0] ?? null;
  } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE;`); }
};
let c = await card(SEED, TESTER);
check(c && !c.err && c.cover_path === `${U(5)}/shops/cover.jpg` && c.logo_path === `${U(5)}/shops/logo.jpg`, "SHO-011: an enrolled test account gets the test shop's cover", JSON.stringify(c));
check(c && JSON.stringify(c.hours) === JSON.stringify([
  { opens: "09:00", closes: "17:00", weekday: 1 }, { opens: "08:00", closes: "12:00", weekday: 2 }, { opens: "13:00", closes: "17:30", weekday: 2 },
  ]), "SHO-011: and its hours, as HH:MM, in day and opening order", JSON.stringify(c));
check(c && c.category_label === "Bakery" && c.group_slug === "food", "SHO-011: and its category's name and group", JSON.stringify(c));
await db.exec(`SET request.jwt.claim.sub = '${TESTER}'; SET ROLE authenticated;`);
const viaPolicies = (await db.query(`SELECT count(*)::int AS n FROM public.shop_hours WHERE shop_id = '${SEED}'`)).rows[0].n;
await db.exec(`RESET ROLE;`);
check(viaPolicies === 0, "control: the old second read (the tables' own row policies) gives a test account nothing for it", String(viaPolicies));
c = await card(SEED, BUYER);
check(c === null, "a real member still never sees the test shop (nor its hours)", JSON.stringify(c));
c = await card(BAKERY, BUYER);
check(c && c.cover_path === `${OWNER}/shops/bakery.jpg` && c.logo_path === null && c.hours?.length === 1 && c.hours[0].opens === "06:30", "a member gets a real shop's cover and hours", JSON.stringify(c));
c = await card(WOOD, BUYER);
check(c && c.cover_path === null && Array.isArray(c.hours) && c.hours.length === 0 && c.category_label === "Woodworking" && c.group_slug === "crafts", "a shop with neither: no cover and an empty list, never null hours", JSON.stringify(c));
r = await browse({ ...near });
check(same(r, [WOOD, BAKERY, FAR]), "still nearest first with the new columns on", JSON.stringify(r));
// SHO-036 (20261207111018) kept: a closed shop is left out, for its owner too.
await db.exec(`UPDATE public.shops SET closed_at = now() WHERE id = '${WOOD}';`);
r = await browse({ ...near });
check(same(r, [BAKERY, FAR]), "SHO-036 kept: a closed shop is left out", JSON.stringify(r));
r = await browse({ ...near }, OWNER);
check(same(r, [BAKERY, HIDDEN, FAR]), "SHO-036 kept: for its owner too (who still sees their own hidden shop, not the closed one)", JSON.stringify(r));
await db.exec(`UPDATE public.shops SET closed_at = NULL WHERE id = '${WOOD}';`);

await db.exec(`UPDATE public.feature_switches SET audience = 'off';`);
r = await browse({ ...near, p_query: "king" });
check(!!r.err && /feature_off/.test(r.err), "with Shops off it is refused", JSON.stringify(r));
await db.exec(`UPDATE public.feature_switches SET audience = 'everyone';`);
const sigs = (await db.query(`SELECT p.oid::regprocedure::text AS s FROM pg_proc p WHERE p.proname = 'shops_browse'`)).rows.map((x) => x.s);
check(sigs.length === 1 && /integer,text\)$/.test(sigs[0]), "one shops_browse only (the 6-argument form is gone)", JSON.stringify(sigs));
const idx = (await db.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'shop_items_live_title_idx'`)).rows[0]?.indexdef ?? "";
check(/\(shop_id\) INCLUDE \(title\) WHERE \(status = 'live'::text\)/.test(idx), "the partial covering index on live titles exists", idx);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
