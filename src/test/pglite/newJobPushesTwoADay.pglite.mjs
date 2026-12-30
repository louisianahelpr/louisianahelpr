#!/usr/bin/env node
/**
 * PGlite proof for *_new_job_pushes_two_a_day_outside_parish.sql (JOB-549; owner 2026-12-03, decision #116): a member gets
 * at most 2 "New job posted" pushes a Louisiana day for jobs outside their own parish. The bell row always lands, a job in
 * their parish always pushes and uses up nothing, a saved-search alert is never held, yesterday does not count, and one
 * member's alerts never count for another.
 *
 *   node src/test/pglite/newJobPushesTwoADay.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/newJobPushesTwoADay.pglite.mjs # RED: before it, every one pushes
 *   MUTANT=<name> node src/test/pglite/newJobPushesTwoADay.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations: fan_out_push_on_notification (its newest restatement, then the HOM-03 edit
 * block of 20261228140254 run verbatim, as prod has it), notice_must_reach, job_reminder_kind and its rows. Stubbed:
 * get_supabase_url / get_service_role_key, net.http_post (records each push body), the tables' unrelated columns.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILE = readdirSync(DIR).find((f) => f.endsWith("_new_job_pushes_two_a_day_outside_parish.sql"));
if (!FILE) throw new Error("migration *_new_job_pushes_two_a_day_outside_parish.sql not found");
let FIX = readMigration(FILE);
const MUTANTS = {
  offbyone: ["RETURN v_far_today >= 2;", "RETURN v_far_today > 2;"],
  ownparish: ["  IF (public.new_job_notice_parish(p_link) = v_mine) IS TRUE THEN", "  IF false THEN"],
  countsown: ["     AND (public.new_job_notice_parish(n.link) = v_mine) IS NOT TRUE;", "     AND true;"],
  alltitles: ["IF p_type IS DISTINCT FROM 'job_match' OR p_title IS DISTINCT FROM 'New job posted' THEN", "IF p_type IS DISTINCT FROM 'job_match' THEN"],
  noday: ["     AND n.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago')\n", ""],
  everyone: ["   WHERE n.user_id = p_user_id\n", "   WHERE true\n"],
  noquotes: ["'^/quotes/send/(", "'^/no-such/("],
};
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: before the fix (expect FAILs)");
const { check, failures } = checker();

const rem = readMigration("20261030031059_job_reminder_choices.sql");
const table = rem.slice(rem.indexOf("CREATE TABLE IF NOT EXISTS public.job_reminder_types"), rem.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS job_reminder_types_match_key"));
const seed = rem.slice(rem.indexOf("INSERT INTO public.job_reminder_types AS t"), rem.indexOf("-- Which reminder a notification is"));
const hom = readMigration("20261228140254_homes_emergency_tells_the_landlord.sql");
const homEdit = hom.slice(hom.indexOf("DO $migrate$", hom.indexOf("small edits to the newest bodies")), hom.indexOf("$migrate$;", hom.indexOf("small edits to the newest bodies")) + "$migrate$;".length);

const NEAR = "11111111-1111-4111-8111-111111111111"; // lives in Iberia
const NONE = "22222222-2222-4222-8222-222222222222"; // no parish on file
const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA net; CREATE TABLE public.pushes (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.pushes VALUES (body) RETURNING 1::bigint $$;
CREATE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'https://x' $$;
CREATE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'k' $$;
CREATE TABLE public.profiles (user_id uuid primary key, parish text);
CREATE TABLE public.jobs (id uuid primary key default gen_random_uuid(), parish text);
CREATE TABLE public.job_quote_requests (id uuid primary key default gen_random_uuid(), parish text);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notification_preferences (user_id uuid UNIQUE, push_enabled boolean NOT NULL DEFAULT true, job_matches boolean NOT NULL DEFAULT true,
  work_status boolean NOT NULL DEFAULT true, remind_starting_soon boolean NOT NULL DEFAULT true,
  remind_finish_job boolean NOT NULL DEFAULT true, remind_payout_followups boolean NOT NULL DEFAULT true);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text, title_pref_columns jsonb, daily_max_columns jsonb);
INSERT INTO public.notification_type_pref_map (type, pref_column) VALUES ('job_match', 'job_matches');
${table}
${seed}
${newestFunctionSql("job_reminder_kind").sql}
${newestFunctionSql("notice_must_reach").sql}
${newestFunctionSql("fan_out_push_on_notification").sql}
CREATE TRIGGER fan AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fan_out_push_on_notification();
INSERT INTO public.profiles VALUES ('${NEAR}', 'Iberia'), ('${NONE}', NULL);
INSERT INTO public.notification_preferences (user_id) VALUES ('${NEAR}'), ('${NONE}');
`);
await db.exec(homEdit);
const def = async () => (await q(`SELECT pg_get_functiondef('public.fan_out_push_on_notification()'::regprocedure) d`))[0].d;
check("the starting point is prod's: the HOM-03 edit is in", (await def()).includes("notice_must_reach(NEW.type, NEW.title)"));
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applied 3x, the push function calls the cap exactly once", (await def()).split("new_job_push_past_day_cap(NEW.id").length === 2);

const pushes = async (user) => (await q(`SELECT count(*)::int c FROM public.pushes WHERE body->>'user_id' = $1`, [user]))[0].c;
const bells = async (user) => (await q(`SELECT count(*)::int c FROM public.notifications WHERE user_id = $1`, [user]))[0].c;
const clear = () => db.exec(`DELETE FROM public.notifications; DELETE FROM public.pushes;`);
/** One notice about a new job (or quote request) in `parish`, as the deliver functions write it. */
const tell = async (user, parish, { title = "New job posted", at = "now()", quote = false } = {}) => {
  const id = (await q(`INSERT INTO public.${quote ? "job_quote_requests" : "jobs"} (parish) VALUES ($1) RETURNING id`, [parish]))[0].id;
  await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, link, created_at)
    VALUES ('${user}', '${title}', 'm', 'job_match', '${quote ? "/quotes/send/" : "/home?job="}${id}', ${at})`);
};

for (let i = 0; i < 5; i++) await tell(NEAR, "Orleans");
check("5 new jobs elsewhere: 2 pushes", (await pushes(NEAR)) === 2, String(await pushes(NEAR)));
check("all 5 are in the bell", (await bells(NEAR)) === 5);
await tell(NEAR, "Iberia"); await tell(NEAR, "Iberia"); await tell(NEAR, "Iberia");
check("3 more in their own parish after that: all 3 push", (await pushes(NEAR)) === 5, String(await pushes(NEAR)));
await tell(NEAR, "Orleans", { title: "New job matches your saved search" });
check("a saved-search alert elsewhere is never held", (await pushes(NEAR)) === 6, String(await pushes(NEAR)));

await clear();
for (let i = 0; i < 4; i++) await tell(NEAR, "Iberia");
await tell(NEAR, "Orleans"); await tell(NEAR, "Orleans"); await tell(NEAR, "Orleans");
check("jobs in their parish use up nothing: 4 there + 2 elsewhere", (await pushes(NEAR)) === 6, String(await pushes(NEAR)));

await clear();
for (let i = 0; i < 3; i++) await tell(NEAR, "Orleans", { at: "now() - interval '2 days'" });
await db.exec(`DELETE FROM public.pushes;`);
await tell(NEAR, "Orleans"); await tell(NEAR, "Orleans");
check("earlier days do not count: 2 pushes today", (await pushes(NEAR)) === 2, String(await pushes(NEAR)));

await clear();
await tell(NEAR, "Orleans"); await tell(NEAR, "Orleans", { quote: true }); await tell(NEAR, "Orleans", { quote: true });
check("a quote request elsewhere counts like a job: 2 pushes for 3", (await pushes(NEAR)) === 2, String(await pushes(NEAR)));
await tell(NEAR, "Iberia", { quote: true });
check("a quote request in their parish still pushes", (await pushes(NEAR)) === 3, String(await pushes(NEAR)));
await tell(NONE, "Orleans"); await tell(NONE, null); await tell(NONE, "Iberia");
check("another member's alerts do not count; no parish on file counts as elsewhere: 2 pushes for 3", (await pushes(NONE)) === 2, String(await pushes(NONE)));

if (!SKIP) {
  const acl = (await q(`SELECT string_agg(proacl::text, ' ') a FROM pg_proc WHERE proname IN ('new_job_notice_parish', 'new_job_push_past_day_cap')`))[0].a ?? "";
  check("no EXECUTE for PUBLIC, anon or authenticated", !/(^|[{,])=X|anon=X|authenticated=X/.test(acl) && acl.includes("service_role=X"), acl);
}
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
