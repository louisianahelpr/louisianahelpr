#!/usr/bin/env node
/**
 * PGlite proof for DEC-579 (Declutter deep audit 12-03): 20261213074134_dec579_declutter_removed_listing_photos_held.sql,
 * applied 3x. declutter_item_photos_to_move lists every Declutter listing photo object in the wrong bucket for its
 * listing right now: a taken-down ('removed') listing's photos -> the PRIVATE declutter-photos-held bucket, any other
 * listing's -> job-photos (so one that leaves 'removed' moves back). A photo already moved is not listed again, and a
 * 'rejected' listing's photos stay public (its seller can fix and reopen it). The bucket is private, and only the
 * service role may run the list. Stubs: storage.buckets/objects, declutter_items/declutter_item_photos (columns used).
 *
 *   node src/test/pglite/dec579RemovedListingPhotosHeld.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec579RemovedListingPhotosHeld.pglite.mjs  # RED
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261213074134_dec579_declutter_removed_listing_photos_held.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
const U = (n) => `57900000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), LIVE = U(11), GONE = U(12), REJ = U(13), BACK = U(14);
const P = (item, f) => `${SELLER}/declutter/${item}/${f}.jpg`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  INSERT INTO storage.buckets VALUES ('job-photos', 'job-photos', true, NULL, NULL);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, UNIQUE (bucket_id, name));
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, status text);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text UNIQUE);
  INSERT INTO public.declutter_items VALUES ('${LIVE}', 'live'), ('${GONE}', 'removed'), ('${REJ}', 'rejected'), ('${BACK}', 'live');
  INSERT INTO public.declutter_item_photos VALUES
    ('${LIVE}', '${P(LIVE, "a")}'), ('${GONE}', '${P(GONE, "a")}'), ('${GONE}', '${P(GONE, "b")}'),
    ('${REJ}', '${P(REJ, "a")}'), ('${BACK}', '${P(BACK, "a")}');
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('job-photos', '${P(LIVE, "a")}'), ('job-photos', '${P(GONE, "a")}'), ('declutter-photos-held', '${P(GONE, "b")}'),
    ('job-photos', '${P(REJ, "a")}'), ('declutter-photos-held', '${P(BACK, "a")}'),
    ('job-photos', '${SELLER}/declutter/elsewhere/x.jpg');
`);
if (!skip) {
  const sql = readFileSync(DIR + FIX, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const list = async (limit = 200) => {
  try { return (await db.query(`SELECT storage_path, from_bucket, to_bucket FROM public.declutter_item_photos_to_move(${limit}) ORDER BY 1`)).rows; }
  catch (e) { return { error: String(e.message ?? e) }; }
};
const rows = await list();
const has = (path, from, to) => Array.isArray(rows) && rows.some((r) => r.storage_path === path && r.from_bucket === from && r.to_bucket === to);
check(has(P(GONE, "a"), "job-photos", "declutter-photos-held"), "a taken-down listing's public photo is listed to move to the private bucket", rows);
check(Array.isArray(rows) && !rows.some((r) => r.storage_path === P(GONE, "b")), "a photo already held is not listed again", rows);
check(Array.isArray(rows) && !rows.some((r) => r.storage_path === P(LIVE, "a")), "a live listing's photo stays put", rows);
check(Array.isArray(rows) && !rows.some((r) => r.storage_path === P(REJ, "a")), "a rejected listing's photo stays public (its seller can fix it)", rows);
check(has(P(BACK, "a"), "declutter-photos-held", "job-photos"), "a listing no longer removed has its held photo moved back", rows);
check(Array.isArray(rows) && rows.length === 2, "nothing else is listed (an object no photo row names is never moved)", rows);
const one = await list(1);
check(Array.isArray(one) && one.length === 1, "the limit holds", one);

const bucket = skip ? null : (await db.query(`SELECT public FROM storage.buckets WHERE id = 'declutter-photos-held'`)).rows[0];
check(bucket?.public === false, "the held bucket exists and is private", bucket);
const acl = skip ? null : (await db.query(`SELECT has_function_privilege('authenticated', 'public.declutter_item_photos_to_move(integer)', 'EXECUTE') AS a,
  has_function_privilege('anon', 'public.declutter_item_photos_to_move(integer)', 'EXECUTE') AS b,
  has_function_privilege('service_role', 'public.declutter_item_photos_to_move(integer)', 'EXECUTE') AS c`)).rows[0];
check(acl?.a === false && acl?.b === false && acl?.c === true, "only the service role may run the list", acl);

// The cron's moves applied: the list is then empty (stateless: nothing left in the wrong bucket).
if (Array.isArray(rows)) for (const r of rows) await db.query(`UPDATE storage.objects SET bucket_id = $1 WHERE name = $2 AND bucket_id = $3`, [r.to_bucket, r.storage_path, r.from_bucket]);
const after = await list();
check(!skip && Array.isArray(after) && after.length === 0, "after the moves nothing is left to move", after);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
