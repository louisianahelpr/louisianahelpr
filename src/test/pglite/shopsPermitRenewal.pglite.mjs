#!/usr/bin/env node
/**
 * PGlite proof for SHO-422 (20261221209003_shops_permit_renewal_keeps_the_badge.sql): a renewal waiting for a check
 * leaves "Permit on file" up; turning it down leaves it up; approving it replaces the old copy; the owner sees both
 * rows; no expiry reminder while a newer copy waits; files no permit names are listed for removal, never a named one.
 *
 *   node src/test/pglite/shopsPermitRenewal.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPermitRenewal.pglite.mjs # RED: the old bodies
 *
 * Stubbed, and said so: require_feature no-op; has_role from a setting; is_caller_banned false;
 * shops_assert_owner_eligible returns auth.uid(); declutter_notify records into a table; storage.objects minimal.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261221209003_shops_permit_renewal_keeps_the_badge.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a11-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE storage.objects (bucket_id text, name text, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles (user_id uuid, idv_status text);
CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, expiration_date date);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, sos_verified_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_permits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text,
  document_path text, expires_on date, status text DEFAULT 'pending', review_note text, reviewed_by uuid, reviewed_at timestamptz,
  is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  expiry_reminder_30_for date, expiry_reminder_1_for date);
CREATE UNIQUE INDEX shop_permits_shop_kind_key ON public.shop_permits (shop_id, kind);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.notices (uid uuid, title text, body text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql AS $f$ SELECT current_setting('test.admin', true) = 'yes' $f$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.declutter_notify(u uuid, k text, t text, b text, l text, o uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, t, b) $f$;
`);
for (const [f, n] of [
  ["20261110195956_shops_paperwork_queue.sql", "shop_badges"],
  ["20261110195956_shops_paperwork_queue.sql", "shops_my_permits"],
  ["20261204072233_shops_permit_edge_cases.sql", "shops_submit_permit"],
  ["20261204072233_shops_permit_edge_cases.sql", "shops_admin_review_permit"],
  ["20261204072233_shops_permit_edge_cases.sql", "shop_permit_expiry_reminders"],
]) await db.exec(fnFrom(f, n));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const ADMIN = U(1), OWNER = U(2), SHOP = U(10);
const today = (await db.query(`SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS d`)).rows[0].d;
const plus = (n) => db.query(`SELECT ($1::date + $2::int)::text AS d`, [today, n]).then((r) => r.rows[0].d);
const path = (n) => `${OWNER}/shop-permits/food_permit-170000000000${n}.pdf`;
await db.exec(`INSERT INTO public.shops (id, owner_id) VALUES ('${SHOP}', '${OWNER}');`);
for (let n = 1; n <= 5; n++) {
  await db.exec(`INSERT INTO storage.objects VALUES ('user-documents', '${path(n)}', '{"mimetype":"application/pdf","size":"2000"}', now() - interval '2 hours')`);
}
const call = async (uid, admin, sql, params) => {
  await db.exec(`SET test.uid = '${uid}'; SET test.admin = '${admin ? "yes" : "no"}';`);
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`SET test.uid = ''; SET test.admin = 'no';`); }
};
const send = async (n, days) => (await call(OWNER, false, `SELECT public.shops_submit_permit('food_permit', $1, $2::date) AS v`, [path(n), await plus(days)])).rows[0]?.v;
const review = (id, ok, note = null) => call(ADMIN, true, `SELECT public.shops_admin_review_permit($1, $2, $3) AS v`, [id, ok, note]);
const badge = async () => (await db.query(`SELECT public.shop_badges('${SHOP}') ->> 'permit' AS v`)).rows[0].v === "true";
const mine = async () => (await call(OWNER, false, `SELECT * FROM public.shops_my_permits()`)).rows.map((r) => r.status).join(",");
const due = async (paths = null) => {
  try { return (await db.query(`SELECT storage_path FROM public.shops_permit_files_due(200, $1)`, [paths])).rows.map((r) => r.storage_path); } catch (e) { return [e.message]; }
};
const remind = async () => (await db.query(`SELECT public.shop_permit_expiry_reminders() AS v`)).rows[0].v.sent;

const first = await send(1, 20);
check(!(await badge()), "a first copy shows no badge before the check");
await review(first, true);
check(await badge(), "a checked permit shows the badge");

const second = await send(2, 400);
check(await badge(), "the badge stays while the renewal waits");
check((await mine()) === "verified,pending", "the owner sees the checked copy, then the new one", await mine());
check((await remind()) === 0, "no reminder to send a new permit while one waits");
await review(second, false, "blurry photo");
check(await badge(), "a turned-down renewal leaves the badge");
check((await mine()) === "verified,rejected", "the owner sees why the new copy was turned down", await mine());
check((await remind()) === 1, "the reminder comes back once the renewal is turned down");

const third = await send(3, 400);
check(third === second, "a new copy replaces the turned-down one, not the checked one");
const ok = await review(third, true);
check(ok.rows[0]?.v === "verified", "the renewal is approved", ok.err ?? "");
const rows = (await db.query(`SELECT document_path, status FROM public.shop_permits`)).rows;
check(rows.length === 1 && rows[0].document_path === path(3) && rows[0].status === "verified", "the approved renewal takes the old copy's place", JSON.stringify(rows));
check(await badge(), "the badge runs on the new copy");

const fourth = await send(4, 500);
await db.exec(`UPDATE storage.objects SET created_at = now() WHERE name = '${path(5)}'`);
const files = await due();
check(JSON.stringify(files) === JSON.stringify([path(1), path(2)]), "only the files no permit names are due", JSON.stringify(files));
check(!files.includes(path(5)), "a file uploaded within the hour is not due");
check(JSON.stringify(await due([path(1), path(3)])) === JSON.stringify([path(1)]), "asked again by path, a named file is kept");
check(!!fourth, "a further renewal is taken");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
