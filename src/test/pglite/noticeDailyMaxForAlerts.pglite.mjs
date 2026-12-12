#!/usr/bin/env node
/**
 * PGlite proof for *_notice_daily_max_for_alerts.sql (Vinted vs Declutter 12-11 #16): a member's "most a day" for
 * saved-search alerts and price-drop alerts caps the PUSHES that day; the bell rows still land; NULL (the default)
 * pushes every one; other kinds (a Wanted reply, an offer) are never capped; only 1, 2, 5, 10 or 20 are accepted.
 *
 *   node src/test/pglite/noticeDailyMaxForAlerts.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/noticeDailyMaxForAlerts.pglite.mjs # RED: before it (no cap, no columns)
 *   MUTANT=<name> node src/test/pglite/noticeDailyMaxForAlerts.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped): fan_out_push_on_notification (newest before the fix,
 * then the fix), job_reminder_kind and the job_reminder_types rows (20261030031059). Stubbed, and said so:
 * get_supabase_url / get_service_role_key (fixed values), net.http_post (records each push body).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_notice_daily_max_for_alerts.sql"));
if (!FILE) throw new Error("migration *_notice_daily_max_for_alerts.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
// A later migration that restates fan_out_push_on_notification (2026-12-12: 20261212072719 adds the type map's title_pref_columns)
// is the definition prod ends on: it is applied 3x after this file, and the cap must still hold through it.
// 2026-12-12 (DEC-476): 20261212174946 restates it again (the push carries its notice id). Every restatement after this
// file is applied in order, each 3x, so a later one that relies on an earlier one's column (title_pref_columns) runs.
const FINAL_FILE = newestFunctionSql("fan_out_push_on_notification").file;
const LATER_FILES = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname)
  .filter((f) => f.endsWith(".sql") && f > FILE && readMigration(f).includes("CREATE OR REPLACE FUNCTION public.fan_out_push_on_notification("))
  .sort();
let LATER = LATER_FILES.map((f) => readMigration(f)).join("\n");
const MUTANTS = {
  // the cap counts one too many (sends max + 1)
  offbyone: ["    IF v_sent_today >= v_daily_max THEN", "    IF v_sent_today > v_daily_max THEN"],
  // every declutter_wanted row is capped, Wanted replies included
  allwanted: ["jsonb_build_object('New item matches your saved search', 'saved_search_daily_max')", "jsonb_build_object('*', 'saved_search_daily_max')"],
  // the price-drop cap reads the saved-search column
  wrongcol: ["jsonb_build_object('*', 'price_drop_daily_max')", "jsonb_build_object('*', 'saved_search_daily_max')"],
  // a per-title cap counts every notice of the type (a Wanted reply would use up the saved-search cap)
  // a bad map column aborts the notification insert
  nocatch: ["    EXCEPTION WHEN undefined_column THEN", "    EXCEPTION WHEN division_by_zero THEN"],
  anytitle: ["       AND (v_daily_any_title OR n.title = NEW.title)", "       AND true"],
  // yesterday's alerts count against today
  // the newest definition loses the type map's title routing (20261212072719): chat alerts follow Buying & selling
  notitle: ["SELECT COALESCE(title_pref_columns ->> NEW.title, pref_column) INTO pref_col", "SELECT pref_column INTO pref_col"],
  noday: ["       AND n.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago');", "       AND true;"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !(FIX.includes(from) || LATER.includes(from))) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  // Every later restatement carries the anchor: each is mutated, or the newest (applied last) would undo the mutant.
  LATER = LATER.replaceAll(from, to);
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
console.log(`real chain: ${fan.file}, ${kind.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);
if (MODE !== "skip" && LATER) {
  for (let i = 0; i < 3; i++) await db.exec(LATER);
  console.log(`then the later definitions, applied 3x in order: ${LATER_FILES.join(", ")} (newest: ${FINAL_FILE})`);
}
const has = async (col) => (await q(`SELECT 1 FROM information_schema.columns WHERE table_name = 'notification_preferences' AND column_name = $1`, [col])).length > 0;
const set = async (sql) => { if (await has("price_drop_daily_max")) await db.exec(`UPDATE public.notification_preferences SET ${sql}`); };

const SAVED = "New item matches your saved search";
const pushCount = async (title) => (await q(`SELECT count(*)::int c FROM public.pushes WHERE body->>'title' = $1`, [title]))[0].c;
const send = async (type, title, n, at = "now()") => {
  for (let i = 0; i < n; i++) await db.exec(`INSERT INTO public.notifications (user_id, title, message, type, created_at) VALUES ('${U}', '${title}', 'm', '${type}', ${at})`);
};

// Default (NULL): every alert pushes.
await send("declutter_price_drops", "Price dropped", 3);
check("no cap chosen: all 3 price-drop pushes go out", (await pushCount("Price dropped")) === 3, String(await pushCount("Price dropped")));

// Price drops capped at 2: yesterday's do not count; today, 2 pushes then none.
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.pushes;`);
await set("price_drop_daily_max = 2");
await send("declutter_price_drops", "Price dropped", 4, "now() - interval '2 days'");
await db.exec(`DELETE FROM public.pushes;`);
await send("declutter_price_drops", "Price dropped", 5);
check("price drops capped at 2: 2 pushes today (yesterday's alerts do not count)", (await pushCount("Price dropped")) === 2, String(await pushCount("Price dropped")));
check("every capped alert still lands in the bell", (await q(`SELECT count(*)::int c FROM public.notifications WHERE type = 'declutter_price_drops'`))[0].c === 9);

// Saved searches capped at 1; a Wanted reply (same kind, other title) is never capped; price-drop cap is separate.
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.pushes;`);
await set("price_drop_daily_max = NULL, saved_search_daily_max = 1");
await send("declutter_wanted", "Someone has your Wanted item", 3);
await send("declutter_wanted", SAVED, 3);
await send("declutter_price_drops", "Price dropped", 2);
check("saved searches capped at 1: 1 push (Wanted replies earlier today do not use it up)", (await pushCount(SAVED)) === 1, String(await pushCount(SAVED)));
check("a Wanted reply is not a saved-search alert: all 3 push", (await pushCount("Someone has your Wanted item")) === 3, String(await pushCount("Someone has your Wanted item")));
check("the saved-search cap leaves price drops alone: 2 push", (await pushCount("Price dropped")) === 2, String(await pushCount("Price dropped")));

// A map row naming a column that does not exist never stops the bell row (no cap, a warning).
if (MODE !== "skip") {
  await db.exec(`DELETE FROM public.notifications; DELETE FROM public.pushes;
    UPDATE public.notification_type_pref_map SET daily_max_columns = '{"*": "no_such_column"}' WHERE type = 'declutter_price_drops';`);
  let threw = "";
  try { await send("declutter_price_drops", "Price dropped", 2); } catch (e) { threw = String(e); }
  check("a bad cap column: the bell rows land and both push", !threw && (await pushCount("Price dropped")) === 2, threw || String(await pushCount("Price dropped")));
}

// The newest definition keeps the title routing too (20261212072719, FTUD-147): a Declutter chat alert's push follows
// "New messages", any other sales notice follows "Buying & selling". Only when that later file exists.
if (LATER && MODE !== "skip") {
  await db.exec(`DELETE FROM public.notifications; DELETE FROM public.pushes;
    UPDATE public.notification_preferences SET messages = false, declutter_sales = true;`);
  await send("declutter_sales", "Unread message", 1);
  await send("declutter_sales", "Buyer paid", 1);
  check("title routing: a chat alert with New messages off does not push", (await pushCount("Unread message")) === 0, String(await pushCount("Unread message")));
  check("title routing: another sales notice follows Buying & selling (on): pushed", (await pushCount("Buyer paid")) === 1, String(await pushCount("Buyer paid")));
  await db.exec(`DELETE FROM public.pushes; UPDATE public.notification_preferences SET messages = true, declutter_sales = false;`);
  await send("declutter_sales", "Unread message", 1);
  await send("declutter_sales", "Buyer paid", 1);
  check("title routing: a chat alert with New messages on and Buying & selling off: pushed", (await pushCount("Unread message")) === 1, String(await pushCount("Unread message")));
  check("title routing: another sales notice with Buying & selling off does not push", (await pushCount("Buyer paid")) === 0, String(await pushCount("Buyer paid")));
}

// Only 1, 2, 5, 10, 20 or NULL.
let refused = false;
try { await db.exec(`UPDATE public.notification_preferences SET saved_search_daily_max = 3`); } catch { refused = true; }
check("3 a day is refused (only 1, 2, 5, 10, 20 or all)", MODE !== "skip" && refused);

const acl = (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'fan_out_push_on_notification'`))[0]?.a ?? "";
check("no EXECUTE for PUBLIC, anon or authenticated", MODE === "skip" || !/(^|[{,])=X|anon=X|authenticated=X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
