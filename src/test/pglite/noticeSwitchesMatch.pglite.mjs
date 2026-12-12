#!/usr/bin/env node
/**
 * PGlite proof for *_notice_switches_match_what_they_send (fix queue 1203 Q4-48: DEC-470, FTU-0488).
 *
 *   node src/test/pglite/noticeSwitchesMatch.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=first node src/test/pglite/noticeSwitchesMatch.pglite.mjs # RED: only the first migration, not the sale-check follow-up
 *   NEW_MIGRATION=skip node src/test/pglite/noticeSwitchesMatch.pglite.mjs # RED: the chain before it
 *   MUTANT=<name> node src/test/pglite/noticeSwitchesMatch.pglite.mjs      # each must FAIL
 *
 * The real chain, read from the migrations (never retyped): send_notice_email and email_declutter_notice (newest
 * before this migration), and with NEW_MIGRATION=skip trg_email_declutter_notice as 20261206145639 created it and the
 * info/success pref-map rows as 20260903012715 seeded them. Stubbed, and said so: is_test_member (a fixed test id);
 * get_supabase_url / get_service_role_key (fixed strings); net.http_post (records each call: the real one queues
 * send-notification-email); log_notification; declutter_items (the question branch reads it).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_notice_switches_match_what_they_send.sql"));
if (!FILE) throw new Error("migration *_notice_switches_match_what_they_send.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
// The follow-up that adds "Your sale is waiting for a check" (restates the trigger again).
const FILE2 = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_48_sale_waiting_for_check_emailed.sql"));
if (!FILE2) throw new Error("migration *_q4_48_sale_waiting_for_check_emailed.sql not found");
let FIX2 = readMigration(FILE2);
const MUTANTS = {
  // the listing branch is not there
  nolistings: ["       OR (NEW.type = 'declutter_listings'", "       OR (false"],
  // every listing notice is emailed, price tips and all
  alllistings: ["           AND NEW.title IN ('Your listing is waiting for a check', 'Your listing needs a change',", "           AND NEW.title NOT IN ('',"],
  // the follow-up leaves the sale-check title out again
  nosalecheck: ["'Your listing came down', 'Your listing was taken down',\n                             'Your sale is waiting for a check'", "'Your listing came down', 'Your listing was taken down'"],
  // info stays on Helpr's progress
  infowork: ["  ('info',    'system_alerts',", "  ('info',    'work_status',"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !(FIX.includes(from) || FIX2.includes(from))) throw new Error(`mutant ${m}: anchor not found`);
  if (FIX2.includes(from)) FIX2 = FIX2.replace(from, to);
  else FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the chain before the fix (expect FAILs)`);
const { check, failures } = checker();

const SELLER = "a0000000-0000-0000-0000-000000000002";
const TESTER = "a0000000-0000-0000-0000-000000000003";

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`
  create schema auth; create schema net;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${SELLER}'), ('${TESTER}');
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false);
  insert into public.profiles values ('${SELLER}', 'Sam Seller', false), ('${TESTER}', 'Test T', true);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text,
    message text, link text, job_id uuid, declutter_ref uuid, created_at timestamptz default now());
  create table public.net_calls (id serial primary key, url text, body jsonb);
  create table public.notification_logs (user_id uuid, category text, channel text, status text, subject text, job_id uuid, error text);
  create table public.notification_type_pref_map (type text primary key, pref_column text not null, description text);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as
    $f$ insert into public.net_calls (url, body) values (url, body) returning id::bigint $f$;
  create function public.get_supabase_url() returns text language sql stable as $f$ select 'https://x.supabase.co' $f$;
  create function public.get_service_role_key() returns text language sql stable as $f$ select 'k' $f$;
  create function public.log_notification(_user_id uuid, _category text, _channel text, _status text, _subject text default null,
    _job_id uuid default null, _error text default null, _message_id text default null) returns void language sql as
    $f$ insert into public.notification_logs values (_user_id, _category, _channel, _status, _subject, _job_id, _error) $f$;
  create function public.is_test_member(p uuid) returns boolean language sql stable as $f$ select p = '${TESTER}'::uuid $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text);
`);
for (const n of ["send_notice_email", "email_declutter_notice"]) await db.exec(newestFunctionSql(n, VERSION).sql);
// The pref-map rows as 20260903012715 seeded them (info and success on work_status, warning on system_alerts).
await db.exec(`insert into public.notification_type_pref_map values
  ('info', 'work_status', 'old'), ('success', 'work_status', 'old'), ('warning', 'system_alerts', 'old');`);
if (MODE === "skip") {
  const prior = readMigration("20261206145639_declutter_question_emails.sql");
  const start = prior.indexOf("DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;");
  const end = prior.indexOf("EXECUTE FUNCTION public.email_declutter_notice();", start) + "EXECUTE FUNCTION public.email_declutter_notice();".length;
  await db.exec(prior.slice(start, end));
} else {
  for (let i = 0; i < 3; i++) await db.exec(FIX);
  // NEW_MIGRATION=first: only the first migration (the chain before the follow-up).
  if (MODE !== "first") for (let i = 0; i < 3; i++) await db.exec(FIX2);
}

const count = async () => Number((await q("select count(*)::int n from public.net_calls"))[0].n);
const notify = (user, type, title, message = "m") =>
  q(`insert into public.notifications (user_id, type, title, message, link) values ($1, $2, $3, $4, '/declutter?tab=selling')`, [user, type, title, message]);

// DEC-470: the four held / needs-a-change / came-down listing notices are emailed, with their own words.
for (const title of ["Your listing is waiting for a check", "Your listing needs a change", "Your listing came down", "Your listing was taken down"]) {
  const n0 = await count();
  await notify(SELLER, "declutter_listings", title, `about ${title}`);
  const mail = (await q("select body from public.net_calls order by id")).slice(n0);
  check(`DEC-470: "${title}" is emailed once`, mail.length === 1, `${mail.length} call(s)`);
  check(`DEC-470: "${title}" goes under declutter_listings with its own words`,
    mail[0]?.body.type === "declutter_listings" && mail[0]?.body.title === title && mail[0]?.body.message === `about ${title}`,
    JSON.stringify(mail[0]?.body ?? {}));
}
// DEC-470 review: a paid sale held for a check is emailed once, with its own words.
{
  const title = "Your sale is waiting for a check";
  const n0 = await count();
  await notify(SELLER, "declutter_listings", title, `about ${title}`);
  const mail = (await q("select body from public.net_calls order by id")).slice(n0);
  check(`DEC-470: "${title}" is emailed once`, mail.length === 1, `${mail.length} call(s)`);
  check(`DEC-470: "${title}" goes under declutter_listings with its own words`,
    mail[0]?.body.type === "declutter_listings" && mail[0]?.body.title === title, JSON.stringify(mail[0]?.body ?? {}));
}
// Every other listing notice stays in the app.
for (const title of ["Your listing is live", "Your listing goes back up soon", "Haul-away is open", "Back up for another 30 days", "Someone wants your free item"]) {
  const n0 = await count();
  await notify(SELLER, "declutter_listings", title);
  check(`DEC-470: "${title}" is not emailed`, (await count()) - n0 === 0);
}
// A test account is never emailed.
{
  const n0 = await count();
  await notify(TESTER, "declutter_listings", "Your listing needs a change");
  check("DEC-470: a test account's held listing is not emailed", (await count()) - n0 === 0);
}
// The other kinds are as before.
{
  let n0 = await count();
  await notify(SELLER, "declutter_sales", "Reserved for you: check out within 30 minutes");
  check("an action notice is still emailed", (await count()) - n0 === 1);
  n0 = await count();
  await notify(SELLER, "declutter_sales", "New message about your order");
  check("an order-chat line is still not emailed", (await count()) - n0 === 0);
}

// FTU-0488: info and success follow Account and safety alerts; warning is unchanged.
const map = Object.fromEntries((await q("select type, pref_column from public.notification_type_pref_map")).map((r) => [r.type, r.pref_column]));
check("FTU-0488: info is switched by Account and safety alerts", map.info === "system_alerts", map.info);
check("FTU-0488: success is switched by Account and safety alerts", map.success === "system_alerts", map.success);
check("warning is unchanged", map.warning === "system_alerts", map.warning);

console.log(failures() ? `\n${failures()} FAIL` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
