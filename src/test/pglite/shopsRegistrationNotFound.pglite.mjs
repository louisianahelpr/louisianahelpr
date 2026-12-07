#!/usr/bin/env node
/**
 * PGlite proof for 20261206172709_shops_registration_not_found_leaves_queue.sql (SHO-037, fix queue 12-03 Q1-27):
 * admin "Not found" on a Secretary of State number takes the row out of shops_admin_paperwork and tells the owner; a
 * re-saved (changed) number brings it back as waiting; "Registered" tells the owner too; a double tap sends one notice;
 * shops_get_shop gives the owner (only) 'sos_status' waiting / registered / not_found.
 *
 *   node src/test/pglite/shopsRegistrationNotFound.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsRegistrationNotFound.pglite.mjs # RED: the row comes straight back
 *
 * World: shopsPaperwork.pglite.mjs's cut-down tables, with 20261110195956 (the paperwork queue) applied once as the
 * prior state and shops_get_shop as 20261204072422 left it. Stubbed, and said so: has_role (two admin ids),
 * require_feature (a switch row), is_caller_banned false, is_test_subject (a table), declutter_notify (stores the row),
 * shop_visible_to true, shop_owner_rating / shop_takes_custom / shop_takes_orders / shop_badges fixed.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE = readFileSync(`${DIR}20261110195956_shops_paperwork_queue.sql`, "utf8");
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261206172709_shops_registration_not_found_leaves_queue.sql`, "utf8");
function cutFn(file, name) {
  const s = readFileSync(DIR + file, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], bodyStart) + tag[1].length)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ADMIN = U(1), OWNER = U(2), MEMBER = U(3), ADMIN_OWNER = U(4);
const SHOP = U(10);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE auth.users (id uuid PRIMARY KEY);
  CREATE TABLE storage.objects (bucket_id text, name text);
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(uuid, public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT $1 IN ('${ADMIN}'::uuid, '${ADMIN_OWNER}'::uuid) $$;
  CREATE TABLE public.switch (on_ boolean);
  INSERT INTO public.switch VALUES (true);
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE plpgsql AS
    $$ BEGIN IF NOT (SELECT on_ FROM public.switch) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF; END $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE TABLE public.test_subjects (user_id uuid PRIMARY KEY);
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $$ SELECT p IS NOT NULL AND EXISTS (SELECT 1 FROM public.test_subjects t WHERE t.user_id = p) $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, idv_status text, is_seed boolean DEFAULT false, license_url text, insurance_url text);
  CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, expiration_date date, document_url text);
  CREATE TABLE public.rental_properties (owner_id uuid, ownership_proof_path text, ownership_status text);
  CREATE TABLE public.maintenance_request_photos (tenant_id uuid, storage_path text);
  CREATE TABLE public.landlord_id_reviews (user_id uuid, images_deleted_at timestamptz, front_path text, back_path text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, area_label text NOT NULL DEFAULT 'Broussard',
    sos_number text, sos_verified_at timestamptz, sos_verified_by uuid, hidden_at timestamptz, hidden_by uuid, hidden_reason text,
    is_seed boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(),
    about text, category text, parishes_served text[], storefront boolean DEFAULT false, pin_lat numeric, pin_lng numeric,
    offers_selling boolean DEFAULT true, offers_quotes boolean DEFAULT false, paused boolean DEFAULT false,
    instagram_url text, facebook_url text, tiktok_url text, created_at timestamptz DEFAULT now());
  CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE plpgsql AS $$
    BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF; RETURN auth.uid(); END $$;
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, title text NOT NULL,
    message text NOT NULL, type text NOT NULL, link text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb, created_at timestamptz DEFAULT now());
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message, type, link) VALUES (p_user, p_title, p_message, p_type, p_link) $$;
  CREATE FUNCTION public.shop_badges(p_shop_id uuid) RETURNS jsonb LANGUAGE sql STABLE AS
    $$ SELECT jsonb_build_object('permit', false, 'registered', s.sos_verified_at IS NOT NULL) FROM public.shops s WHERE s.id = p_shop_id $$;
  CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
  CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
  CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  CREATE FUNCTION public.shop_takes_orders(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
  CREATE TABLE public.shop_follows (shop_id uuid, user_id uuid);
  CREATE TABLE public.shop_hours (shop_id uuid, weekday int, opens_local time, closes_local time);
  CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text, position int);

  INSERT INTO public.profiles (user_id) VALUES ('${ADMIN}'), ('${OWNER}'), ('${MEMBER}'), ('${ADMIN_OWNER}');
  INSERT INTO auth.users SELECT user_id FROM public.profiles;
  INSERT INTO public.shops (id, owner_id, name, sos_number) VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery', 'LA-123456');
`);
await db.exec(BASE);
await db.exec(cutFn("20261204072422_shops_get_shop_takes_orders_via_helper.sql", "shops_get_shop"));
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}

let failed = 0;
const ok = (name, cond, detail = "") => {
  if (cond) console.log(`OK   ${name}`);
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
};
const as = async (uid, fn) => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return await fn(); } finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
};
const tryq = async (sql, params = []) => {
  try { return { rows: (await db.query(sql, params)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; }
};
const queued = async () => ((await as(ADMIN, () => tryq(`SELECT public.shops_admin_paperwork() AS q`))).rows[0]?.q?.registrations ?? [])
  .some((r) => r.shop_id === SHOP);
const check = (found) => as(ADMIN, () => tryq(`SELECT public.shops_admin_check_registration($1, $2) AS v`, [SHOP, found]));
const notices = async (title) => (await tryq(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = $1 AND title = $2`, [OWNER, title])).rows[0].n;
const status = async (uid) => (await as(uid, () => tryq(`SELECT public.shops_get_shop($1) AS s`, [SHOP]))).rows[0]?.s?.sos_status;
const NOT_FOUND = "We couldn't find your business number";

ok("a new number waits in the queue", await queued());
ok("the owner reads 'waiting'", (await status(OWNER)) === "waiting", String(await status(OWNER)));
ok("another member reads no status", (await status(MEMBER)) == null);

const nf = await check(false);
ok("Not found runs", !nf.err && nf.rows[0]?.v === false, nf.err ?? "");
ok("SHO-037 Not found takes the row out of the queue", !(await queued()));
ok("SHO-037 the owner is told the number was not found", (await notices(NOT_FOUND)) === 1);
const n1 = (await tryq(`SELECT message, link FROM public.notifications WHERE title = $1`, [NOT_FOUND])).rows[0];
ok("the notice says to check it on My shop and links there", /Check it on My shop\./.test(n1?.message ?? "") && n1?.link === "/shops/mine", JSON.stringify(n1));
ok("the owner reads 'not_found'", (await status(OWNER)) === "not_found", String(await status(OWNER)));
ok("no badge", (await tryq(`SELECT sos_verified_at FROM public.shops WHERE id = $1`, [SHOP])).rows[0].sos_verified_at === null);
await check(false);
ok("a second Not found sends no second notice", (await notices(NOT_FOUND)) === 1);

await db.exec(`UPDATE public.shops SET sos_number = 'LA-654321' WHERE id = '${SHOP}'`);
ok("a changed number goes back in the queue", await queued());
ok("and the owner reads 'waiting' again", (await status(OWNER)) === "waiting", String(await status(OWNER)));
await db.exec(`UPDATE public.shops SET updated_at = now() WHERE id = '${SHOP}'`);
ok("a save that keeps the number keeps the queue state", await queued());

const reg = await check(true);
ok("Registered runs", !reg.err && reg.rows[0]?.v === true, reg.err ?? "");
ok("Registered leaves the queue", !(await queued()));
ok("SHO-037 the owner is told the shop shows Registered business", (await notices("Registered business")) === 1);
ok("the owner reads 'registered'", (await status(OWNER)) === "registered", String(await status(OWNER)));
const badge = (await tryq(`SELECT public.shop_badges($1) AS b`, [SHOP])).rows[0].b;
ok("the badge shows", badge.registered === true);

const member = await as(MEMBER, () => tryq(`SELECT public.shops_admin_check_registration($1, false) AS v`, [SHOP]));
ok("a member is still refused", /not_admin/.test(member.err ?? ""), member.err ?? "ran");
await db.exec(`SET ROLE authenticated`);
const col = await tryq(`SELECT sos_check_result FROM public.shops`);
await db.exec(`RESET ROLE`);
ok("members cannot read the check columns", /permission denied/.test(col.err ?? ""), col.err ?? "read");

console.log(failed ? `\n${failed} FAIL` : "\nALL OK");
process.exit(failed ? 1 : 0);
