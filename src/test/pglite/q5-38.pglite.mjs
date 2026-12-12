#!/usr/bin/env node
/**
 * PGlite proof for 20261211230000_q5_38_declutter_notices_push_and_emails.sql (fix queue 1203 Q5-38).
 *
 *   node src/test/pglite/q5-38.pglite.mjs                      # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q5-38.pglite.mjs   # RED: the chain before the migration
 *   MUTANT=<name> node src/test/pglite/q5-38.pglite.mjs        # each must FAIL
 *
 * Real: the migration itself (applied whole, 3x), send_notice_email and email_declutter_notice (newest before it), and
 * trg_email_declutter_notice as 20261211190000 left it (the RED state). Stubbed, and said so: net.http_post (records the
 * call), get_supabase_url / get_service_role_key, log_notification, is_test_member, job_reminder_kind (no reminder).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q5_38_declutter_notices_push_and_emails.sql"));
if (!FILE) throw new Error("migration *_q5_38_declutter_notices_push_and_emails.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  nobuyingexclusion: ["          'Someone''s buying your item',\n", ""],
  nonotificationid: ["      'notification_id', NEW.id\n", "      'x', NEW.id\n"],
  keepstill: ["DELETE FROM public.notifications WHERE link LIKE '/declutter?tab=selling&still=%';", "SELECT 1;"],
  deleteall: ["WHERE link LIKE '/declutter?tab=selling&still=%';", "WHERE link LIKE '/declutter%';"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the chain before the migration (expect FAILs)`);
const { check, failures } = checker();

const SELLER = "a0000000-0000-0000-0000-000000000002";
const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`
  create schema auth; create schema net;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${SELLER}');
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false);
  insert into public.profiles values ('${SELLER}', 'Sam Seller', false);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text,
    message text, link text, job_id uuid, declutter_ref uuid, created_at timestamptz default now());
  create table public.net_calls (id serial primary key, url text, body jsonb);
  create table public.notification_logs (user_id uuid, category text, channel text, status text, subject text, job_id uuid, error text);
  create table public.notification_type_pref_map (type text primary key, pref_column text not null, description text);
  create table public.notification_preferences (user_id uuid primary key, push_enabled boolean default true, work_status boolean default true, declutter_sales boolean default true);
  insert into public.notification_preferences (user_id) values ('${SELLER}');
  insert into public.notification_type_pref_map values ('declutter_sales', 'declutter_sales', 'x');
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as
    $f$ insert into public.net_calls (url, body) values (url, body) returning id::bigint $f$;
  create function public.get_supabase_url() returns text language sql stable as $f$ select 'https://x.supabase.co' $f$;
  create function public.get_service_role_key() returns text language sql stable as $f$ select 'k' $f$;
  create function public.log_notification(_user_id uuid, _category text, _channel text, _status text, _subject text default null,
    _job_id uuid default null, _error text default null, _message_id text default null) returns void language sql as
    $f$ insert into public.notification_logs values (_user_id, _category, _channel, _status, _subject, _job_id, _error) $f$;
  create function public.is_test_member(p uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.job_reminder_kind(t text, ti text, m text) returns table(kind text, always_on boolean, pref_column text) language sql as $f$ select null::text, null::boolean, null::text where false $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text);
`);
for (const n of ["send_notice_email", "email_declutter_notice"]) await db.exec(newestFunctionSql(n, VERSION).sql);
if (MODE === "skip") {
  const prior = readMigration("20261211190000_q4_48_sale_waiting_for_check_emailed.sql");
  const start = prior.indexOf("DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;");
  const end = prior.indexOf("EXECUTE FUNCTION public.email_declutter_notice();", start) + "EXECUTE FUNCTION public.email_declutter_notice();".length;
  await db.exec(prior.slice(start, end));
  await db.exec(newestFunctionSql("fan_out_push_on_notification", VERSION).sql);
  await db.exec(`create trigger trg_fan_out_push after insert on public.notifications for each row execute function public.fan_out_push_on_notification();`);
} else {
  for (let i = 0; i < 3; i++) await db.exec(FIX);
  await db.exec(`create trigger trg_fan_out_push after insert on public.notifications for each row execute function public.fan_out_push_on_notification();`);
}
const emails = async () => (await q("select body from public.net_calls where url like '%send-notification-email%'")).length;
const notify = (type, title, link = "/declutter?tab=selling") =>
  q(`insert into public.notifications (user_id, type, title, message, link) values ($1, $2, $3, 'm', $4) returning id`, [SELLER, type, title, link]);

// DEC-480: the seller's "Someone's buying your item" is not emailed; the buyer's reservations still are.
{
  let n0 = await emails();
  await notify("declutter_sales", "Someone's buying your item");
  check("DEC-480: \"Someone's buying your item\" is not emailed", (await emails()) - n0 === 0);
  for (const t of ["Reserved: check out within 30 minutes", "Reserved for you: check out in 24 hours", "Buyer did not check out"]) {
    n0 = await emails();
    await notify("declutter_sales", t);
    check(`DEC-480: "${t}" is still emailed`, (await emails()) - n0 === 1);
  }
  // The bell row is still written.
  check("DEC-480: the bell row stays", Number((await q("select count(*)::int n from public.notifications where title = 'Someone''s buying your item'"))[0].n) === 1);
}
// DEC-476: the push call carries the notice's id.
{
  const [row] = await notify("declutter_sales", "Choose a pickup within 24 hours");
  const push = (await q("select body from public.net_calls where url like '%send-push-notification%' and body->>'title' = 'Choose a pickup within 24 hours'"))[0];
  check("DEC-476: the push body carries notification_id", push?.body.notification_id === row.id, JSON.stringify(push?.body ?? null));
  check("DEC-476: the push body keeps link and thread_id", push?.body.link === "/declutter?tab=selling" && push?.body.thread_id === "declutter_sales");
}
// DEC-489: old still-available notices are deleted, nothing else.
if (MODE !== "skip") {
  await q(`insert into public.notifications (user_id, type, title, message, link) values ($1, 'declutter_listings', 'Is "Lamp" still available?', 'Tap', '/declutter?tab=selling&still=abc')`, [SELLER]);
  await q(`insert into public.notifications (user_id, type, title, message, link) values ($1, 'declutter_listings', 'Keep', 'm', '/declutter?tab=selling&manage=abc')`, [SELLER]);
  await db.exec(FIX);
  const left = (await q("select title from public.notifications where title in ('Keep', 'Is \"Lamp\" still available?')")).map((r) => r.title).sort();
  check("DEC-489: the still-available row is gone and an ordinary selling link stays", left.length === 1 && left[0] === "Keep", JSON.stringify(left));
} else {
  check("DEC-489: (RED) the chain before has no clean-up", false, "no delete in the old chain");
}
console.log(failures() ? `\n${failures()} FAIL` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
