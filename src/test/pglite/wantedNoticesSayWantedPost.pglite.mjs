#!/usr/bin/env node
/**
 * PGlite proof for 20261207163627_wanted_notices_say_wanted_post.sql (fix queue 12-03 Q3-15 review, FTU-1305).
 *
 *   node src/test/pglite/wantedNoticesSayWantedPost.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/wantedNoticesSayWantedPost.pglite.mjs  # RED: the old words
 *
 * NEW_MIGRATION=skip loads declutter_wanted_sweep as 20261203233703 has it and declutter_admin_take_down_wanted as
 * 20261103052255 has it. The notice helper is stubbed to record the call.
 *   - the sweep's "ends soon" notice says "Your Wanted post", in its title and its body
 *   - the take-down notice's body says "Your Wanted post for ..."
 *   - nothing else changed: the end day, the keep-up line, the admin's note, the audit row and the take-down itself
 *   - grants: the sweep for service_role only; the take-down for authenticated + service_role; never anon
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD functions (expect FAILs)");
const FILE = "20261207163627_wanted_notices_say_wanted_post.sql";

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url).pathname, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const close = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, s.indexOf(";", close) + 1)}`;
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
CREATE FUNCTION public.declutter_wanted_alert_block(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_wanted_notify(u uuid, t text, b text, l text) RETURNS integer LANGUAGE sql AS
  $$ INSERT INTO public.notes VALUES (t, b); SELECT 1 $$;
CREATE FUNCTION public.declutter_wanted_hold_photos(a uuid, b uuid, c text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.declutter_wanted_match_item(a uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES ('defect', c) $$;
`);
const MIGRATION = readFileSync(new URL(`../../../supabase/migrations/${FILE}`, import.meta.url).pathname, "utf8");
if (skip) {
  await db.exec(cutFn("20261203233703_declutter_wanted_keep_up.sql", "declutter_wanted_sweep"));
  await db.exec(cutFn("20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql", "declutter_admin_take_down_wanted"));
} else {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  for (const fn of ["declutter_wanted_sweep", "declutter_admin_take_down_wanted"]) {
    ok(newestFunction(fn).file === FILE, `${fn} proved here is the newest definition`);
  }
}

const ME = "00000000-0000-4000-8000-0000000000b1";
const ADMIN = "00000000-0000-4000-8000-0000000000a1";
const SOON = "00000000-0000-4000-8000-000000000001";
const BAD = "00000000-0000-4000-8000-000000000002";
await q(`INSERT INTO public.user_roles VALUES ($1, 'admin')`, [ADMIN]);
await q(`INSERT INTO public.declutter_wanted (id, user_id, what, expires_at) VALUES ($1, $2, 'crib', now() + interval '2 days'), ($3, $2, 'stroller', now() + interval '20 days')`, [SOON, ME, BAD]);

await q(`SELECT public.declutter_wanted_sweep()`);
const notes = await q(`SELECT title, body FROM public.notes`);
const end = await q(`SELECT to_char(expires_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD') AS d FROM public.declutter_wanted WHERE id = $1`, [SOON]);
ok(Array.isArray(notes) && notes.length === 1 && notes[0].title === "Your Wanted post ends soon",
  `FTU-1305 the "ends soon" title says Your Wanted post (${JSON.stringify(notes)})`);
ok(Array.isArray(notes) && notes[0]?.body === `Your Wanted post for "crib" ends ${end[0]?.d}. Tap to keep it up 30 more days.`,
  `FTU-1305 the "ends soon" body says Your Wanted post, with the end day and the keep-up line (${JSON.stringify(notes)})`);

await q(`DELETE FROM public.notes`);
await q(`DELETE FROM public._who`);
await q(`INSERT INTO public._who VALUES ($1)`, [ADMIN]);
const r = await q(`SELECT public.declutter_admin_take_down_wanted($1, 'Selling, not asking.') AS r`, [BAD]);
const down = await q(`SELECT title, body FROM public.notes`);
ok(Array.isArray(down) && down.length === 1 && down[0].title === "Your Wanted post was taken down"
  && down[0].body === `Your Wanted post for "stroller" was taken down: Selling, not asking.`,
  `FTU-1305 the take-down notice says Your Wanted post for ... (${JSON.stringify({ r, down })})`);
const gone = await q(`SELECT status, removed_at IS NOT NULL AS removed FROM public.declutter_wanted WHERE id = $1`, [BAD]);
const audit = await q(`SELECT count(*)::int n FROM public.admin_audit_log WHERE action = 'declutter_wanted_taken_down'`);
ok(Array.isArray(gone) && gone[0]?.status === "closed" && gone[0]?.removed === true && audit[0]?.n === 1, "the take-down still closes the post and writes its audit row");
await q(`DELETE FROM public._who`);
await q(`INSERT INTO public._who VALUES ($1)`, [ME]);
const notAdmin = await q(`SELECT public.declutter_admin_take_down_wanted($1, 'x')`, [SOON]);
ok(!!notAdmin?.error && /not_admin/.test(notAdmin.error), `an ordinary account is still refused (${JSON.stringify(notAdmin)})`);

if (!skip) {
  const acl = await q(`SELECT proname, coalesce(proacl::text, '') a FROM pg_proc WHERE proname IN ('declutter_admin_take_down_wanted', 'declutter_wanted_sweep') ORDER BY 1`);
  const takeAcl = acl.find?.((x) => x.proname === "declutter_admin_take_down_wanted")?.a ?? "";
  const sweepAcl = acl.find?.((x) => x.proname === "declutter_wanted_sweep")?.a ?? "";
  ok(/authenticated=X/.test(takeAcl) && /service_role=X/.test(takeAcl) && !/(^|[{,])anon=|(^|[{,])=X/.test(takeAcl), `take-down grants unchanged (${takeAcl})`);
  ok(/service_role=X/.test(sweepAcl) && !/authenticated=|(^|[{,])anon=|(^|[{,])=X/.test(sweepAcl), `sweep is service_role only (${sweepAcl})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
