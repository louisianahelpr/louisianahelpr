#!/usr/bin/env node
/**
 * PGlite proof for 20261216031130_shops_reorder_item_photos.sql (SHO-121): the owner of a draft or live item puts its
 * photos in a new order (the first is the cover) in one call; the ids must be exactly the item's photos; another
 * member, a waiting item and a changed set are refused; the AI verdict stands (no INSERT or DELETE).
 *
 *   node src/test/pglite/sho121ReorderItemPhotos.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho121ReorderItemPhotos.pglite.mjs # RED: no RPC, non-deferrable key
 *
 * Real: the table shape and its unique key from 20261017061157 (position CHECK 0..11). Stubbed, and said so: auth.uid()
 * reads a setting; require_feature, is_caller_banned and shops_lock_own_item are cut to what the RPC needs.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216031130_shops_reorder_item_photos.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5b121000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), OTHER = U(2), DRAFT = U(10), WAIT = U(11), A = U(20), B = U(21), C = U(22), W1 = U(23);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, owner_id uuid, status text, updated_at timestamptz);
CREATE FUNCTION public.shops_lock_own_item(p uuid, u uuid) RETURNS public.shop_items LANGUAGE plpgsql AS $$
DECLARE r public.shop_items%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.shop_items WHERE id = p AND owner_id = u FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'; END IF;
  RETURN r;
END $$;
CREATE TABLE public.shop_item_photos (
  id uuid PRIMARY KEY, item_id uuid NOT NULL REFERENCES public.shop_items(id), owner_id uuid NOT NULL,
  storage_path text NOT NULL UNIQUE, position smallint NOT NULL CHECK (position BETWEEN 0 AND 11),
  CONSTRAINT shop_item_photos_position_key UNIQUE (item_id, position));
CREATE TABLE public.verdicts (n int);
CREATE FUNCTION public.void_check() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.verdicts VALUES (1); RETURN NULL; END $$;
CREATE TRIGGER trg_void AFTER INSERT OR DELETE ON public.shop_item_photos FOR EACH ROW EXECUTE FUNCTION public.void_check();
INSERT INTO public.shop_items VALUES ('${DRAFT}', '${OWNER}', 'live', now()), ('${WAIT}', '${OWNER}', 'pending_review', now());
INSERT INTO public.shop_item_photos VALUES ('${A}', '${DRAFT}', '${OWNER}', 'a', 0), ('${B}', '${DRAFT}', '${OWNER}', 'b', 1),
  ('${C}', '${DRAFT}', '${OWNER}', 'c', 2), ('${W1}', '${WAIT}', '${OWNER}', 'w', 0);
DELETE FROM public.verdicts;
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(NEW, "utf8"));

const as = (u) => db.exec(`SELECT set_config('t.uid', '${u}', false)`);
const reorder = async (item, ids) => {
  try {
    await db.query(`SELECT public.shops_reorder_item_photos($1, $2::uuid[])`, [item, `{${ids.join(",")}}`]);
    return "ok";
  } catch (e) {
    return String(e.message);
  }
};
const order = async (item) => (await db.query(`SELECT id FROM public.shop_item_photos WHERE item_id = $1 ORDER BY position`, [item])).rows.map((r) => r.id);

await as(OWNER);
const r1 = await reorder(DRAFT, [C, A, B]);
check(r1 === "ok" && JSON.stringify(await order(DRAFT)) === JSON.stringify([C, A, B]), "SHO-121: the owner moves photo 3 to the cover in one call", `${r1} ${JSON.stringify(await order(DRAFT))}`);
check((await db.query(`SELECT count(*)::int AS n FROM public.verdicts`)).rows[0].n === 0, "the same photos keep their AI verdict (no insert or delete)");
check((await reorder(DRAFT, [C, A])).includes("photos_changed"), "a missing photo is refused");
check((await reorder(DRAFT, [C, A, A])).includes("photos_changed"), "a repeated photo is refused");
check((await reorder(DRAFT, [C, A, B, W1])).includes("photos_changed"), "another item's photo is refused");
check((await reorder(WAIT, [W1])).includes("item_not_editable"), "an item waiting for an admin keeps its order");
await as(OTHER);
check((await reorder(DRAFT, [A, B, C])).includes("item_not_found"), "another member can't reorder it");
check(JSON.stringify(await order(DRAFT)) === JSON.stringify([C, A, B]), "after the refusals the order is unchanged");
const grants = (await db.query(`SELECT has_function_privilege('anon', 'public.shops_reorder_item_photos(uuid, uuid[])', 'EXECUTE') AS anon`).catch(() => ({ rows: [{ anon: null }] }))).rows[0];
check(grants.anon === false, "anon can't call it", JSON.stringify(grants));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
