#!/usr/bin/env node
/**
 * PGlite proof for SHO-120: 20261221210902_shops_take_down_and_list_again.sql, applied 3x.
 *   Taking a listed item down keeps its photos; the owner sees it and lists it again as a draft whose statements and
 *   approval start over; a draft is still deleted; nobody else sees, counts or relists it.
 *
 *   node src/test/pglite/shopsTakeDownListAgain.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/shopsTakeDownListAgain.pglite.mjs  # RED: the withdraw before it
 *
 * World: shops_withdraw_item and shops_lock_own_item VERBATIM. Stubbed: tables cut to the columns read; the feature,
 * ban and owner gates.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261221210902_shops_take_down_and_list_again.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s) + tag.length + 3;
  return `${t.slice(s, t.indexOf(tag, open) + tag.length)};`;
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), OTHER = U(2), SHOP = U(3), LIVE = U(10), DRAFT = U(11), REJECTED = U(12), OLD = U(13);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  IF current_setting('test.off', true) = '1' THEN RAISE EXCEPTION 'feature_disabled'; END IF; END $f$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, hidden_at timestamptz);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, owner_id uuid, status text, title text, live_at timestamptz,
  submitted_at timestamptz, admin_approved_at timestamptz, updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid REFERENCES public.shop_items(id) ON DELETE CASCADE,
  storage_path text, position int);
CREATE TABLE public.shop_item_attestations (item_id uuid PRIMARY KEY, statements text[]);
CREATE TABLE public.shop_item_private (item_id uuid PRIMARY KEY, ai_flag_reason text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text);
CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid);
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', NULL);
INSERT INTO public.shop_items (id, shop_id, owner_id, status, title, live_at, admin_approved_at) VALUES
  ('${LIVE}', '${SHOP}', '${OWNER}', 'live', 'Wreath', now(), now()), ('${DRAFT}', '${SHOP}', '${OWNER}', 'draft', 'Mug', NULL, NULL),
  ('${REJECTED}', '${SHOP}', '${OWNER}', 'rejected', 'Knife', NULL, NULL), ('${OLD}', '${SHOP}', '${OWNER}', 'withdrawn', 'Old one', NULL, NULL);
INSERT INTO public.shop_item_photos (item_id, storage_path, position) VALUES ('${LIVE}', 'w2', 1), ('${LIVE}', 'w1', 0), ('${LIVE}', 'w3', 2),
  ('${DRAFT}', 'm1', 0), ('${REJECTED}', 'k1', 0);
INSERT INTO public.shop_item_attestations VALUES ('${LIVE}', '{made_by_me}');
INSERT INTO public.shop_item_private VALUES ('${LIVE}', 'looked_wrong');
WITH o AS (INSERT INTO public.shop_orders (seller_id, status) VALUES ('${OWNER}', 'held'), ('${OWNER}', 'accepted'), ('${OWNER}', 'handed_over'), ('${OWNER}', 'awaiting_hold') RETURNING id)
INSERT INTO public.shop_order_lines SELECT id, '${LIVE}'::uuid FROM o UNION ALL SELECT id, '${LIVE}'::uuid FROM o;
${fnFrom("20261103071058_helper_locks_not_found_is_404.sql", "shops_lock_own_item")}
${fnFrom("20261103083559_shops_declutter_owner_actions_not_found_is_404.sql", "shops_withdraw_item")}
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(process.env.MIGRATION_PATH ?? DIR + FIX, "utf8"));
const as = async (uid, sql) => {
  try {
    await db.query(`SELECT set_config('test.uid', $1, false)`, [uid]);
    return { v: Object.values((await db.query(sql)).rows[0] ?? {})[0] };
  } catch (e) {
    return { err: e.message };
  }
};
const val = async (sql) => Object.values((await db.query(sql)).rows[0] ?? {})[0];
const photos = (id) => val(`SELECT count(*)::int FROM public.shop_item_photos WHERE item_id = '${id}'`);

let r = await as(OWNER, `SELECT public.shops_item_open_orders('${LIVE}')`);
check(r.v === 2, "two open orders name it (held, accepted; not handed over, not a checkout), a two-line order once", r);
r = await as(OTHER, `SELECT public.shops_item_open_orders('${LIVE}')`);
check(r.v === 0, "another member's count is 0", r);
r = await as(OWNER, `SELECT public.shops_withdraw_item('${LIVE}')`);
check(Array.isArray(r.v) && r.v.length === 0, "taking a listed item down returns no photo to delete", r);
check((await photos(LIVE)) === 3, "its photos stay");
check((await val(`SELECT status FROM public.shop_items WHERE id = '${LIVE}'`)) === "withdrawn", "it is off the shop");
r = await as(OWNER, `SELECT public.shops_withdraw_item('${DRAFT}')`);
check(r.v?.length === 1 && (await val(`SELECT count(*)::int FROM public.shop_items WHERE id = '${DRAFT}'`)) === 0, "a draft is still deleted", r);
r = await as(OWNER, `SELECT public.shops_withdraw_item('${REJECTED}')`);
check(r.v?.length === 1 && (await photos(REJECTED)) === 0, "a not-approved item's Delete still deletes its photos", r);
r = await as(OWNER, `SELECT public.shops_my_taken_down_items()`);
check(r.v?.length === 1 && r.v[0].id === LIVE && r.v[0].cover_path === "w1", "the owner sees the one kept item, with its cover", r);
r = await as(OTHER, `SELECT public.shops_my_taken_down_items()`);
check(Array.isArray(r.v) && r.v.length === 0, "another member sees none", r);
r = await as(OTHER, `SELECT public.shops_relist_item('${LIVE}')`);
check(r.err === "item_not_found", "another member can't list it again", r);
r = await as(OWNER, `SELECT public.shops_relist_item('${OLD}')`);
check(r.err === "item_not_editable", "an item with no photos left (deleted) can't come back", r);
await db.exec(`UPDATE public.shops SET hidden_at = now()`);
r = await as(OWNER, `SELECT public.shops_relist_item('${LIVE}')`);
check(r.err === "shop_hidden", "a hidden shop can't list an item again", r);
await db.exec(`UPDATE public.shops SET hidden_at = NULL`);
r = await as(OWNER, `SELECT public.shops_relist_item('${LIVE}')`);
check(!r.err, "the owner lists it again", r);
check(await val(`SELECT status = 'draft' AND admin_approved_at IS NULL AND live_at IS NULL FROM public.shop_items WHERE id = '${LIVE}'`), "as a draft, its approval cleared, never straight back on the shop");
check((await val(`SELECT count(*)::int FROM public.shop_item_attestations WHERE item_id = '${LIVE}'`)) === 0, "the owner confirms the statements again");
check((await val(`SELECT ai_flag_reason FROM public.shop_item_private WHERE item_id = '${LIVE}'`)) === "looked_wrong", "a photo-check flag is kept, so it still waits for a review");
r = await as(OWNER, `SELECT public.shops_relist_item('${LIVE}')`);
check(!r.err, "a second tap is not an error", r);
if (!skip) {
  for (const f of ["shops_withdraw_item(uuid)", "shops_my_taken_down_items()", "shops_relist_item(uuid)", "shops_item_open_orders(uuid)"]) {
    check((await val(`SELECT has_function_privilege('authenticated', 'public.${f}', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.${f}', 'EXECUTE')`)) === true, `${f}: signed-in members only`);
  }
}
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
