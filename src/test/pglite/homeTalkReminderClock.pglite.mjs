#!/usr/bin/env node
/**
 * Q1357 / HOM-22 PGlite proof: sweep_home_talk_reminders on a FIXED clock, on either side of every edge it reads, in
 * summer, in winter and on both 2026 clock-change days.
 *
 *   node src/test/pglite/homeTalkReminderClock.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 *
 * The sweep, the quiet hours and what a chat is about are the newest CREATE across the migrations, every clock read
 * pointed at a fixed instant by ./lib/fixedClock.mjs. The sweep is called with no argument, as the cron path's default
 * does, so the default is on the fixed clock too. The edges, for an unanswered message in a landlord and tenant's chat:
 *   first reminder   15 minutes old, not a millisecond less; never once it is 7 days old
 *   second           2 hours old AND 1 hour after the first; never a third
 *   a day            at most 2 per chat, counted from Louisiana's midnight
 *   the night        none from 9 PM to 8 AM in Louisiana
 *   an ended home    its chat is open for 90 days, then nobody is reminded
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0, checks = 0;
const check = (name, ok, detail) => {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (${JSON.stringify(detail)})`}`);
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE TABLE public.rental_listings (id uuid PRIMARY KEY, owner_id uuid, headline text, kind text);
CREATE TABLE public.rental_properties (id uuid PRIMARY KEY, label text);
CREATE TABLE public.rental_units (id uuid PRIMARY KEY, label text);
CREATE TABLE public.rental_tenancies (id uuid PRIMARY KEY, landlord_id uuid, tenant_id uuid, property_id uuid, unit_id uuid, status text, ended_at timestamptz);
CREATE TABLE public.home_talks (id uuid PRIMARY KEY, listing_id uuid, tenancy_id uuid, member_id uuid, member_read_at timestamptz, owner_read_at timestamptz);
CREATE TABLE public.home_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid, sender_id uuid, sender_side text, body text, created_at timestamptz);
CREATE TABLE public.home_talk_reminder_sends (user_id uuid, message_id uuid, talk_id uuid, rung smallint, sent_at timestamptz, PRIMARY KEY (user_id, message_id, rung));
CREATE TABLE public.notifications (user_id uuid, title text, message text, link text);
CREATE FUNCTION public.home_talk_listing_ok(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.home_talk_link(uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '/messages?section=homes&home_talk=' || $1 $f$;
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.is_test_subject(uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_from uuid) RETURNS void
  LANGUAGE sql AS $f$ INSERT INTO public.notifications VALUES (p_user, p_title, p_message, p_link) $f$;
`);
for (const [name, readsClock] of [["home_talk_about", true], ["unread_reminder_quiet", false], ["sweep_home_talk_reminders", true]]) {
  const { file, stmt } = newestFunction(name);
  const fixed = onFixedClock(stmt);
  check(`${name}: every clock read is on the fixed clock (${file})`,
    /_probe_now\(\)/.test(fixed) === readsClock && !/\bnow\s*\(\s*\)|\bcurrent_date\b|\bclock_timestamp\b/i.test(fixed.replace(/_probe_now\(\)/g, "")));
  for (let i = 0; i < 3; i++) await db.exec(fixed); // replay-safe: applies 3x
}

const id = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const LANDLORD = id("a1"), TENANT = id("b2"), PROP = id("c3"), UNIT = id("c4"), HOME = id("c5"), TALK = id("d6");
await q("INSERT INTO public.rental_properties VALUES ($1, 'Oak house')", [PROP]);
await q("INSERT INTO public.rental_units VALUES ($1, 'Main')", [UNIT]);
await q("INSERT INTO public.rental_tenancies VALUES ($1, $2, $3, $4, $5, 'active', NULL)", [HOME, LANDLORD, TENANT, PROP, UNIT]);
await q("INSERT INTO public.home_talks VALUES ($1, NULL, $2, $3, NULL, NULL)", [TALK, HOME, TENANT]);

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ago = (at, ms) => new Date(Date.parse(at) - ms).toISOString();
const fresh = async () => {
  await db.exec("DELETE FROM public.home_talk_messages; DELETE FROM public.home_talk_reminder_sends; DELETE FROM public.notifications; UPDATE public.home_talks SET owner_read_at = NULL, member_read_at = NULL; UPDATE public.rental_tenancies SET status = 'active', ended_at = NULL");
};
const ask = async (createdAt) => (await q("INSERT INTO public.home_talk_messages(talk_id, sender_id, sender_side, body, created_at) VALUES ($1, $2, 'member', 'Is the heater fixed?', $3) RETURNING id", [TALK, TENANT, createdAt]))[0].id;
const reminded = (message, rung, at) => q("INSERT INTO public.home_talk_reminder_sends VALUES ($1, $2, $3, $4, $5)", [LANDLORD, message, TALK, rung, at]);
const sweep = async (at) => { await setClock(db, at); return Number((await q("SELECT public.sweep_home_talk_reminders() AS n"))[0].n); };

// Noon in Louisiana on each: summer, winter, and the two days the clock changes.
for (const [noon, where] of [["2026-07-15T17:00:00.000Z", "a summer noon, CDT"], ["2026-12-29T18:00:00.000Z", "a winter noon, CST"],
  ["2026-03-08T17:00:00.000Z", "noon on the spring-forward day"], ["2026-11-01T18:00:00.000Z", "noon on the fall-back day"]]) {
  // The first reminder.
  for (const [age, want, words] of [[15 * MIN - 1, 0, "1 ms short of 15 minutes"], [15 * MIN, 1, "15 minutes"], [7 * DAY - 1, 1, "1 ms short of 7 days"], [7 * DAY, 0, "7 days"]]) {
    await fresh(); await ask(ago(noon, age));
    const n = await sweep(noon), told = await q("SELECT user_id, message FROM public.notifications");
    check(`${where}: a message ${words} old -> ${want} reminder${want ? ", to the landlord, and not again" : ""}`,
      n === want && told.length === want && told.every((x) => x.user_id === LANDLORD && x.message === "A message about Oak house is waiting for your answer. Open it to reply.") && (await sweep(noon)) === 0, { n, told });
  }
  // The second: both ages count.
  for (const [age, since, want, words] of [[2 * HOUR - 1, 90 * MIN, 0, "1 ms short of 2 hours old"], [2 * HOUR, HOUR, 1, "2 hours old, 1 hour after the first"],
    [3 * HOUR, HOUR - 1, 0, "3 hours old, 1 ms short of 1 hour after the first"]]) {
    await fresh(); const m = await ask(ago(noon, age)); await reminded(m, 1, ago(noon, since));
    const n = await sweep(noon), told = await q("SELECT message FROM public.notifications");
    check(`${where}: a message ${words} -> ${want} more${want ? ", in other words, and never a third" : ""}`,
      n === want && told.every((x) => x.message.includes("is still waiting")) && (await sweep(new Date(Date.parse(noon) + 5 * HOUR).toISOString())) === (want ? 0 : 1), { n, told });
  }
  // The home ended: 90 days of chat.
  for (const [ended, want, words] of [[90 * DAY - 1, 1, "1 ms short of 90 days ago"], [90 * DAY, 0, "90 days ago"]]) {
    await fresh(); await ask(ago(noon, HOUR));
    await q("UPDATE public.rental_tenancies SET status = 'ended', ended_at = $1", [ago(noon, ended)]);
    check(`${where}: the tenancy ended ${words} -> ${want}`, (await sweep(noon)) === want);
  }
}

// Two a day per chat, from Louisiana's midnight. [noon, that day's midnight]
for (const [noon, midnight, where] of [["2026-07-15T17:00:00.000Z", "2026-07-15T05:00:00.000Z", "summer"], ["2026-12-29T18:00:00.000Z", "2026-12-29T06:00:00.000Z", "winter"],
  ["2026-03-08T17:00:00.000Z", "2026-03-08T06:00:00.000Z", "the spring-forward day (midnight is still CST)"], ["2026-11-01T18:00:00.000Z", "2026-11-01T05:00:00.000Z", "the fall-back day (midnight is still CDT)"]]) {
  for (const [first, want, words] of [[midnight, 0, "both sent since midnight"], [ago(midnight, 1), 1, "one of them 1 ms before midnight"]]) {
    await fresh();
    const older = await ask(ago(noon, 6 * DAY)); await reminded(older, 1, first); await reminded(older, 2, ago(noon, 2 * HOUR));
    await db.exec("DELETE FROM public.home_talk_messages"); await ask(ago(noon, HOUR));
    check(`${where}: two reminders already, ${words} -> ${want} more`, (await sweep(noon)) === want);
  }
}

// The night. Louisiana's 9 PM and 8 AM, each side.
for (const [at, want, words] of [
  ["2026-07-16T01:59:59.999Z", 1, "8:59:59 PM CDT"], ["2026-07-16T02:00:00.000Z", 0, "9 PM CDT"], ["2026-07-16T12:59:59.999Z", 0, "7:59:59 AM CDT"], ["2026-07-16T13:00:00.000Z", 1, "8 AM CDT"],
  ["2026-12-30T02:59:59.999Z", 1, "8:59:59 PM CST"], ["2026-12-30T03:00:00.000Z", 0, "9 PM CST"], ["2026-12-30T13:59:59.999Z", 0, "7:59:59 AM CST"], ["2026-12-30T14:00:00.000Z", 1, "8 AM CST"],
  ["2026-03-08T12:59:59.999Z", 0, "7:59:59 AM, the spring-forward morning"], ["2026-03-08T13:00:00.000Z", 1, "8 AM, the spring-forward morning"],
  ["2026-11-01T13:59:59.999Z", 0, "7:59:59 AM, the fall-back morning"], ["2026-11-01T14:00:00.000Z", 1, "8 AM, the fall-back morning"]]) {
  await fresh(); await ask(ago(at, HOUR));
  check(`${words} -> ${want}`, (await sweep(at)) === want);
}

console.log(`\n${checks - failures}/${checks} passed`);
process.exit(failures ? 1 : 0);
