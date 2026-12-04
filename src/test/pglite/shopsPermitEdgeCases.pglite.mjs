#!/usr/bin/env node
/**
 * PGlite proof for 20261204072233_shops_permit_edge_cases.sql (fix queue 12-03 Q5-106, SHO-426):
 *   approving an expired permit is refused (permit_expired); approving a good one still works; the turn-down notice
 *   ends the admin's note with one period; shops_submit_permit refuses a stored object over 10 MB or not a photo/PDF
 *   and takes a good one; shop_permit_expiry_reminders tells the owner at 30 days and at 1 day, once each.
 *
 *   node src/test/pglite/shopsPermitEdgeCases.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPermitEdgeCases.pglite.mjs # RED: the old bodies
 *
 * Stubbed, and said so: require_feature no-op; has_role from a setting; is_caller_banned false;
 * shops_assert_owner_eligible returns auth.uid(); declutter_notify records into a table; storage.objects minimal.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261204072233_shops_permit_edge_cases.sql";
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
CREATE TABLE storage.objects (bucket_id text, name text, metadata jsonb);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_permits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text,
  document_path text, expires_on date, status text DEFAULT 'pending', review_note text, reviewed_by uuid, reviewed_at timestamptz,
  is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE (shop_id, kind));
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.notices (uid uuid, title text, body text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql AS $f$ SELECT current_setting('test.admin', true) = 'yes' $f$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.declutter_notify(u uuid, k text, t text, b text, l text, o uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, t, b) $f$;
`);
if (skip) {
  await db.exec(`ALTER TABLE public.shop_permits ADD COLUMN expiry_reminder_30_for date; ALTER TABLE public.shop_permits ADD COLUMN expiry_reminder_1_for date;`);
  await db.exec(fnFrom("20261110195956_shops_paperwork_queue.sql", "shops_admin_review_permit"));
  await db.exec(fnFrom("20261111013035_shops_submit_permit_reads_caller.sql", "shops_submit_permit"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const ADMIN = U(1), OWNER = U(2), SHOP = U(10);
const P_OLD = U(20), P_GOOD = U(21), P_REJ = U(22);
const today = (await db.query(`SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS d`)).rows[0].d;
await db.exec(`
INSERT INTO public.shops (id, owner_id) VALUES ('${SHOP}', '${OWNER}');
INSERT INTO public.shop_permits (id, shop_id, owner_id, kind, document_path, expires_on) VALUES
  ('${P_OLD}', '${SHOP}', '${OWNER}', 'food_permit', 'x', '${today}'::date - 3),
  ('${P_GOOD}', '${SHOP}', '${OWNER}', 'inflatable_registration', 'y', '${today}'::date + 200);
`);
const call = async (uid, admin, sql, params) => {
  await db.exec(`SET test.uid = '${uid}'; SET test.admin = '${admin ? "yes" : "no"}';`);
  try { return { v: (await db.query(sql, params)).rows[0]?.v }; } catch (e) { return { err: e.message }; }
  finally { await db.exec(`SET test.uid = ''; SET test.admin = 'no';`); }
};
const review = (id, ok, note) => call(ADMIN, true, `SELECT public.shops_admin_review_permit($1, $2, $3) AS v`, [id, ok, note]);
const r1 = await review(P_OLD, true, null);
check(/permit_expired/.test(r1.err ?? ""), "approving an expired permit is refused", JSON.stringify(r1));
const r2 = await review(P_GOOD, true, null);
check(r2.v === "verified", "approving a good permit still works", JSON.stringify(r2));
await db.exec(`INSERT INTO public.shop_permits (id, shop_id, owner_id, kind, document_path, expires_on) VALUES
  ('${P_REJ}', '${SHOP}', '${OWNER}', 'food_permit', 'z', '${today}'::date + 100)
  ON CONFLICT (shop_id, kind) DO UPDATE SET id = EXCLUDED.id, status = 'pending', expires_on = EXCLUDED.expires_on`);
await review(P_REJ, false, "blurry photo");
const rejBody = (await db.query(`SELECT body FROM public.notices WHERE title = 'We could not check your permit' ORDER BY ctid DESC LIMIT 1`)).rows[0]?.body ?? "";
check(rejBody.includes("blurry photo. Send a new copy"), "the turn-down notice ends the note with a period", rejBody);
// A note that already ends in a period gets one, not two.
await db.exec(`UPDATE public.shop_permits SET status = 'pending' WHERE id = '${P_REJ}'`);
await review(P_REJ, false, "Too dark.");
const rej2 = (await db.query(`SELECT body FROM public.notices WHERE title = 'We could not check your permit' ORDER BY ctid DESC LIMIT 1`)).rows[0]?.body ?? "";
check(rej2.includes("Too dark. Send") && !rej2.includes(".."), "a note ending in a period keeps exactly one", rej2);

// Submit: the stored object must be a photo or PDF of at most 10 MB.
const stamp = "1700000000000";
const path = (n) => `${OWNER}/shop-permits/food_permit-${stamp.slice(0, 12)}${n}.pdf`;
await db.exec(`INSERT INTO storage.objects VALUES
  ('user-documents', '${path(1)}', '{"mimetype":"application/pdf","size":"20000000"}'),
  ('user-documents', '${path(2)}', '{"mimetype":"text/html","size":"2000"}'),
  ('user-documents', '${path(3)}', '{"mimetype":"application/pdf","size":"2000"}');`);
const send = (n) => call(OWNER, false, `SELECT public.shops_submit_permit('food_permit', $1, $2::date) AS v`, [path(n), `${today}`]);
const big = await send(1);
check(/invalid_permit_document/.test(big.err ?? ""), "a stored file over 10 MB is refused", JSON.stringify(big));
const html = await send(2);
check(/invalid_permit_document/.test(html.err ?? ""), "a stored file that is not a photo or PDF is refused", JSON.stringify(html));
const fine = await send(3);
check(!fine.err && typeof fine.v === "string", "a small PDF is taken", JSON.stringify(fine));

// The reminders.
if (!skip) {
  await db.exec(`DELETE FROM public.notices;
    UPDATE public.shop_permits SET status = 'verified', expires_on = '${today}'::date + 20 WHERE kind = 'food_permit';
    UPDATE public.shop_permits SET status = 'verified', expires_on = '${today}'::date + 1 WHERE kind = 'inflatable_registration';`);
}
const sweep = await db.query(`SELECT public.shop_permit_expiry_reminders() AS v`).then((r) => r.rows[0].v, (e) => ({ err: e.message }));
check(sweep?.sent === 2, "the sweep tells the owner about both permits", JSON.stringify(sweep));
const titles = (await db.query(`SELECT title FROM public.notices ORDER BY title`)).rows.map((r) => r.title);
check(titles.includes("Your permit runs out soon") && titles.includes("Your permit runs out tomorrow"), "30-day and 1-day reminders", JSON.stringify(titles));
const again = await db.query(`SELECT public.shop_permit_expiry_reminders() AS v`).then((r) => r.rows[0].v, (e) => ({ err: e.message }));
check(again?.sent === 0, "a second run sends nothing", JSON.stringify(again));
if (!skip) await db.exec(`UPDATE public.shop_permits SET expires_on = '${today}'::date + 1 WHERE kind = 'food_permit'`);
const last = await db.query(`SELECT public.shop_permit_expiry_reminders() AS v`).then((r) => r.rows[0].v, (e) => ({ err: e.message }));
check(last?.sent === 1, "the 1-day reminder still comes after the 30-day one", JSON.stringify(last));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
