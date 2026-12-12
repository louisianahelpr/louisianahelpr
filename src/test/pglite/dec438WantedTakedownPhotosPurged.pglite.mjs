#!/usr/bin/env node
/**
 * PGlite proof for 20261212194402_dec438_wanted_takedown_photos_purged.sql (Declutter deep audit 12-03, DEC-438).
 *
 * A taken-down Wanted post has its photo paths cleared, its own-folder photos queued for the declutter-photo-purge
 * cron (which removes them from the public bucket), and the paths kept in the audit row. Listing photo paths still fit
 * the queue; a path from another folder is never queued.
 *
 *   node src/test/pglite/dec438WantedTakedownPhotosPurged.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dec438WantedTakedownPhotosPurged.pglite.mjs  # RED: the previous take-down (Q5-36)
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
const FILE = "20261212194402_dec438_wanted_takedown_photos_purged.sql";
const OLD = "20261211213000_q5_36_wanted_takedown_next_step.sql";
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
function cutFn(file, name) {
  const s = readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url).pathname, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const close = s.indexOf(tag[1], at + tag.index + tag[0].length) + tag[1].length;
  return s.slice(at, s.indexOf(";", close) + 1);
}
const db = new PGlite();
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE SCHEMA auth;
CREATE TABLE public._who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM public._who LIMIT 1 $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE TABLE public.declutter_wanted (
  id uuid PRIMARY KEY, user_id uuid, what text, status text DEFAULT 'open', closed_at timestamptz, expires_at timestamptz,
  expiry_told_at timestamptz, removed_at timestamptz, photo_added_at timestamptz, photo_paths text[] DEFAULT '{}',
  photos_cleared text[] DEFAULT '{}', photos_held text[] DEFAULT '{}');
CREATE TABLE public.reports (id uuid, reported_type text, reported_id uuid, status text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.feature_switches (key text, audience text);
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone'), ('declutter_wanted', 'everyone');
CREATE TABLE public.declutter_wanted_queue (item_id uuid, queued_at timestamptz, attempts int DEFAULT 0);
CREATE TABLE public.notes (title text, body text);
CREATE TABLE public.declutter_photo_purge_queue (
  storage_path text PRIMARY KEY CHECK (storage_path ~ '^[0-9a-f-]{36}/declutter/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  item_id uuid NOT NULL, seller_id uuid NOT NULL, queued_at timestamptz NOT NULL DEFAULT now(), claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  CONSTRAINT declutter_photo_purge_queue_item_folder CHECK (split_part(storage_path, '/', 3) = item_id::text));
CREATE FUNCTION public.declutter_wanted_alert_block(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_wanted_notify(u uuid, t text, b text, l text) RETURNS integer LANGUAGE sql AS
  $$ INSERT INTO public.notes VALUES (t, b); SELECT 1 $$;
CREATE FUNCTION public.declutter_wanted_hold_photos(a uuid, b uuid, c text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.declutter_wanted_match_item(a uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES ('defect', c) $$;
`);

if (skip) {
  await db.exec(cutFn(OLD, "declutter_admin_take_down_wanted"));
} else {
  const MIGRATION = readFileSync(new URL(`../../../supabase/migrations/${FILE}`, import.meta.url).pathname, "utf8");
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  ok(newestFunction("declutter_admin_take_down_wanted").file === FILE, "the function proved here is the newest definition");
}
const ME = "00000000-0000-4000-8000-0000000000b1";
const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const BAD = "00000000-0000-4000-8000-000000000002";
const P1 = `${ME}/wanted/${BAD}/n1.jpg`;
const P2 = `${ME}/wanted/${BAD}/n2.jpg`;
const ELSE = `00000000-0000-4000-8000-0000000000c9/wanted/${BAD}/n3.jpg`;
await q(`INSERT INTO public.user_roles VALUES ($1, 'admin')`, [ADMIN]);
await q(`INSERT INTO public.declutter_wanted (id, user_id, what, expires_at, photo_paths, photos_cleared, photos_held)
         VALUES ($1, $2, 'stroller', now() + interval '20 days', $3, $4, $5)`, [BAD, ME, [P1, P2, ELSE], [P1], [P2]]);
await q(`INSERT INTO public._who VALUES ($1)`, [ADMIN]);
const r = await q(`SELECT public.declutter_admin_take_down_wanted($1, 'Shows an address.') AS r`, [BAD]);
ok(Array.isArray(r) && r[0]?.r === "removed", `the take-down still works (${JSON.stringify(r)})`);
const row = await q(`SELECT status, removed_at IS NOT NULL AS removed, photo_paths, photos_held FROM public.declutter_wanted WHERE id = $1`, [BAD]);
ok(Array.isArray(row) && row[0]?.status === "closed" && row[0]?.removed === true, "the post is closed and removed");
ok(Array.isArray(row) && row[0]?.photo_paths?.length === 0 && row[0]?.photos_held?.length === 0, `DEC-438 the post no longer names its photos (${JSON.stringify(row)})`);
const queued = await q(`SELECT storage_path, item_id, seller_id FROM public.declutter_photo_purge_queue ORDER BY storage_path`);
ok(Array.isArray(queued) && queued.length === 2 && queued[0].storage_path === P1 && queued[1].storage_path === P2
  && queued.every((x) => x.item_id === BAD && x.seller_id === ME), `DEC-438 its own photos are queued for removal (${JSON.stringify(queued)})`);
ok(Array.isArray(queued) && !queued.some((x) => x.storage_path === ELSE), "a path from another member's folder is never queued");
const audit = await q(`SELECT details FROM public.admin_audit_log WHERE action = 'declutter_wanted_taken_down'`);
ok(Array.isArray(audit) && JSON.stringify(audit[0]?.details?.photo_paths) === JSON.stringify([P1, P2, ELSE]), `the audit row keeps the paths (${JSON.stringify(audit)})`);
const listing = await q(`INSERT INTO public.declutter_photo_purge_queue (storage_path, item_id, seller_id)
  VALUES ($1, $2, $3) RETURNING storage_path`, [`${ME}/declutter/${BAD.replace("0002", "0003")}/a.jpg`, BAD.replace("0002", "0003"), ME]);
ok(Array.isArray(listing) && listing.length === 1, `a listing photo path still fits the queue (${JSON.stringify(listing)})`);
await q(`DELETE FROM public._who`);
console.log(fail === 0 ? `ALL PASS (${pass})` : `${fail} FAIL, ${pass} PASS`);
process.exit(fail === 0 ? 0 : 1);
