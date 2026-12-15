#!/usr/bin/env node
/**
 * PGlite proof for DEC-492: Declutter strike appeals (the Terms promise one per strike) and the admin tools to decide an
 * appeal or remove a strike. 20261215195441_dec492_declutter_strike_appeals_and_admin_tools.sql applied 3x.
 *
 *   node src/test/pglite/dec492StrikeAppeals.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/dec492StrikeAppeals.pglite.mjs  # RED: before it (nothing writes an appeal)
 *
 * Real: the migration's functions and declutter_active_strike_count (foundation). Stubbed: auth.uid() (a setting),
 * has_role / is_caller_banned / is_test_subject (stub tables), declutter_notify (writes a row), member_display_name.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = readdirSync(MIGDIR).find((f) => f.endsWith("_dec492_declutter_strike_appeals_and_admin_tools.sql"));
if (!NEW_FILE) throw new Error("the DEC-492 migration is missing");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const MEMBER = "d4920000-0000-4000-8000-000000000001";
const OTHER = "d4920000-0000-4000-8000-000000000002";
const ADMIN = "d4920000-0000-4000-8000-000000000003";
const ADMIN2 = "d4920000-0000-4000-8000-000000000004";
const TESTER = "d4920000-0000-4000-8000-000000000005";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.stub_banned (user_id uuid);
CREATE TABLE public.stub_test (user_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.notifications (user_id uuid, type text, title text, message text, link text);
CREATE TABLE public.declutter_strikes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, offender_side text NOT NULL, reason text NOT NULL,
  item_id uuid, given_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, removed_at timestamptz,
  removed_by uuid, appeal_note text CHECK (appeal_note IS NULL OR char_length(appeal_note) <= 1000), appeal_photo_path text,
  appealed_at timestamptz, appeal_decision text CHECK (appeal_decision IS NULL OR appeal_decision IN ('kept', 'removed')),
  appeal_decided_at timestamptz, appeal_decided_by uuid, cart_line_id uuid);
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $$;
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT public.has_role(u, r::public.app_role) $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT EXISTS (SELECT 1 FROM public.stub_banned WHERE user_id = auth.uid()) $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT EXISTS (SELECT 1 FROM public.stub_test WHERE user_id = u) $$;
CREATE FUNCTION public.member_display_name(n text, x text DEFAULT 'A neighbor') RETURNS text LANGUAGE sql AS $$ SELECT coalesce(nullif(btrim(n), ''), x) $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications VALUES (u, ty, ti, m, l) $$;
CREATE FUNCTION public.declutter_active_strike_count(p_user_id uuid) RETURNS integer LANGUAGE sql STABLE
  AS $$ SELECT count(*)::integer FROM public.declutter_strikes s WHERE s.user_id = p_user_id AND s.removed_at IS NULL AND s.expires_at > now() $$;
`);
if (!skip) {
  const sql = readFileSync(MIGDIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("the migration applies three times", true);
}

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const as = (uid) => q(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]);
const err = async (sql, params = []) => { try { await q(sql, params); return null; } catch (e) { return e.message; } };
await q(`INSERT INTO public.profiles VALUES ($1, 'Mia M.'), ($2, 'Oli O.'), ($3, 'Ada A.'), ($4, 'Ben B.'), ($5, 'Tess T.')`, [MEMBER, OTHER, ADMIN, ADMIN2, TESTER]);
await q(`INSERT INTO public.user_roles VALUES ($1, 'admin'), ($2, 'admin')`, [ADMIN, ADMIN2]);
await q(`INSERT INTO public.stub_test VALUES ($1)`, [TESTER]);
const item = (await q(`INSERT INTO public.declutter_items (title) VALUES ('Oak chair') RETURNING id`))[0].id;
const strike = async (user, extra = "") => (await q(`INSERT INTO public.declutter_strikes (user_id, offender_side, reason, item_id, expires_at${extra ? ", " + extra.split("=")[0] : ""})
  VALUES ($1, 'buyer', 'missed_checkout', $2, now() + interval '1 year'${extra ? ", " + extra.split("=")[1] : ""}) RETURNING id`, [user, item]))[0].id;
const s1 = await strike(MEMBER);
const s2 = await strike(MEMBER);
const sOther = await strike(OTHER);
const sGone = await strike(MEMBER, "removed_at=now()");
const sTest = await strike(TESTER);
const NOTE = "I paid on time, the app was down that night.";

// ── The member's appeal ──
await as(MEMBER);
check("a short note is refused (note_required)", /note_required/.test(await err(`SELECT public.declutter_appeal_strike($1, 'no', NULL)`, [s1]) ?? ""));
check("someone else's strike can't be appealed (strike_not_found)", /strike_not_found/.test(await err(`SELECT public.declutter_appeal_strike($1, $2, NULL)`, [sOther, NOTE]) ?? ""));
check("a removed strike can't be appealed", /strike_not_found/.test(await err(`SELECT public.declutter_appeal_strike($1, $2, NULL)`, [sGone, NOTE]) ?? ""));
const photo = `${MEMBER}/declutter/appeal/${s1}/a.jpg`;
check("the member may upload into their own appeal folder for their own strike",
  (await q(`SELECT public.declutter_handover_photo_access($1, true) AS ok`, [photo]).catch(() => [{ ok: false }]))[0].ok === true);
check("but not into the appeal folder of someone else's strike",
  (await q(`SELECT public.declutter_handover_photo_access($1, true) AS ok`, [`${MEMBER}/declutter/appeal/${sOther}/a.jpg`]).catch(() => [{ ok: null }]))[0].ok === false);
check("a photo that was never uploaded is refused", /photo_not_uploaded/.test(await err(`SELECT public.declutter_appeal_strike($1, $2, $3)`, [s1, NOTE, photo]) ?? ""));
await q(`INSERT INTO storage.objects VALUES ('declutter-handover', $1)`, [photo]);
const r1 = await q(`SELECT public.declutter_appeal_strike($1, $2, $3) AS r`, [s1, NOTE, photo]).catch((e) => [{ r: { error: e.message } }]);
check("the member appeals their own active strike with a note and a photo", r1[0].r?.result === "appealed", JSON.stringify(r1[0].r));
const row = (await q(`SELECT appeal_note, appeal_photo_path, appealed_at FROM public.declutter_strikes WHERE id = $1`, [s1]))[0];
check("the appeal is saved on the strike", row.appeal_note === NOTE && row.appeal_photo_path === photo && row.appealed_at !== null, JSON.stringify(row));
const told = await q(`SELECT user_id FROM public.notifications WHERE title = 'Declutter strike appeal'`);
check("every admin is told", told.length === 2 && told.some((t) => t.user_id === ADMIN) && told.some((t) => t.user_id === ADMIN2), JSON.stringify(told));
check("a double tap answers the same", (await q(`SELECT public.declutter_appeal_strike($1, $2, NULL) AS r`, [s1, NOTE]).catch(() => [{ r: {} }]))[0].r?.result === "appealed");
check("a second appeal of the same strike is refused", /strike_already_appealed/.test(await err(`SELECT public.declutter_appeal_strike($1, 'Another different note here.', NULL)`, [s1]) ?? ""));
check("no more uploads for an appealed strike",
  (await q(`SELECT public.declutter_handover_photo_access($1, true) AS ok`, [`${MEMBER}/declutter/appeal/${s1}/b.jpg`]).catch(() => [{ ok: null }]))[0].ok === false);
await as(TESTER);
await q(`DELETE FROM public.notifications`);
await q(`SELECT public.declutter_appeal_strike($1, $2, NULL)`, [sTest, NOTE]).catch(() => null);
check("a test member's appeal reaches no admin", (await q(`SELECT count(*)::int n FROM public.notifications`))[0].n === 0);

// ── The admin side ──
await as(OTHER);
check("a member can't read the appeals queue", /not_admin/.test(await err(`SELECT * FROM public.declutter_admin_strike_appeals(false)`) ?? ""));
check("a member can't remove a strike", /not_admin/.test(await err(`SELECT public.declutter_admin_remove_strike($1, 'nope')`, [s2]) ?? ""));
await as(ADMIN);
const queue = await q(`SELECT strike_id, member_name, item_title, appeal_note, active_strikes FROM public.declutter_admin_strike_appeals(false)`).catch(() => []);
check("the admin queue lists the real appeal (not the test member's)", queue.length === 1 && queue[0].strike_id === s1 && queue[0].member_name === "Mia M." && queue[0].item_title === "Oak chair" && queue[0].active_strikes === 2, JSON.stringify(queue));
check("with the test switch it lists the test member's too", (await q(`SELECT strike_id FROM public.declutter_admin_strike_appeals(true)`).catch(() => [])).length === 2);
const photoRead = (await q(`SELECT public.declutter_handover_photo_access($1, false) AS ok`, [photo]).catch(() => [{ ok: null }]))[0].ok;
check("the admin can open the appeal's photo", photoRead === true);
const member = await q(`SELECT strike_id, active FROM public.declutter_admin_member_strikes($1)`, [MEMBER]).catch(() => []);
check("the admin reads every strike of one member, active and removed", member.length === 3 && member.filter((m) => m.active).length === 2, JSON.stringify(member));
await q(`DELETE FROM public.notifications`);
const dec = await q(`SELECT public.declutter_admin_decide_strike_appeal($1, 'removed', 'The outage was on our side.') AS r`, [s1]).catch((e) => [{ r: { error: e.message } }]);
check("deciding 'removed' removes the strike", dec[0].r?.result === "removed" && dec[0].r?.active === 1, JSON.stringify(dec[0].r));
const after = (await q(`SELECT removed_at, removed_by, removed_note, appeal_decision, appeal_decided_by FROM public.declutter_strikes WHERE id = $1`, [s1]))[0];
check("the strike records who removed it, why, and the decision", after.removed_at && after.removed_by === ADMIN && after.removed_note === "The outage was on our side." && after.appeal_decision === "removed" && after.appeal_decided_by === ADMIN, JSON.stringify(after));
const memberNote = await q(`SELECT title, message FROM public.notifications WHERE user_id = $1`, [MEMBER]);
check("the member is told, with the admin's words", memberNote.length === 1 && memberNote[0].title === "Declutter strike removed" && memberNote[0].message.includes("The outage was on our side."), JSON.stringify(memberNote));
check("it is in the audit log", (await q(`SELECT count(*)::int n FROM public.admin_audit_log WHERE action = 'declutter_admin_decide_strike_appeal' AND target_id = $1`, [s1]))[0].n === 1);
check("the queue is empty once decided", (await q(`SELECT count(*)::int n FROM public.declutter_admin_strike_appeals(false)`).catch(() => [{ n: -1 }]))[0].n === 0);
check("a 'kept' decision on a decided appeal is refused", /appeal_already_decided/.test(await err(`SELECT public.declutter_admin_decide_strike_appeal($1, 'kept', 'x')`, [s1]) ?? ""));
const rm = await q(`SELECT public.declutter_admin_remove_strike($1, 'Removed by support after a call.') AS r`, [s2]).catch((e) => [{ r: { error: e.message } }]);
check("support removes a strike with a reason", rm[0].r?.result === "removed" && rm[0].r?.active === 0, JSON.stringify(rm[0].r));
check("the member is told it was removed", (await q(`SELECT count(*)::int n FROM public.notifications WHERE user_id = $1 AND message LIKE '%Removed by support after a call.%'`, [MEMBER]))[0].n === 1);
check("removing needs a reason", /note_required/.test(await err(`SELECT public.declutter_admin_remove_strike($1, '  ')`, [sOther]) ?? ""));
const adminStrike = await strike(ADMIN);
check("an admin can't remove their own strike", /not_authorized/.test(await err(`SELECT public.declutter_admin_remove_strike($1, 'mine')`, [adminStrike]) ?? ""));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
