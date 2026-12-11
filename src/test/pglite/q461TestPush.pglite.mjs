#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_test_push_checks_the_device.sql (fix queue 12-03 Q4-61, JOB-611): the member's own "Send
 * a test" push is not held back by the unrelated "Helpr's progress" switch; Push off still holds it; any other 'info'
 * row still follows its category.
 *
 *   node src/test/pglite/q461TestPush.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461TestPush.pglite.mjs # RED: fan_out_push_on_notification before it
 *   MUTANT=<name> node src/test/pglite/q461TestPush.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped): fan_out_push_on_notification (newest before the fix,
 * then the fix), job_reminder_kind and the job_reminder_types rows (20261030031059). Stubbed, and said so:
 * get_supabase_url / get_service_role_key (fixed values), net.http_post (records each push body).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_test_push_checks_the_device.sql"));
if (!FILE) throw new Error("migration *_q4_61_test_push_checks_the_device.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // every 'info' row skips its category
  allinfo: ["  ELSIF NEW.type = 'info' AND NEW.title = 'Test from Helpr' THEN", "  ELSIF NEW.type = 'info' THEN"],
  // the test row is still gated on its category
  gated: ["  ELSIF NEW.type = 'info' AND NEW.title = 'Test from Helpr' THEN", "  ELSIF false THEN"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: before the fix (expect FAILs)`);
const { check, failures } = checker();

const U = "11111111-1111-4111-8111-111111111111";
const fan = newestFunctionSql("fan_out_push_on_notification", VERSION);
const kind = newestFunctionSql("job_reminder_kind");
const rem = readMigration("20261030031059_job_reminder_choices.sql");
const table = rem.slice(rem.indexOf("CREATE TABLE IF NOT EXISTS public.job_reminder_types"), rem.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS job_reminder_types_match_key"));
const seed = rem.slice(rem.indexOf("INSERT INTO public.job_reminder_types AS t"), rem.indexOf("-- Which reminder a notification is"));

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA net; CREATE TABLE public.pushes (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.pushes VALUES (body) RETURNING 1::bigint $$;
CREATE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'https://x' $$;
CREATE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'k' $$;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text);
CREATE TABLE public.notification_preferences (user_id uuid UNIQUE, push_enabled boolean NOT NULL DEFAULT true,
  work_status boolean NOT NULL DEFAULT true, remind_starting_soon boolean NOT NULL DEFAULT true,
  remind_finish_job boolean NOT NULL DEFAULT true, remind_payout_followups boolean NOT NULL DEFAULT true);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text);
INSERT INTO public.notification_type_pref_map VALUES ('info', 'work_status');
${table}
${seed}
${kind.sql}
${fan.sql}
CREATE TRIGGER fan AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fan_out_push_on_notification();
-- "Helpr's progress" OFF, Push ON.
INSERT INTO public.notification_preferences (user_id, work_status) VALUES ('${U}', false);
`);
console.log(`real chain: ${fan.file}, ${kind.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const pushes = async () => (await q(`SELECT body FROM public.pushes`)).map((r) => r.body.title);
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type) VALUES ('${U}', 'Test from Helpr', 'This is a test.', 'info')`);
check("JOB-611: the test push goes out with 'Helpr's progress' off", (await pushes()).includes("Test from Helpr"), JSON.stringify(await pushes()));
await db.exec(`INSERT INTO public.notifications (user_id, title, message, type) VALUES ('${U}', 'Helpr finished', 'Done.', 'info')`);
check("any other 'info' row still follows 'Helpr's progress' (off: no push)", !(await pushes()).includes("Helpr finished"), JSON.stringify(await pushes()));
await db.exec(`DELETE FROM public.pushes; UPDATE public.notification_preferences SET push_enabled = false;
  INSERT INTO public.notifications (user_id, title, message, type) VALUES ('${U}', 'Test from Helpr', 'This is a test.', 'info')`);
check("JOB-611: Push off still holds the test push (create-notification says so)", (await pushes()).length === 0, JSON.stringify(await pushes()));
const acl = (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'fan_out_push_on_notification'`))[0]?.a ?? "";
check("no EXECUTE for PUBLIC, anon or authenticated", MODE === "skip" || !/(^|[{,])=X|anon=X|authenticated=X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
