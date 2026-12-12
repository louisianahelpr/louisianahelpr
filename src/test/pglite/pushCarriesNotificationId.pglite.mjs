#!/usr/bin/env node
/**
 * PGlite proof for *_push_carries_notification_id.sql (DEC-476): the push fan-out sends the notice's own id
 * ('notification_id'), so the app's tap can mark that row read. Everything else the gate does is unchanged
 * (a switched-off kind still sends nothing).
 *
 *   node src/test/pglite/pushCarriesNotificationId.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/pushCarriesNotificationId.pglite.mjs # RED: before it (no id in the body)
 *
 * The real functions, read from the migrations (never retyped): fan_out_push_on_notification (newest before the fix,
 * then the fix), job_reminder_kind and the job_reminder_types rows (20261030031059), the daily-cap and title-routing
 * columns (20261212055843, 20261212072719, run as written). Stubbed, and said so: get_supabase_url /
 * get_service_role_key (fixed values), net.http_post (records each push body).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_push_carries_notification_id.sql"));
if (!FILE) throw new Error("migration *_push_carries_notification_id.sql not found");
const VERSION = FILE.slice(0, 14);
const MODE = process.env.NEW_MIGRATION ?? "";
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
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.notification_preferences (user_id uuid UNIQUE, push_enabled boolean NOT NULL DEFAULT true,
  work_status boolean NOT NULL DEFAULT true, remind_starting_soon boolean NOT NULL DEFAULT true,
  remind_finish_job boolean NOT NULL DEFAULT true, remind_payout_followups boolean NOT NULL DEFAULT true,
  declutter_wanted boolean NOT NULL DEFAULT true, declutter_price_drops boolean NOT NULL DEFAULT true,
  messages boolean NOT NULL DEFAULT true, declutter_sales boolean NOT NULL DEFAULT true);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text);
INSERT INTO public.notification_type_pref_map VALUES ('info', 'work_status'), ('declutter_wanted', 'declutter_wanted'), ('declutter_price_drops', 'declutter_price_drops'),
  ('declutter_sales', 'declutter_sales');
${table}
${seed}
${kind.sql}
${fan.sql}
CREATE TRIGGER fan AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fan_out_push_on_notification();
INSERT INTO public.notification_preferences (user_id) VALUES ('${U}');
`);
// The columns and the gate as main has them before this file: the daily cap, then the title routing, run as written.
await db.exec(readMigration("20261212055843_notice_daily_max_for_alerts.sql"));
await db.exec(readMigration("20261212072719_declutter_chat_push_switch_in_type_map.sql"));
console.log(`before: ${fan.file}`);
if (MODE !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(readMigration(FILE));
  console.log(`then ${FILE}, applied 3x`);
}

const [row] = await q(`INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ($1, 'Buyer paid', 'm', 'declutter_sales', '/declutter?tab=selling') RETURNING id`, [U]);
const [push] = await q(`SELECT body FROM public.pushes`);
check("the notice pushes once", !!push);
check("the push names its notice (notification_id = the row's id)", push?.body?.notification_id === row.id, JSON.stringify(push?.body ?? null));
check("the rest of the body is unchanged (title, link, thread_id)", push?.body?.title === "Buyer paid" && push?.body?.link === "/declutter?tab=selling" && push?.body?.thread_id === "declutter_sales");

await db.exec(`DELETE FROM public.pushes; UPDATE public.notification_preferences SET declutter_sales = false;`);
await q(`INSERT INTO public.notifications (user_id, title, message, type) VALUES ($1, 'Buyer paid', 'm', 'declutter_sales')`, [U]);
check("a switched-off kind still sends no push", (await q(`SELECT count(*)::int c FROM public.pushes`))[0].c === 0);

const acl = (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'fan_out_push_on_notification'`))[0]?.a ?? "";
check("no EXECUTE for PUBLIC, anon or authenticated", !/(^|[{,])=X|anon=X|authenticated=X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
