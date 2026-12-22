#!/usr/bin/env node
/**
 * PGlite authz proof for SHO-327 (20261222070303_sho327_custom_request_photos.sql): photos on a custom request are
 * listed for the request's buyer and the shop's owner only; a stranger, another shop, a blocked pair and anon get
 * nothing; no member reads the table, the paths or the bucket; 3 photos at most, only while the request is open; the
 * files are due 90 days after the request ends and never before.
 *
 *   node src/test/pglite/shopsRequestPhotos.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsRequestPhotos.pglite.mjs # RED
 *
 * Stubbed, and said so: require_feature no-op; is_caller_banned from a setting; are_users_blocked from a table;
 * declutter_names_hidden false; member_display_name returns the full name; storage tables minimal.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261222070303_sho327_custom_request_photos.sql";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a27-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, OWNER, STRANGER, OTHER_OWNER, SHOP, OTHER_SHOP, REQ, DONE, ORDER] = [1, 2, 3, 4, 10, 11, 20, 21, 30].map(U);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA auth, public, storage TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text, name text, created_at timestamptz DEFAULT now());
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON storage.objects TO anon, authenticated;
CREATE TABLE public.profiles (user_id uuid, full_name text, anonymized_at timestamptz);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_item_subtypes (slug text, kind text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, closed_at timestamptz);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, description text, wanted_date date,
  payment_plan text, status text DEFAULT 'requested', quote_cents integer, quote_note text, ready_from date, quoted_at timestamptz,
  expires_at timestamptz, closed_at timestamptz, closed_reason text, subtype text, at_buyer boolean, reopened_at timestamptz,
  order_id uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.blocks (a uuid, b uuid);
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (a, b) IN ((x, y), (y, x))) $f$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT current_setting('test.banned', true) = 'yes' $f$;
CREATE FUNCTION public.declutter_names_hidden(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.member_display_name(n text, x text) RETURNS text LANGUAGE sql AS 'SELECT n';
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Test Shop'), ('${OTHER_SHOP}', '${OTHER_OWNER}', 'Other Shop');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, description, status, closed_at) VALUES
  ('${REQ}', '${SHOP}', '${BUYER}', 'A cake', 'requested', NULL), ('${DONE}', '${SHOP}', '${BUYER}', 'Old', 'declined', now());
`);
if (process.env.NEW_MIGRATION !== "skip") {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
/** Runs one statement as a role and member; gives the rows, or the error's message. */
async function as(role, uid, sql, params = []) {
  await db.query(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]);
  await db.exec(`SET ROLE ${role}`);
  try { return (await db.query(sql, params)).rows; } catch (e) { return e.message; } finally { await db.exec("RESET ROLE"); }
}
const admin = async (sql, params = []) => { try { return (await db.query(sql, params)).rows; } catch (e) { return e.message; } };
const slot = (uid, req = REQ, role = "authenticated") => as(role, uid, `SELECT public.shops_custom_request_photo_slot($1) AS path`, [req]);
const paths = async (uid, ids = [REQ]) => {
  const r = await admin(`SELECT path FROM public.shop_custom_request_photo_paths($1, $2)`, [uid, ids]);
  return Array.isArray(r) ? r.map((x) => x.path) : [r];
};
const count = async (uid) => {
  const r = await as("authenticated", uid, `SELECT public.shops_my_custom_requests() AS j`);
  return Array.isArray(r) ? r[0].j.find((x) => x.id === REQ)?.photo_count : r;
};
const due = async (p = null) => {
  const r = await admin(`SELECT storage_path FROM public.shop_request_photos_due(100, $1)`, [p]);
  return Array.isArray(r) ? r.map((x) => x.storage_path) : [r];
};

const bucket = await admin(`SELECT public FROM storage.buckets WHERE id = 'shop-request-photos'`);
check(bucket[0]?.public === false, "the bucket is private", JSON.stringify(bucket));

check((await slot(STRANGER)) === "request_not_found", "a stranger gets no upload slot");
check((await slot(OWNER)) === "request_not_found", "the shop's owner gets no upload slot on the buyer's request");
check(/permission denied/.test(String(await slot(null, REQ, "anon"))), "anon can't ask for a slot");
check((await slot(null)) === "not_authenticated", "no caller, no slot");
await db.exec(`SET test.banned = 'yes'`);
check((await slot(BUYER)) === "account_restricted", "a banned buyer gets no slot");
await db.exec(`SET test.banned = 'no'`);
check((await slot(BUYER, DONE)) === "request_closed", "an answered request takes no more photos");

const mine = [];
for (let n = 0; n < 3; n++) { const r = await slot(BUYER); mine.push(Array.isArray(r) ? r[0].path : r); }
check(mine.every((p) => p.startsWith(`${BUYER}/shop-requests/${REQ}/`)) && new Set(mine).size === 3, "3 slots under the buyer's own folder", mine.join(" "));
check((await slot(BUYER)) === "too_many_photos", "a fourth photo is refused");
await admin(`UPDATE public.shop_custom_request_photos SET created_at = now() - interval '2 hours' WHERE path = $1`, [mine[2]]);
const again = await slot(BUYER);
check(Array.isArray(again), "an upload that never finished gives its slot back after an hour", String(again));

check((await paths(BUYER)).length === 0, "an unchecked file is shown to no one, not even the buyer");
await admin(`UPDATE public.shop_custom_request_photos SET checked_at = now() WHERE path = ANY ($1)`, [mine.slice(0, 2)]);
const both = [...mine.slice(0, 2)].sort().join();
check([...(await paths(BUYER))].sort().join() === both, "the buyer gets the two checked photos");
check([...(await paths(OWNER))].sort().join() === both, "the shop's owner gets the two checked photos");
check((await paths(STRANGER)).length === 0, "a stranger gets none");
check((await paths(OTHER_OWNER)).length === 0, "another shop's owner gets none");
check((await paths(null)).length === 0, "no user gets none");
check((await count(BUYER)) === 2 && (await count(OWNER)) === 2, "both sides' lists say 2 photos", `${await count(BUYER)} / ${await count(OWNER)}`);
check((await count(STRANGER)) === undefined, "a stranger's list has no such request");

for (const [role, uid] of [["authenticated", BUYER], ["authenticated", STRANGER], ["anon", null]]) {
  const who = role === "anon" ? "anon" : uid === BUYER ? "the buyer" : "a stranger";
  for (const [what, sql] of [
    ["read the table", `SELECT * FROM public.shop_custom_request_photos`],
    ["mark a photo checked", `UPDATE public.shop_custom_request_photos SET checked_at = now()`],
    ["ask for another member's paths", `SELECT * FROM public.shop_custom_request_photo_paths('${BUYER}', ARRAY['${REQ}'::uuid])`],
    ["list the files due", `SELECT * FROM public.shop_request_photos_due()`],
    ["ask when a request ended", `SELECT public.shop_custom_request_ended_at('${REQ}')`],
  ]) {
    const r = await as(role, uid, sql);
    check(/permission denied/.test(String(r)), `${who} can't ${what} directly`, JSON.stringify(r));
  }
}
await admin(`INSERT INTO storage.objects (bucket_id, name) VALUES ('shop-request-photos', $1)`, [mine[0]]);
const seen = await as("authenticated", STRANGER, `SELECT name FROM storage.objects`);
const put = await as("authenticated", STRANGER, `INSERT INTO storage.objects (bucket_id, name) VALUES ('shop-request-photos', 'x')`);
check(seen.length === 0 && /row-level security/.test(String(put)), "no storage policy lets a member read or write the bucket", JSON.stringify([seen, put]));

await db.exec(`INSERT INTO public.blocks VALUES ('${OWNER}', '${BUYER}')`);
check((await paths(OWNER)).length === 0 && (await paths(BUYER)).length === 0, "a block between them hides the photos from both");
await db.exec(`DELETE FROM public.blocks`);

check((await due()).length === 0, "nothing is due while the request is open");
await admin(`INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ('shop-request-photos', 'stray-old', now() - interval '2 days'),
  ('shop-request-photos', 'stray-new', now()), ('job-photos', 'elsewhere', now() - interval '2 days')`);
check((await due()).join() === "stray-old", "only a day-old file no row names is due", String(await due()));
const setReq = (sql) => db.exec(`UPDATE public.shop_custom_requests SET ${sql} WHERE id = '${REQ}'`);
await setReq(`status = 'declined', closed_at = now() - interval '89 days'`);
check(!(await due()).includes(mine[0]) && (await paths(OWNER)).length === 2, "89 days after it ended the photos stay");
await setReq(`closed_at = now() - interval '91 days'`);
check((await due()).includes(mine[0]) && (await paths(OWNER)).length === 0, "91 days after it ended they are due and no longer shown");
check((await due([mine[1]])).length === 0, "the re-check answers only for the paths it was given");
await db.exec(`INSERT INTO public.shop_orders VALUES ('${ORDER}', NULL)`);
await setReq(`status = 'accepted', order_id = '${ORDER}'`);
check(!(await due()).includes(mine[0]) && (await paths(OWNER)).length === 2, "a request that became an order keeps them while the order is open");
await db.exec(`UPDATE public.shop_orders SET closed_at = now() - interval '91 days'`);
check((await due()).includes(mine[0]), "and they are due 90 days after that order closes");
await db.exec(`DELETE FROM public.shop_custom_requests WHERE id = '${REQ}'`);
check((await admin(`SELECT 1 FROM public.shop_custom_request_photos`)).length === 0, "deleting the request deletes its photo rows");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
