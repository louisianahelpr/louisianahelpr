#!/usr/bin/env node
/**
 * FTU-1652 PGlite proof for 20261222200200_final_warning_ends_after_90_days.sql.
 *
 *   node src/test/pglite/finalWarningEnds.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/finalWarningEnds.pglite.mjs   # RED: the sweep before it
 *
 * Not modelled: RLS and the profiles triggers.
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const UNDER_TEST = "20261222200200_final_warning_ends_after_90_days.sql";
const FIXED = (process.env.NEW_MIGRATION ?? "") !== "skip";
if (!FIXED) console.log("NEW_MIGRATION=skip: the definitions before the fix (expect FAILs)");


let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
  AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE
  AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $f$;
CREATE FUNCTION public.lift_ban_settlement_review(uuid, uuid, text) RETURNS jsonb LANGUAGE sql
  AS $f$ SELECT jsonb_build_object('lifted', false) $f$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, email text, ban_status text DEFAULT 'active',
  auto_suspended_until timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), read boolean, user_id uuid, type text,
  title text, message text, link text, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, violation_type text NOT NULL,
  description text, reported_by uuid, action_taken text NOT NULL DEFAULT 'warning', created_at timestamptz DEFAULT now(),
  review_due_at timestamptz);
CREATE TABLE public.user_bans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, ban_type text NOT NULL,
  reason text NOT NULL, banned_by uuid NOT NULL, expires_at timestamptz, is_active boolean DEFAULT true);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_id text, target_type text, details jsonb);
CREATE TABLE public.cron_defects (job text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql
  AS $f$ INSERT INTO public.cron_defects VALUES ($1, $2, $3) $f$;
`);
const BEFORE = "20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql";
if (FIXED) {
  const sql = readFileSync(MIG_DIR + UNDER_TEST, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
} else {
  const sql = readFileSync(MIG_DIR + BEFORE, "utf8");
  const at = sql.indexOf("CREATE OR REPLACE FUNCTION public.sweep_expired_auto_bans");
  await db.exec(sql.slice(at, sql.indexOf("\n$$;", at) + 4));
}

const U = (n) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const add = async (n, status, rows, until = "NULL") => {
  await db.exec(`INSERT INTO public.profiles VALUES ('${U(n)}', 'T', 't@x.test', '${status}', ${until})`);
  for (const [type, action, days] of rows) {
    await db.exec(`INSERT INTO public.user_violations (user_id, violation_type, action_taken, created_at)
      VALUES ('${U(n)}', '${type}', '${action}', now() - interval '${days} days')`);
  }
};
const status = async (n) => (await db.query(`SELECT ban_status FROM public.profiles WHERE user_id = $1`, [U(n)])).rows[0].ban_status;
const told = async (n) => (await db.query(`SELECT title FROM public.notifications WHERE user_id = $1`, [U(n)])).rows.map((r) => r.title);

await add(1, "final_warning", [["job_denial", "warning", 91]]);
await add(2, "final_warning", [["job_denial", "warning", 89]]);
await add(3, "final_warning", [["job_denial", "warning", 200], ["no_show", "warning", 10]]);
await add(4, "final_warning", [["job_denial", "warning", 91], ["low_ratings", "warning", 2], ["job_denial", "forgiven_elite_shield", 3], ["off_platform", "review_dismissed", 4]]);
await add(5, "final_warning", [["job_denial", "warning", 120], ["off_platform", "pending_ban_review", 100]]);
await add(6, "final_warning", []);
await add(7, "temp_banned", [["job_denial", "temp_ban", 120]], "now() + interval '3 days'");
await add(8, "permanently_banned", [["job_denial", "warning", 400]]);
await add(9, "temp_banned", [["job_denial", "temp_ban", 8]], "now() - interval '1 minute'");

const as = async (n) => {
  if (!FIXED) return undefined;
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [n ? U(n) : ""]);
  const v = (await db.query(`SELECT public.my_final_warning_until() AS v, now() AS n`)).rows[0];
  await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  return v.v === null ? null : Math.round((v.v - v.n) / 86400000);
};
check("a member on a final warning reads their own end date, 90 days after the newest strike", (await as(2)) === 1 && (await as(3)) === 80, `${await as(2)}, ${await as(3)}`);
check("no date for a suspended member, a member with an open review, no strike row, or nobody signed in",
  (await as(7)) === null && (await as(5)) === null && (await as(6)) === null && (await as(0)) === null);

const released = (await db.query(`SELECT public.sweep_expired_auto_bans() AS n`)).rows[0].n;
check("90 days with no new strike ends the warning", (await status(1)) === "active");
check("... and the member is told", (await told(1)).join() === "Your final warning is over", JSON.stringify(await told(1)));
check("89 days is not 90", (await status(2)) === "final_warning" && (await told(2)).length === 0);
check("a new strike starts the 90 days again", (await status(3)) === "final_warning");
check("a low-rating note, a forgiven strike and a dismissed review are not new strikes", (await status(4)) === "active");
check("an open ban review keeps the warning", (await status(5)) === "final_warning");
check("a warning with no strike to count from stays", (await status(6)) === "final_warning");
check("a running suspension and a permanent ban are never touched", (await status(7)) === "temp_banned" && (await status(8)) === "permanently_banned");
check("control: a finished suspension still opens as before", (await status(9)) === "active" && (await told(9)).join() === "Your account is open again");
check("the sweep counts every account it opened", released === 3, `returned ${released}`);
check("no cron defect logged", (await db.query(`SELECT count(*)::int AS n FROM public.cron_defects`)).rows[0].n === 0);
await db.query(`SELECT public.sweep_expired_auto_bans()`);
check("a second run says nothing twice", (await told(1)).length === 1 || !FIXED);
if (FIXED) {
  const can = async (r, f) => (await db.query(`SELECT has_function_privilege('${r}', 'public.${f}', 'EXECUTE') AS v`)).rows[0].v;
  check("only the member's own read is open to the app",
    (await can("authenticated", "my_final_warning_until()")) && !(await can("anon", "my_final_warning_until()"))
    && !(await can("authenticated", "final_warning_ends_at(uuid)")) && !(await can("authenticated", "sweep_expired_auto_bans()")));
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
