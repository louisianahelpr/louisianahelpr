#!/usr/bin/env node
/**
 * PGlite proof for JOB-575 (20261222070102): a new member report is type admin_report, whose push switch is on by
 * default; other member activity stays admin_activity (push off); a test reporter and an admin's own report ring
 * nobody; a second report inside 10 minutes rewrites the one notice.
 *
 *   node src/test/pglite/job575AdminReportPush.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/job575AdminReportPush.pglite.mjs # RED
 *
 * The helper, the report trigger function and the switches come from the migrations. Stubbed: is_test_subject
 * (profiles.is_seed only) and admin_activity_name (the full name).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const read = (f) => readFileSync(MIG + f, "utf8");
const cut = (sql, from, to) => {
  const s = sql.indexOf(from);
  if (s < 0) throw new Error(`${from} not found`);
  return sql.slice(s, sql.indexOf(to, s) + to.length);
};
const bell = read("20261112061000_admin_activity_bell.sql");
const reportFn = read("20261217110010_report_bell_names_the_kind.sql");
const NEW = read("20261222070102_admin_report_push.sql");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-00000000000${n}`;
const BEN = U(1), OWNER = U(2), SEED = U(3), ANA = U(4);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.user_roles (user_id uuid, role text);
  CREATE FUNCTION public.has_role(p uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p AND role = r) $f$;
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = p AND is_seed) $f$;
  CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT n $f$;
  CREATE FUNCTION public.admin_activity_name(p uuid) RETURNS text LANGUAGE sql STABLE AS
    $f$ SELECT full_name FROM public.profiles WHERE user_id = p $f$;
  CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, push_enabled boolean DEFAULT true);
  CREATE TABLE public.notification_type_pref_map (type text PRIMARY KEY, pref_column text, description text);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text,
    type text, link text, actor_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT notifications_type_check CHECK (type IN ('info')));
  CREATE TABLE public.reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid, reported_type text, reason text);
  ${cut(bell, "ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS admin_activity", "description = EXCLUDED.description;")}
  ${cut(bell, "CREATE TABLE IF NOT EXISTS public.admin_activity_last", ");")}
  ${cut(bell, "CREATE OR REPLACE FUNCTION public.admin_activity_notice(", "$fn$;")}
  ${cut(reportFn, "CREATE OR REPLACE FUNCTION public.admin_activity_on_report()", "$fn$;")}
  CREATE TRIGGER t AFTER INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_report();
  INSERT INTO public.profiles VALUES ('${BEN}', 'Ben L.', false), ('${ANA}', 'Ana R.', false), ('${OWNER}', 'Owner', false), ('${SEED}', 'Seed', true);
  INSERT INTO public.user_roles VALUES ('${OWNER}', 'admin');
  INSERT INTO public.notification_preferences (user_id) VALUES ('${OWNER}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(NEW);

const rows = async () => (await db.query(`SELECT title, message, type, read FROM public.notifications ORDER BY created_at`)).rows;
const report = (who) => db.exec(`INSERT INTO public.reports (reporter_id, reported_type, reason) VALUES ('${who}', 'user', 'Unsafe')`);
/** The switch fan_out_push_on_notification reads for a type: the map's column on the admin's own row. */
const pushes = async (type) => {
  const col = (await db.query(`SELECT pref_column AS c FROM public.notification_type_pref_map WHERE type = $1`, [type])).rows[0]?.c;
  return col ? (await db.query(`SELECT ${col} AS v FROM public.notification_preferences WHERE user_id = '${OWNER}'`)).rows[0].v : null;
};

await report(SEED);
check((await rows()).length === 0, "a test reporter rings nobody");
await report(OWNER);
check((await rows()).length === 0, "an admin's own report rings nobody");
await report(BEN);
let r = await rows();
check(r.length === 1 && r[0].type === "admin_report" && r[0].message === "Ben L. reported a member · Unsafe", `a report is admin_report -> ${JSON.stringify(r)}`);
check(r.length === 1 && (await pushes(r[0].type)) === true, "its push switch is on for an admin who never touched it");
await db.exec(`UPDATE public.notifications SET read = true`);
await report(BEN);
r = await rows();
check(r.length === 1 && r[0].message === "Ben L. filed 2 reports" && r[0].read === false, `a second report rewrites the notice -> ${JSON.stringify(r)}`);
await report(ANA);
check((await rows()).length === 2, "another member's report is its own notice");
await db.exec(`DELETE FROM public.notifications; SELECT public.admin_activity_notice('${BEN}', NULL, 'job_post', 'New job', 'Ben L. posted Mow', '/admin')`);
r = await rows();
check(r.length === 1 && r[0].type === "admin_activity" && (await pushes("admin_activity")) === false, "a job post stays admin_activity, push off");
const mail = await db.query(`SELECT email_admin_report AS v FROM public.notification_preferences`).then((x) => x.rows[0].v, () => null);
check(mail === false, "email stays off by default");
const g = (await db.query(`SELECT has_function_privilege('authenticated', 'public.admin_activity_notice(uuid, uuid, text, text, text, text, text)', 'EXECUTE') AS a`)).rows[0];
check(process.env.NEW_MIGRATION === "skip" || g.a === false, "no member may call the helper");

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
