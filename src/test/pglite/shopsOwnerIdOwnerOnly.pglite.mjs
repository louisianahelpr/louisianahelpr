#!/usr/bin/env node
/**
 * PGlite proof for 20261209084126_shops_owner_id_to_owner_only.sql (SHO-047, fix queue 12-03 Q1-08).
 *
 *   node src/test/pglite/shopsOwnerIdOwnerOnly.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsOwnerIdOwnerOnly.pglite.mjs # RED: the definitions and grants before it
 *   PHOTO_MIGRATION=skip node src/test/pglite/shopsOwnerIdOwnerOnly.pglite.mjs # RED: a paused shop's photos 404
 *
 * A member who is not the owner reads a shop (shops_get_shop), its items (shops_shop_items), its Browse card
 * (shops_browse) and the four tables by REST, all as the authenticated role, and nothing they get carries the owner's
 * user id: no owner_id, no pin, no storage path (a path starts with the owner's user id). They still get the photo
 * ids the page shows through the shop-photo function, and their REST reads of the columns they need still work. The
 * owner still gets all of it, finds their own open shop with shops_own_open_shop_id (the REST read that filtered on
 * owner_id), and still sees each of their attached photos (the storage delete policies read shop_photos and
 * shop_item_photos for the caller's own files).
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature, shop_visible_to,
 * shop_publicly_visible, shop_takes_custom, shop_takes_orders, shop_owner_rating and shop_badges are fixed stubs. The
 * grants and row policies before it are the real statements (20261017061155, 20261017061157 and the later column
 * grants), restated here; the "before" definitions are read out of the migrations that last defined them.
 *
 * The photo lookup (20261209084500_shops_member_photos_while_paused.sql): the shop-photo function serves a member's
 * photos by id through shops_public_photo_path. Here shop_state_ok, shop_link_visible and shops_public_photo_path are
 * the REAL definitions (read from the migrations that last defined them, then this one); only
 * seed_jobs_hidden_publicly and shop_owner_in_good_standing are stubs driven by test settings. A paused shop's logo and
 * live item photo still resolve; a hidden, closed or poor-standing shop's do not; shop_link_visible (the signed-out
 * link page) still refuses a paused shop.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261209084126_shops_owner_id_to_owner_only.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const PHOTO_MIG = MIG_DIR + "20261209084500_shops_member_photos_while_paused.sql";
const photoSkip = skip || process.env.PHOTO_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0d-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2), SHOP = U(10), ITEM = U(20), LOGO = U(30), COVER = U(31), IPH = U(40);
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
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL UNIQUE, name text, about text DEFAULT '',
  category text DEFAULT 'bakery', parishes_served text[] DEFAULT '{}', area_label text DEFAULT 'Broussard',
  storefront boolean DEFAULT false, pin_lat numeric, pin_lng numeric, offers_selling boolean DEFAULT true,
  offers_quotes boolean DEFAULT false, paused boolean NOT NULL DEFAULT false, hidden_at timestamptz, hidden_reason text,
  is_seed boolean NOT NULL DEFAULT false, sos_number text, sos_verified_at timestamptz, sos_check_result text,
  instagram_url text, facebook_url text, tiktok_url text, closed_at timestamptz, daily_order_cap int,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, label text, group_slug text);
INSERT INTO public.shop_categories VALUES ('bakery', 'Bakery', 'food');
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time, closes_local time);
CREATE TABLE public.shop_follows (shop_id uuid, user_id uuid);
CREATE TABLE public.shop_photos (id uuid PRIMARY KEY, shop_id uuid REFERENCES public.shops(id), owner_id uuid NOT NULL,
  photo_kind text, storage_path text NOT NULL, position smallint DEFAULT 0, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid REFERENCES public.shops(id), owner_id uuid NOT NULL,
  kind text DEFAULT 'baked_goods', subtype text DEFAULT 'cake', status text DEFAULT 'live', title text DEFAULT 'King cake',
  description text DEFAULT '', price_cents int DEFAULT 2500, lead_time_days int DEFAULT 1, stock_count int,
  at_buyer boolean DEFAULT false, is_seed boolean DEFAULT false, live_at timestamptz DEFAULT now(),
  submitted_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_photos (id uuid PRIMARY KEY, item_id uuid REFERENCES public.shop_items(id),
  owner_id uuid NOT NULL, storage_path text NOT NULL, position smallint DEFAULT 0, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_publicly_visible(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS 'SELECT true';
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_takes_orders(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '[]'::jsonb $f$;
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text NOT NULL);
INSERT INTO public.feature_switches VALUES ('shops', 'testers');
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT coalesce(nullif(current_setting('test.seeds_hidden', true), ''), 'true')::boolean $f$;
CREATE FUNCTION public.shop_owner_in_good_standing(uuid) RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT $1::text <> coalesce(current_setting('test.bad_owner', true), '') $f$;

-- The grants and row policies before it (20261017061155:253-270, :294-300; 20261017061157:144, :183-199, :249-255;
-- the later single-column grants on shops), restated.
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shops FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, owner_id, name, about, category, parishes_served, area_label, storefront, pin_lat, pin_lng,
              offers_selling, offers_quotes, paused, hidden_at, is_seed, created_at, updated_at)
  ON TABLE public.shops TO authenticated;
GRANT SELECT (daily_order_cap, closed_at) ON TABLE public.shops TO authenticated;
CREATE POLICY "shops: owner or switched-on members read visible" ON public.shops
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()) OR public.shop_publicly_visible(id));
GRANT SELECT ON TABLE public.shop_categories, public.shop_hours, public.shop_follows TO authenticated;
ALTER TABLE public.shop_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.shop_photos TO authenticated;
CREATE POLICY "shop photos: readable with their shop" ON public.shop_photos
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_photos.shop_id));
ALTER TABLE public.shop_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_items FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, shop_id, owner_id, kind, subtype, status, title, description, price_cents, lead_time_days,
              stock_count, is_seed, created_at, updated_at, submitted_at, live_at)
  ON TABLE public.shop_items TO authenticated;
CREATE POLICY "shop items: owner or switched-on members read live" ON public.shop_items
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid())
         OR (status = 'live' AND public.shop_publicly_visible(shop_id)
             AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = shop_items.shop_id AND s.offers_selling)));
ALTER TABLE public.shop_item_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_item_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.shop_item_photos TO authenticated;
CREATE POLICY "shop item photos: readable with their item" ON public.shop_item_photos
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.shop_items i WHERE i.id = shop_item_photos.item_id));

INSERT INTO public.shops (id, owner_id, name, pin_lat, pin_lng, daily_order_cap)
  VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes', 30.1534, -91.9612, 5);
INSERT INTO public.shop_photos (id, shop_id, owner_id, photo_kind, storage_path) VALUES
  ('${LOGO}', '${SHOP}', '${OWNER}', 'logo', '${OWNER}/shops/logo.jpg'),
  ('${COVER}', '${SHOP}', '${OWNER}', 'cover', '${OWNER}/shops/cover.jpg');
INSERT INTO public.shop_items (id, shop_id, owner_id) VALUES ('${ITEM}', '${SHOP}', '${OWNER}');
INSERT INTO public.shop_item_photos (id, item_id, owner_id, storage_path)
  VALUES ('${IPH}', '${ITEM}', '${OWNER}', '${OWNER}/shop-items/${ITEM}/a.jpg');
`);
// The definitions before this migration (the newest CREATE of each before it), with their grants.
await db.exec(fnFrom("20261207111018_shops_closed_left_out_for_owner.sql", "shops_get_shop"));
await db.exec(fnFrom("20261207114756_shops_service_at_buyer_every_service.sql", "shops_shop_items"));
await db.exec(fnFrom("20261207124247_shops_browse_returns_card_hours_and_cover.sql", "shops_browse"));
await db.exec(`
REVOKE ALL ON FUNCTION public.shops_get_shop(uuid), public.shops_shop_items(uuid),
  public.shops_browse(numeric, numeric, text, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid), public.shops_shop_items(uuid),
  public.shops_browse(numeric, numeric, text, text, integer, integer, text) TO authenticated;
`);
const ownerBefore = await (async () => {
  await db.exec(`SELECT set_config('test.uid', '${OWNER}', false)`);
  return (await db.query(`SELECT public.shops_get_shop('${SHOP}') AS s`)).rows[0].s;
})();
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}

/** Runs `sql` as the authenticated role for `uid` (as PostgREST does); an error comes back as { error }. */
async function as(uid, sql) {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  await db.exec("SET ROLE authenticated");
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; } finally { await db.exec("RESET ROLE"); }
}
const one = async (uid, sql) => { const r = await as(uid, sql); return r.error ? r : r.rows[0]?.v; };
const leaks = (v) => JSON.stringify(v ?? null).includes(OWNER);

try {
  // --- the RPCs, as a member who is not the owner ---
  const shop = await one(BUYER, `SELECT public.shops_get_shop('${SHOP}') AS v`);
  check(shop && !shop.error && shop.name === "Bayou Bakes", "SHO-047 a member still opens the shop", JSON.stringify(shop));
  check(!leaks(shop), "SHO-047 shops_get_shop to a member carries no owner user id (owner_id, photo paths)", JSON.stringify(shop));
  check(shop?.owner_id == null && shop?.pin_lat == null && shop?.pin_lng == null,
    "SHO-047 shops_get_shop to a member: no owner_id and no exact pin", `${shop?.owner_id} ${shop?.pin_lat}`);
  const ids = (shop?.photos ?? []).map((p) => p.id).sort();
  check(ids.join() === [COVER, LOGO].sort().join() && (shop?.photos ?? []).every((p) => !("storage_path" in p) && p.kind),
    "SHO-047 a member gets each shop photo by id and kind, with no storage_path", JSON.stringify(shop?.photos));
  check(shop?.mine === false, "a member's read still says mine = false");

  const items = await one(BUYER, `SELECT public.shops_shop_items('${SHOP}') AS v`);
  check(Array.isArray(items) && items.length === 1 && items[0].photos?.[0]?.id === IPH,
    "SHO-047 a member still gets the live item and its photo id", JSON.stringify(items));
  check(!leaks(items), "SHO-047 shops_shop_items to a member carries no owner user id", JSON.stringify(items));

  const cards = await as(BUYER, `SELECT * FROM public.shops_browse(30.1, -91.9)`);
  const card = cards.rows?.[0];
  check(card && !leaks(cards.rows), "SHO-047 shops_browse to a member carries no owner user id", JSON.stringify(cards));
  check(card?.logo_id === LOGO && card?.cover_id === COVER && card?.logo_path == null && card?.cover_path == null,
    "SHO-047 a member's Browse card carries logo_id and cover_id, no paths", JSON.stringify(card));

  // --- REST, as a member who is not the owner ---
  for (const col of ["owner_id", "pin_lat", "pin_lng"]) {
    const r = await as(BUYER, `SELECT ${col} FROM public.shops`);
    check(/permission denied/.test(r.error ?? ""), `SHO-047 a member cannot select shops.${col} by REST`, JSON.stringify(r));
  }
  const filter = await as(BUYER, `SELECT id FROM public.shops WHERE owner_id = '${OWNER}'`);
  check(/permission denied/.test(filter.error ?? ""), "SHO-047 a member cannot filter shops by owner_id either", JSON.stringify(filter));
  const itemOwner = await as(BUYER, `SELECT owner_id FROM public.shop_items`);
  check(/permission denied/.test(itemOwner.error ?? ""), "SHO-047 a member cannot select shop_items.owner_id", JSON.stringify(itemOwner));
  const photosRest = await as(BUYER, `SELECT * FROM public.shop_photos`);
  const itemPhotosRest = await as(BUYER, `SELECT * FROM public.shop_item_photos`);
  check(photosRest.rows?.length === 0 && itemPhotosRest.rows?.length === 0,
    "SHO-047 a member reads no one else's shop_photos / shop_item_photos rows (owner_id, storage_path)",
    JSON.stringify([photosRest, itemPhotosRest]));
  // The REST reads the app still makes (items.ts, orders.ts, handover.ts, delivery.ts: one setting by id).
  const setting = await as(BUYER, `SELECT id, name, daily_order_cap, offers_selling, paused FROM public.shops WHERE id = '${SHOP}'`);
  check(setting.rows?.length === 1 && setting.rows[0].daily_order_cap === 5, "a member still reads a shop's settings by id", JSON.stringify(setting));
  const liveItem = await as(BUYER, `SELECT id, title, status FROM public.shop_items WHERE shop_id = '${SHOP}'`);
  check(liveItem.rows?.length === 1, "a member still reads a live item's public columns", JSON.stringify(liveItem));
  check((await one(BUYER, `SELECT public.shops_own_open_shop_id() AS v`)) == null, "shops_own_open_shop_id: NULL for a member with no shop");

  // --- the owner ---
  const mine = await one(OWNER, `SELECT public.shops_get_shop('${SHOP}') AS v`);
  check(mine?.owner_id === OWNER && Number(mine?.pin_lat) === 30.1534
    && (mine?.photos ?? []).every((p) => p.storage_path?.startsWith(`${OWNER}/shops/`)),
    "the owner still gets owner_id, the exact pin and each photo's storage_path", JSON.stringify(mine));
  const missing = Object.keys(ownerBefore).filter((k) => !(k in (mine ?? {})));
  check(missing.length === 0, "every field the definition before it returned to the owner is still returned", missing.join(","));
  const myItems = await one(OWNER, `SELECT public.shops_shop_items('${SHOP}') AS v`);
  check(myItems?.[0]?.photos?.[0]?.storage_path === `${OWNER}/shop-items/${ITEM}/a.jpg`, "the owner still gets item photo paths", JSON.stringify(myItems));
  const myCard = (await as(OWNER, `SELECT * FROM public.shops_browse(30.1, -91.9)`)).rows?.[0];
  check(myCard?.logo_path === `${OWNER}/shops/logo.jpg` && myCard?.cover_path === `${OWNER}/shops/cover.jpg` && myCard?.logo_id === LOGO,
    "the owner's own Browse card still carries its paths and ids", JSON.stringify(myCard));
  check((await one(OWNER, `SELECT public.shops_own_open_shop_id() AS v`)) === SHOP, "shops_own_open_shop_id: the owner's open shop");
  const ownRow = await as(OWNER, `SELECT id FROM public.shops WHERE id = '${SHOP}'`);
  check(ownRow.rows?.length === 1, "the owner still reads their own shop row by id (the row policy names owner_id)", JSON.stringify(ownRow));
  const ownPhotos = await as(OWNER, `SELECT id, storage_path FROM public.shop_photos`);
  const ownItemPhotos = await as(OWNER, `SELECT id, storage_path FROM public.shop_item_photos`);
  check(ownPhotos.rows?.length === 2 && ownItemPhotos.rows?.length === 1, "the owner still reads their own photo rows",
    JSON.stringify([ownPhotos, ownItemPhotos]));
  // The storage delete policy's test for "attached" (20261017061155:315), as the owner: still true for an attached photo.
  const attached = await one(OWNER, `SELECT EXISTS (SELECT 1 FROM public.shop_photos p WHERE p.storage_path = '${OWNER}/shops/logo.jpg') AS v`);
  check(attached === true, "the owner-folder delete policy still sees an attached photo as attached", JSON.stringify(attached));
  await db.exec(`UPDATE public.shops SET closed_at = now() WHERE id = '${SHOP}'`);
  check((await one(OWNER, `SELECT public.shops_own_open_shop_id() AS v`)) == null, "shops_own_open_shop_id: NULL once the shop is closed (SHO-036)");

  const acl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'shops_own_open_shop_id'`)).rows[0]?.a ?? "";
  check(!/anon=/.test(acl) && /authenticated=X/.test(acl), "grants: authenticated may run shops_own_open_shop_id, anon may not", acl);
  const anon = await (async () => {
    await db.exec("SET ROLE anon");
    try { await db.query(`SELECT public.shops_own_open_shop_id()`); return "ran"; } catch (e) { return e.message; } finally { await db.exec("RESET ROLE"); }
  })();
  check(/permission denied/.test(anon), "anon cannot run shops_own_open_shop_id", anon);
} catch (e) { check(false, `threw: ${e.message}`); }

// --- the photo lookup the shop-photo function asks (SHO-047 follow-up) ---
try {
  await db.exec(fnFrom("20261207103734_shops_close_keeps_reviews.sql", "shop_state_ok"));
  await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shop_link_visible"));
  await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shops_public_photo_path"));
  await db.exec(`
REVOKE ALL ON FUNCTION public.shops_public_photo_path(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_public_photo_path(uuid, text) TO service_role;`);
  if (!photoSkip) {
    const mig = readFileSync(PHOTO_MIG, "utf8");
    for (let k = 1; k <= 3; k++) await db.exec(mig);
  }
  const P = { OWNER2: U(3), SHOP2: U(11), ITEM2: U(21), LOGO2: U(32), IPH2: U(41) };
  await db.exec(`
UPDATE public.shops SET closed_at = NULL, paused = false WHERE id = '${SHOP}';
INSERT INTO public.shops (id, owner_id, name, is_seed) VALUES ('${P.SHOP2}', '${P.OWNER2}', 'Test Pralines', true);
INSERT INTO public.shop_photos (id, shop_id, owner_id, photo_kind, storage_path)
  VALUES ('${P.LOGO2}', '${P.SHOP2}', '${P.OWNER2}', 'logo', '${P.OWNER2}/shops/logo.jpg');
INSERT INTO public.shop_items (id, shop_id, owner_id) VALUES ('${P.ITEM2}', '${P.SHOP2}', '${P.OWNER2}');
INSERT INTO public.shop_item_photos (id, item_id, owner_id, storage_path)
  VALUES ('${P.IPH2}', '${P.ITEM2}', '${P.OWNER2}', '${P.OWNER2}/shop-items/${P.ITEM2}/a.jpg');`);
  const path = async (id, kind) =>
    (await db.query(`SELECT public.shops_public_photo_path('${id}', '${kind}') AS v`)).rows[0].v;
  const set = (sql) => db.exec(sql);
  const logoPath = `${OWNER}/shops/logo.jpg`, itemPath = `${OWNER}/shop-items/${ITEM}/a.jpg`;

  check(await path(LOGO, "shop") === logoPath && await path(IPH, "item") === itemPath,
    "SHO-047 an open shop's logo and live item photo resolve by id");
  await set(`UPDATE public.shops SET paused = true WHERE id = '${SHOP}'`);
  const pausedLogo = await path(LOGO, "shop"), pausedCover = await path(COVER, "shop"), pausedItem = await path(IPH, "item");
  check(pausedLogo === logoPath && pausedCover === `${OWNER}/shops/cover.jpg`,
    "SHO-047 a PAUSED shop's logo and cover still resolve (members still see the shop)", `${pausedLogo} ${pausedCover}`);
  check(pausedItem === itemPath, "SHO-047 a PAUSED shop's live item photo still resolves", String(pausedItem));
  const linkPaused = (await db.query(`SELECT public.shop_link_visible('${SHOP}') AS v`)).rows[0].v;
  check(linkPaused === false, "shop_link_visible still refuses a paused shop (the signed-out link page is unchanged)", String(linkPaused));

  await set(`UPDATE public.shop_items SET status = 'paused' WHERE id = '${ITEM}'`);
  check(await path(IPH, "item") == null, "an item that is not live: its photo is NULL");
  await set(`UPDATE public.shop_items SET status = 'live' WHERE id = '${ITEM}'; UPDATE public.shops SET offers_selling = false WHERE id = '${SHOP}'`);
  check(await path(IPH, "item") == null, "a shop that stopped selling: its item photo is NULL");
  await set(`UPDATE public.shops SET offers_selling = true, hidden_at = now() WHERE id = '${SHOP}'`);
  check(await path(LOGO, "shop") == null && await path(IPH, "item") == null, "SHO-047 a HIDDEN shop's photo ids resolve to NULL");
  await set(`UPDATE public.shops SET hidden_at = NULL, closed_at = now() WHERE id = '${SHOP}'`);
  check(await path(LOGO, "shop") == null && await path(IPH, "item") == null, "SHO-047 a CLOSED shop's photo ids resolve to NULL");
  await set(`UPDATE public.shops SET closed_at = NULL WHERE id = '${SHOP}'; SELECT set_config('test.bad_owner', '${OWNER}', false)`);
  check(await path(LOGO, "shop") == null && await path(IPH, "item") == null,
    "SHO-047 a shop whose owner is in poor standing: its photo ids resolve to NULL");
  await set(`SELECT set_config('test.bad_owner', '', false); UPDATE public.feature_switches SET audience = 'off' WHERE key = 'shops'`);
  check(await path(LOGO, "shop") == null && await path(IPH, "item") == null, "Shops switched off for everyone: NULL");
  await set(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'shops'`);
  check(await path(LOGO, "shop") === logoPath, "Shops open to everyone: a paused shop's logo resolves");
  check(await path(LOGO, "item") == null && await path(IPH, "shop") == null && await path(LOGO, "nope") == null,
    "a photo id asked as the wrong kind is NULL");

  // Test shops: the ids reach only test accounts, so a test shop's photos are served by id while seeds are hidden.
  check(await path(P.LOGO2, "shop") === `${P.OWNER2}/shops/logo.jpg` && await path(P.IPH2, "item") === `${P.OWNER2}/shop-items/${P.ITEM2}/a.jpg`,
    "SHO-047 a test shop's logo and item photo resolve by id while seed data is hidden");
  await set(`UPDATE public.shops SET hidden_at = now() WHERE id = '${P.SHOP2}'`);
  check(await path(P.LOGO2, "shop") == null && await path(P.IPH2, "item") == null, "a HIDDEN test shop's photo ids are NULL");
  await set(`UPDATE public.shops SET hidden_at = NULL, closed_at = now() WHERE id = '${P.SHOP2}'`);
  check(await path(P.LOGO2, "shop") == null, "a CLOSED test shop's photo ids are NULL");
  await set(`UPDATE public.shops SET closed_at = NULL WHERE id = '${P.SHOP2}'; SELECT set_config('test.bad_owner', '${P.OWNER2}', false)`);
  check(await path(P.LOGO2, "shop") == null, "a test shop whose owner is in poor standing: NULL");
  await set(`SELECT set_config('test.bad_owner', '', false)`);

  const pacl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'shops_public_photo_path'`)).rows[0]?.a ?? "";
  check(/service_role=X/.test(pacl) && !/(^|[{,])(anon|authenticated)=/.test(pacl) && !/(^|[{,])=X/.test(pacl),
    "grants: shops_public_photo_path is service_role only", pacl);
} catch (e) { check(false, `photo lookup threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
