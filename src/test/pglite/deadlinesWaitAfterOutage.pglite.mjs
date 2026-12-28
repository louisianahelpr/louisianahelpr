#!/usr/bin/env node
/**
 * PGlite proof for 20261228121440_deadlines_wait_after_an_outage (BDQ-06).
 *
 *   node src/test/pglite/deadlinesWaitAfterOutage.pglite.mjs
 *   OLD=1 node src/test/pglite/deadlinesWaitAfterOutage.pglite.mjs   # RED: the confirm sweep before this migration
 *
 * A moving clock and pg_cron's own run history: some job succeeds every minute, except while the server is away.
 */
import { PGlite, readMigration, USERS } from "./seriesWorld.mjs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const { P, A } = USERS;
let failed = 0;
const check = (name, ok, extra = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${extra}`}`); };
const MIN = 60_000;
const db = new PGlite();
await installClock(db);
await db.exec(`
  SET TIME ZONE 'UTC';
  create role anon; create role authenticated; create role service_role;
  create schema cron;
  create table cron.job_run_details (runid bigserial primary key, status text, start_time timestamptz);
  create table cron.scheduled (name text primary key, command text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $f$
    insert into cron.scheduled values (n, c) on conflict (name) do update set command = excluded.command returning 1::bigint $f$;
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text default 'Mow', status text default 'accepted',
    customer_id uuid default '${P}', helper_id uuid default '${A}', date_needed date, start_time time, is_group_job boolean default false,
    parent_job_id uuid, response_deadline timestamptz, accepted_at timestamptz, helper_confirmed_at timestamptz,
    helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz,
    start_reminder_sent_at timestamptz);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid,
    created_at timestamptz default public._probe_now());
  create table public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
  create table public.job_schedule_change_requests (job_id uuid, status text, decided_at timestamptz);
  create table public.backout_notices (id uuid primary key default gen_random_uuid(), user_id uuid, job_id uuid, backout_kind text,
    actor_name text, acknowledged_at timestamptz, created_at timestamptz default now(), last_push_at timestamptz);
  create function public.backout_notice_text(k text, a text, t text, out title text, out message text) language sql as $f$ select 'x'::text, t $f$;
  create function public.job_posted_by_seed(u uuid) returns boolean language sql as $f$ select false $f$;
  create table public.defects (err text);
  create function public.log_cron_defect(text, text, text, jsonb) returns void language sql as $f$ insert into public.defects values ($3) $f$;
  create table public.recorded (work jsonb);
  create function public.cron_record_work(j text, w jsonb) returns void language sql as $f$ insert into public.recorded values (w) $f$;
  -- What the REAL declutter_deadline_sweep (loaded below) reads; the helpers it calls record what they were told.
  create table public.declutter_items (id uuid primary key default gen_random_uuid(), title text default 'Oak chair', status text default 'reserved', updated_at timestamptz);
  create table public.declutter_offers (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, awaiting text, item_id uuid,
    status text, respond_by timestamptz, closed_at timestamptz, updated_at timestamptz, saver_offer_id uuid, auto_liker boolean, wanted_id uuid);
  create table public.profiles (user_id uuid, full_name text);
  create table public.declutter_strikes (user_id uuid, reason text, cart_line_id uuid);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_orders (id uuid primary key, status text, close_reason text, closed_at timestamptz);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid default '${P}',
    seller_id uuid default '${A}', status text default 'in_cart', checkout_by timestamptz, created_at timestamptz, reminded_24h_at timestamptz,
    reminded_2h_at timestamptz, price_cents int, source text, order_id uuid, closed_at timestamptz, swap_id uuid);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.declutter_handover_talks (id int primary key, buyer_id uuid, seller_id uuid, opened_at timestamptz, expires_at timestamptz, closed_at timestamptz);
  create table public.told (what text, words text);
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid default null) returns void
    language sql as $f$ insert into public.told values (p_title, p_body) $f$;
  create function public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid default null) returns void
    language sql as $f$ insert into public.told values (p_title, p_body) $f$;
  create function public.declutter_give_strike(u uuid, side text, why text, item uuid, words text, line uuid) returns void
    language sql as $f$ insert into public.told values ('strike', why) $f$;
  create function public.declutter_notice_about(a uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_notice_ref(a uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_names_hidden(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.member_display_name(a text, b text) returns text language sql as $f$ select a $f$;
  create function public.declutter_end_line_across_block(a uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_end_swap(a uuid, b uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_member_out(a uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_seller_told_of_checkout(a uuid, b uuid) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_review_reminders() returns int language sql as $f$ select 0 $f$;
  create function public.declutter_pair_talking(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_pair_needs_talk(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_seller_out(u uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_reopen_voided_offers(l uuid) returns int language sql as $f$ select 0 $f$;
  create function public.feature_enabled_for_user(k text, u uuid) returns boolean language sql as $f$ select true $f$;
  create function public.log_cron_defect(a text, b text, c text) returns void language sql as $f$ insert into public.defects values (c) $f$;
`);
await db.exec(newestFunction("confirm_ask_waking_time").stmt);
await db.exec(newestFunction("confirm_ask_is_due").stmt);
for (let i = 0; i < 3; i++) await db.exec(readMigration("20261228121440_deadlines_wait_after_an_outage.sql"));
const DECLUTTER_JOB = (await db.query("select command from cron.scheduled where name = 'declutter-deadlines'")).rows[0].command;
for (const fn of ["job_confirm_rule_at", "job_confirm_rule"]) await db.exec(newestFunction(fn).stmt); // 20261228154117: the sweep asks it, and it asks recent_outage
for (const fn of ["recent_outage", "declutter_outage_grace", "declutter_deadline_sweep", "sweep_confirm_reminders_and_repost"]) await db.exec(onFixedClock(newestFunction(fn).stmt));
if (process.env.OLD) {
  const old = readMigration("20261222070104_confirm_asks_in_waking_hours.sql");
  await db.exec(onFixedClock(old.slice(old.indexOf("CREATE OR REPLACE FUNCTION public.sweep_confirm_reminders_and_repost()")).split("$fn$;")[0] + "$fn$;"));
}

const T = (hhmm) => Date.parse(`2026-12-15T${hhmm}:00-06:00`); // a Tuesday, Central
/** Runs every minute from midnight to `until`, except while the server is away. */
async function history(until, awayFrom, awayTo) {
  await db.exec("truncate cron.job_run_details");
  const rows = [];
  for (let t = T("00:00"); t < until; t += MIN) if (!(awayFrom && t >= awayFrom && t < awayTo)) rows.push(`('succeeded', '${new Date(t).toISOString()}')`);
  // Runs pg_cron could not start during the outage are no sign of life.
  if (awayFrom) rows.push(`('failed', '${new Date(awayFrom + 5 * MIN).toISOString()}')`);
  await db.exec(`insert into cron.job_run_details (status, start_time) values ${rows.join(",")}`);
}
const at = (t) => setClock(db, new Date(t).toISOString());
async function job(start) {
  await db.exec("delete from public.jobs; delete from public.notifications; delete from public.defects");
  await db.query(`insert into public.jobs (date_needed, start_time, accepted_at, helper_confirmed_at, dayof_confirm_reminder_sent_at)
    values ('2026-12-15', $1::time, '2026-12-12T12:00Z', '2026-12-12T12:00Z', '2026-12-14T12:00Z')`, [start]);
}
const sweep = async () => (await db.query("select public.sweep_confirm_reminders_and_repost() r")).rows[0].r;
const status = async () => (await db.query("select status from public.jobs")).rows[0].status;

// The job starts at noon, so "confirm by" is 10:00. The server is away from 9:30 to 10:20.
await job("12:00");
await history(T("10:20"), T("09:30"), T("10:20"));
await at(T("10:20"));
await sweep();
check("the first run after an outage takes no job from a Helpr who could not tap Confirm", (await status()) === "accepted");
const asked = (await db.query("select message from public.notifications where user_id = $1", [A])).rows.map((r) => r.message);
check("they are asked again, with the time they now have", asked.length === 1 && asked[0].includes("11:20 AM"), asked.join(" | "));
await history(T("11:15"), T("09:30"), T("10:20")); await at(T("11:15")); await sweep();
check("still theirs 55 minutes after the server came back", (await status()) === "accepted");
await history(T("11:21"), T("09:30"), T("10:20")); await at(T("11:21")); await sweep();
check("one hour after it came back the rule applies as always", (await status()) === "open");

await job("12:00"); await history(T("10:01")); await at(T("10:01")); await sweep();
check("with no outage the job is reposted at 10:00, as before", (await status()) === "open");
await job("12:00"); await history(T("10:06"), T("09:50"), T("10:02")); await at(T("10:06")); await sweep();
check("a 12-minute stop changes nothing", (await status()) === "open");
await job("12:00"); await history(T("10:01"), T("08:00"), T("08:40")); await at(T("10:01")); await sweep();
check("an outage that was over long before the deadline changes nothing", (await status()) === "open");
await job("11:00"); await history(T("10:30"), T("08:00"), T("10:30")); await at(T("10:30")); await sweep();
await history(T("10:58"), T("08:00"), T("10:30")); await at(T("10:58")); await sweep();
check("when the start comes first the job is not reposted at all", (await status()) === "accepted");

// Declutter: an accepted offer with 24 hours to pay, ending at 10:00.
const lines = async (rows) => {
  await db.exec("delete from public.declutter_cart_items; delete from public.declutter_items");
  for (const [source, price, by] of rows) await db.query(`with i as (insert into public.declutter_items default values returning id)
    insert into public.declutter_cart_items (item_id, source, price_cents, checkout_by, created_at) select id, $1, $2, $3::timestamptz, $3::timestamptz - interval '24 hours' from i`, [source, price, new Date(by).toISOString()]);
};
/** The scheduled command itself, as pg_cron runs it: what the sweep did, and how many lines have the new deadline. */
const run = async () => {
  const before = (await db.query("select id, checkout_by from public.declutter_cart_items")).rows;
  await db.exec("truncate public.recorded, public.told");
  await db.exec(DECLUTTER_JOB);
  const after = new Map((await db.query("select id, checkout_by from public.declutter_cart_items")).rows.map((x) => [x.id, String(x.checkout_by)]));
  const { work } = (await db.query("select work from public.recorded")).rows[0];
  return { ...work, given_time_after_outage: before.filter((x) => after.get(x.id) !== String(x.checkout_by)).length };
};
await lines([["offer", 2000, T("10:00")], ["buy", 2000, T("10:00")], ["offer", 2000, T("16:00")]]);
await history(T("10:20"), T("09:30"), T("10:20")); await at(T("10:20"));
let r = await run();
const told = async () => (await db.query("select what from public.told order by 1")).rows.map((x) => x.what);
const COUNT_2H = async () => (await told()).filter((w) => w === "2 hours left to check out").length;
check("the accepted offer gets two hours, the Buy now hold (no strike) and the later deadline are left alone", r.given_time_after_outage === 1 && r.checkouts_missed === 0 && r.buy_missed_without_strike === 1, JSON.stringify(r));
check("nobody gets a strike, and the buyer is told there are 2 hours left", !(await told()).includes("strike") && (await COUNT_2H()) === 1, (await told()).join(" | "));
check("and that is true: the new deadline is two hours after the server came back",
  (await db.query("select count(*)::int n from public.declutter_cart_items where status = 'in_cart' and checkout_by = $1", [new Date(T("12:20")).toISOString()])).rows[0].n === 1);
await history(T("10:30"), T("09:30"), T("10:20")); await at(T("10:30")); r = await run();
check("a second run gives no more time and no second reminder", r.given_time_after_outage === 0 && r.checkouts_missed === 0 && (await COUNT_2H()) === 0, JSON.stringify(r));
await history(T("12:14"), T("09:30"), T("10:20")); await at(T("12:14")); r = await run();
check("1 hour 54 minutes after the reminder: still theirs, no strike", r.checkouts_missed === 0 && !(await told()).includes("strike"), JSON.stringify(r));
await history(T("12:24"), T("09:30"), T("10:20")); await at(T("12:24")); r = await run();
check("after those two hours a missed checkout is a missed checkout, with its strike", r.checkouts_missed === 1 && (await told()).includes("strike"), JSON.stringify(r));
await lines([["offer", 2000, T("12:10")]]); await history(T("10:20"), T("09:30"), T("10:20")); await at(T("10:20")); r = await run();
check("a deadline 1 hour 50 minutes after the server came back also gets the full two hours", r.given_time_after_outage === 1, JSON.stringify(r));
await lines([["offer", 2000, T("10:00")]]); await history(T("10:04")); await at(T("10:04")); r = await run();
check("with no outage nothing changes", r.given_time_after_outage === 0 && r.checkouts_missed === 1, JSON.stringify(r));

const open = (await db.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('recent_outage','declutter_outage_grace','sweep_confirm_reminders_and_repost')
  and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))`)).rows;
check("nobody signed in or out may call them", open.length === 0, JSON.stringify(open));
const defects = (await db.query("select err from public.defects")).rows;
check("no defect was logged", defects.length === 0, JSON.stringify(defects));
process.exit(failed ? 1 : 0);
