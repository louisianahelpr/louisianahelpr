#!/usr/bin/env node
/**
 * PGlite proof for 20261221210850 (SHO-047): a member who views a shop never gets its owner's user id, not from the
 * page's two reads, not from a photo path, not from the REST tables. The owner still reads their own.
 *   node src/test/pglite/sho047ShopOwnerIdPrivate.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho047ShopOwnerIdPrivate.pglite.mjs # red
 * Stubbed, and said so: tables cut to the columns read, require_feature, shop_visible_to, are_users_blocked, the badge
 * and rating helpers, storage.objects with a foldername like Supabase's. The functions, grants and policies are the
 * migrations' own text.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const U = (n) => `5a0b0047-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const policyFrom = (file, name) => {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.indexOf(`CREATE POLICY "${name}"`);
  return t.slice(s, t.indexOf(";", s) + 1);
};
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO authenticated;
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  CREATE TABLE storage.objects (bucket_id text, name text);
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT SELECT, DELETE ON storage.objects TO authenticated;
  CREATE POLICY read_all ON storage.objects FOR SELECT TO authenticated USING (true);
  CREATE TABLE public.sw (off boolean); INSERT INTO public.sw VALUES (false);
  CREATE TABLE public.feature_switches (key text, audience text); INSERT INTO public.feature_switches VALUES ('shops', 'everyone');
  CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN
    IF (SELECT off FROM public.sw) THEN RAISE EXCEPTION 'feature_disabled'; END IF; END $$;
  CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  CREATE FUNCTION public.shop_owner_in_good_standing(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
  CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
  CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
  CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  CREATE FUNCTION public.shop_takes_orders(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
  CREATE TABLE public.shop_categories (slug text, label text); INSERT INTO public.shop_categories VALUES ('bakery', 'Bakery');
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, about text, category text, parishes_served text[] DEFAULT '{}',
    area_label text, storefront boolean, pin_lat numeric, pin_lng numeric, offers_selling boolean DEFAULT true, offers_quotes boolean,
    paused boolean DEFAULT false, sos_number text, sos_verified_at timestamptz, sos_check_result text, hidden_at timestamptz, hidden_reason text,
    instagram_url text, facebook_url text, tiktok_url text, closed_at timestamptz, is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now());
  CREATE FUNCTION public.shop_visible_to(p uuid, v uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.shops WHERE id = p) $$;
  CREATE TABLE public.shop_follows (user_id uuid, shop_id uuid);
  CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time, closes_local time);
  CREATE TABLE public.shop_photos (id uuid PRIMARY KEY, shop_id uuid, photo_kind text, storage_path text, position int DEFAULT 0, created_at timestamptz DEFAULT now());
  CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, kind text, subtype text, status text, title text, description text,
    price_cents int, lead_time_days int, stock_count int, at_buyer boolean, live_at timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.shop_item_photos (id uuid PRIMARY KEY, item_id uuid, storage_path text, position int DEFAULT 0, created_at timestamptz DEFAULT now());
  -- As they stand before this migration: column grants with owner_id on two tables, whole-table SELECT on the photos.
  GRANT SELECT (id, owner_id, name) ON public.shops TO authenticated;
  GRANT SELECT (id, shop_id, owner_id, title) ON public.shop_items TO authenticated;
  GRANT SELECT ON public.shop_photos, public.shop_item_photos TO authenticated;
  ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
  CREATE POLICY s ON public.shops FOR SELECT TO authenticated USING (owner_id = auth.uid() OR hidden_at IS NULL);
  CREATE TABLE public.rentals_photo_serve_keys (id smallint PRIMARY KEY, secret bytea);
  INSERT INTO public.rentals_photo_serve_keys VALUES (1, decode(repeat('ab', 32), 'hex'));
`);
await db.exec(fnFrom("20261019071203_rentals_listing_photos_private.sql", "rentals_photo_sig"));
await db.exec(fnFrom("20261209083627_shops_browse_photo_refs.sql", "shops_browse_photo_ref"));
await db.exec(fnFrom("20261209083627_shops_browse_photo_refs.sql", "shops_browse_photo_path"));
await db.exec(fnFrom("20261216121000_shops_blocked_reads_as_not_found.sql", "shops_get_shop"));
await db.exec(fnFrom("20261216121000_shops_blocked_reads_as_not_found.sql", "shops_shop_items"));
await db.exec(policyFrom("20261017061155_shops_profiles.sql", "Owners delete own unattached shop photos"));
await db.exec(policyFrom("20261017061157_shops_items.sql", "Owners delete own unattached shop item photos"));
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261221210850_sho047_shop_owner_id_stays_private.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const OWNER = U(1), BUYER = U(2), SHOP = U(10), ITEM = U(20), COVER = U(30), PHOTO = U(31);
await db.exec(`
  INSERT INTO public.shops (id, owner_id, name, category) VALUES ('${SHOP}', '${OWNER}', 'Bakes', 'bakery');
  INSERT INTO public.shop_photos (id, shop_id, photo_kind, storage_path) VALUES ('${COVER}', '${SHOP}', 'cover', '${OWNER}/shops/c.jpg');
  INSERT INTO public.shop_items (id, shop_id, owner_id, kind, status, title, live_at) VALUES ('${ITEM}', '${SHOP}', '${OWNER}', 'made', 'live', 'Pie', now());
  INSERT INTO public.shop_item_photos (id, item_id, storage_path) VALUES ('${PHOTO}', '${ITEM}', '${OWNER}/shop-items/p.jpg');
  INSERT INTO storage.objects VALUES ('job-photos', '${OWNER}/shops/c.jpg'), ('job-photos', '${OWNER}/shops/old.jpg'),
    ('job-photos', '${OWNER}/shop-items/p.jpg'), ('job-photos', '${OWNER}/shop-items/old.jpg'), ('job-photos', '${BUYER}/shops/x.jpg');
`);
let bad = 0;
const check = (ok, name, detail = "") => { console.log(ok ? "OK  " : "FAIL", name, ok ? "" : detail); if (!ok) bad++; };
const as = async (uid, role, sql, args = []) => {
  await db.exec(`SELECT set_config('t.uid', '${uid}', false); SET ROLE ${role};`);
  try { return { rows: (await db.query(sql, args)).rows }; } catch (e) { return { rows: [], err: e.message }; } finally { await db.exec("RESET ROLE"); }
};
const v = async (uid, call, args) => { const r = await as(uid, "authenticated", `SELECT ${call} AS v`, args); return r.err ? { err: r.err } : r.rows[0].v; };
const pathOf = async (ref) => (await as("", "service_role", `SELECT public.shops_browse_photo_path($1) AS v`, [ref])).rows[0]?.v;

const page = await v(BUYER, "public.shops_get_shop($1)", [SHOP]);
const items = await v(BUYER, "public.shops_shop_items($1)", [SHOP]);
check(page?.name === "Bakes" && page.owner_id === null && !JSON.stringify(page).includes(OWNER), "a buyer's shop page has no owner id anywhere", JSON.stringify(page));
check(items?.[0]?.title === "Pie" && !JSON.stringify(items).includes(OWNER), "a buyer's item list has no owner id anywhere", JSON.stringify(items));
const cover = page?.photos?.[0]?.photo_ref, itemRef = items?.[0]?.photos?.[0]?.photo_ref;
check(await pathOf(cover) === `${OWNER}/shops/c.jpg`, "the cover's ref serves the cover");
check(await pathOf(itemRef) === `${OWNER}/shop-items/p.jpg`, "the item photo's ref serves the item photo");
const [, exp, sig] = (itemRef ?? "..").split(".");
check(!!itemRef && await pathOf(`${COVER}.${exp}.${sig}`) === null, "an item ref's signature serves no other photo");
await db.exec(`UPDATE public.shop_items SET status = 'draft'`);
check(!!itemRef && await pathOf(itemRef) === null, "an item that is no longer live stops serving");
await db.exec(`UPDATE public.shop_items SET status = 'live'; UPDATE public.shops SET hidden_at = now()`);
check(!!itemRef && await pathOf(itemRef) === null, "a hidden shop's item photo stops serving");
await db.exec(`UPDATE public.shops SET hidden_at = NULL`);

const own = await v(OWNER, "public.shops_get_shop($1)", [SHOP]);
const ownItems = await v(OWNER, "public.shops_shop_items($1)", [SHOP]);
check(own?.owner_id === OWNER && own.photos[0].storage_path === `${OWNER}/shops/c.jpg`, "the owner still reads their own id and path", JSON.stringify(own));
check(ownItems?.[0]?.photos[0].storage_path === `${OWNER}/shop-items/p.jpg`, "and their item photos' paths", JSON.stringify(ownItems));

for (const [table, column] of [["shops", "owner_id"], ["shop_items", "owner_id"], ["shop_photos", "storage_path"], ["shop_item_photos", "storage_path"]]) {
  const r = await as(BUYER, "authenticated", `SELECT ${column} FROM public.${table}`);
  check(/permission denied/.test(r.err ?? ""), `a member can't read ${table}.${column}`, JSON.stringify(r));
}
check((await as(BUYER, "authenticated", "SELECT id, name FROM public.shops")).rows.length === 1, "the shops row is still readable (Following names it)");
check((await as(BUYER, "authenticated", "SELECT id, shop_id, position FROM public.shop_photos")).rows.length === 1, "and a photo's other columns");

await db.exec("UPDATE public.sw SET off = true");
check(await v(OWNER, "public.shops_own_shop_id()") === SHOP, "with Shops switched off the owner still finds their shop");
check(await v(BUYER, "public.shops_own_shop_id()") === null, "and a member with no shop finds none");
await db.exec("UPDATE public.sw SET off = false; UPDATE public.shops SET closed_at = now()");
check(await v(OWNER, "public.shops_own_shop_id()") === null, "a closed shop is no shop");

const del = await as(OWNER, "authenticated", "DELETE FROM storage.objects RETURNING name");
check(JSON.stringify(del.rows.map((r) => r.name).sort()) === JSON.stringify([`${OWNER}/shop-items/old.jpg`, `${OWNER}/shops/old.jpg`]),
  "the owner can still delete only their own unattached files", JSON.stringify(del));
check(await v(BUYER, "public.shops_photo_file_attached($1)", [`${OWNER}/shops/c.jpg`]) === null, "the attached check says nothing about another member's file");
const anon = await as("", "anon", "SELECT public.shops_own_shop_id()");
check(/permission denied/.test(anon.err ?? ""), "a signed-out caller can run none of it", JSON.stringify(anon));

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
