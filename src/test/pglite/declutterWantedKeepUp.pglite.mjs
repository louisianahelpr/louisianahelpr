#!/usr/bin/env node
/**
 * PGlite proof for 20261203233703_declutter_wanted_keep_up.sql (fix queue 12-03 Q4-30, DEC-429).
 *
 *   node src/test/pglite/declutterWantedKeepUp.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterWantedKeepUp.pglite.mjs  # RED: the old functions
 *
 * NEW_MIGRATION=skip loads declutter_reopen_wanted as 20261103052255 has it and declutter_wanted_sweep as
 * 20261030225143 has it. The matching and notice helpers are stubbed to record the call.
 *   - an open post with 2 days left: declutter_reopen_wanted moves its end to 30 days from now and clears expiry_told_at
 *   - an open post with 20 days left keeps its end
 *   - the sweep's notice names the end day and says how to keep it up
 *   - grants: reopen for authenticated + service_role, the sweep for service_role only; never anon
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD functions (expect FAILs)");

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
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE TABLE public.declutter_wanted (
  id uuid PRIMARY KEY, user_id uuid, what text, status text DEFAULT 'open', closed_at timestamptz, expires_at timestamptz,
  expiry_told_at timestamptz, removed_at timestamptz, photo_added_at timestamptz, photo_paths text[] DEFAULT '{}',
  photos_cleared text[] DEFAULT '{}', photos_held text[] DEFAULT '{}');
CREATE FUNCTION public.declutter_wanted_pairs(a uuid, b uuid, c boolean) RETURNS TABLE(wanted_id uuid, item_id uuid)
  LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::uuid WHERE false $$;
CREATE FUNCTION public.declutter_wanted_record_match(a uuid, b uuid, c boolean, d boolean) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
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
const MIGRATION = readFileSync(new URL("../../../supabase/migrations/20261203233703_declutter_wanted_keep_up.sql", import.meta.url).pathname, "utf8");
if (skip) {
  await db.exec(cutFn("20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql", "declutter_reopen_wanted"));
  await db.exec(cutFn("20261030225143_declutter_wanted_report_block_photo_check.sql", "declutter_wanted_sweep"));
} else {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  for (const fn of ["declutter_reopen_wanted", "declutter_wanted_sweep"]) {
    ok(newestFunction(fn).file === "20261203233703_declutter_wanted_keep_up.sql", `${fn} proved here is the newest definition`);
  }
}

const ME = "00000000-0000-4000-8000-0000000000b1";
const SOON = "00000000-0000-4000-8000-000000000001";
const LATER = "00000000-0000-4000-8000-000000000002";
await q(`INSERT INTO public._who VALUES ($1)`, [ME]);
// Fri, Dec 4 2026 is the end used for the notice wording check below.
await q(`INSERT INTO public.declutter_wanted (id, user_id, what, expires_at) VALUES ($1, $2, 'crib', now() + interval '2 days'), ($3, $2, 'stroller', now() + interval '20 days')`, [SOON, ME, LATER]);

// The sweep first, while the post is 2 days from its end.
await q(`SELECT public.declutter_wanted_sweep()`);
const notes = await q(`SELECT title, body FROM public.notes`);
const end = await q(`SELECT to_char(expires_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD') AS d FROM public.declutter_wanted WHERE id = $1`, [SOON]);
const want = `Your Wanted for "crib" ends ${end[0]?.d}. Tap to keep it up 30 more days.`;
ok(Array.isArray(notes) && notes.length === 1 && notes[0].title === "Your Wanted ends soon" && notes[0].body === want,
  `DEC-429 the notice names the end day and says how to keep it up (${JSON.stringify(notes)})`);

const before = await q(`SELECT expires_at, expiry_told_at FROM public.declutter_wanted WHERE id = $1`, [SOON]);
const r1 = await q(`SELECT public.declutter_reopen_wanted($1) AS until`, [SOON]);
const after = await q(`SELECT expires_at, expiry_told_at, (expires_at > now() + interval '29 days') AS moved FROM public.declutter_wanted WHERE id = $1`, [SOON]);
ok(Array.isArray(after) && after[0]?.moved === true && after[0]?.expiry_told_at === null && before[0]?.expiry_told_at !== null,
  `DEC-429 an open post with 2 days left is kept up 30 more days and can be told again (${JSON.stringify({ r1, after })})`);

const later0 = await q(`SELECT expires_at FROM public.declutter_wanted WHERE id = $1`, [LATER]);
await q(`SELECT public.declutter_reopen_wanted($1)`, [LATER]);
const later1 = await q(`SELECT expires_at FROM public.declutter_wanted WHERE id = $1`, [LATER]);
ok(Array.isArray(later1) && String(later1[0]?.expires_at) === String(later0[0]?.expires_at), "an open post with 20 days left keeps its end");

if (!skip) {
  const acl = await q(`SELECT proname, coalesce(proacl::text, '') a FROM pg_proc WHERE proname IN ('declutter_reopen_wanted', 'declutter_wanted_sweep') ORDER BY 1`);
  const reopenAcl = acl.find?.((x) => x.proname === "declutter_reopen_wanted")?.a ?? "";
  const sweepAcl = acl.find?.((x) => x.proname === "declutter_wanted_sweep")?.a ?? "";
  ok(/authenticated=X/.test(reopenAcl) && /service_role=X/.test(reopenAcl) && !/(^|[{,])anon=|(^|[{,])=X/.test(reopenAcl), `reopen grants unchanged (${reopenAcl})`);
  ok(/service_role=X/.test(sweepAcl) && !/authenticated=|(^|[{,])anon=|(^|[{,])=X/.test(sweepAcl), `sweep is service_role only (${sweepAcl})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
