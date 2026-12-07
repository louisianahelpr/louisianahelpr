#!/usr/bin/env node
/**
 * PGlite proof for *_block_stops_message_reminders (JOB-604, fix queue 12-03 Q1-22): a block, either way, stops the
 * "<name> is waiting on your reply" reminders and clears the unread message alerts that name the other person.
 *
 *   node src/test/pglite/blockStopsMessageReminders.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/blockStopsMessageReminders.pglite.mjs # RED: the sweep before it
 *   MUTANT=<name> node src/test/pglite/blockStopsMessageReminders.pglite.mjs      # each must FAIL
 *
 * The real chain, read from the migrations (never retyped): 20261101183017_unread_message_reminders verbatim (its
 * tables and unread_reminder_quiet), then the newest sweep_unread_message_reminders before this migration
 * (20261111194802), then this migration 3x. Stubbed, and said so: member_display_name (first word + initial); the
 * messages / thread_mutes / profiles / notifications / jobs / user_blocks / error_logs tables carry only the columns
 * the functions read; no cron schema (the first migration's DO block skips cron.schedule).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_block_stops_message_reminders.sql"));
if (!FILE) throw new Error("migration *_block_stops_message_reminders.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // the sweep ignores blocks
  sweep: ["          WHERE (ub.blocker_id = m.receiver_id AND ub.blocked_id = m.sender_id)\n             OR (ub.blocker_id = m.sender_id AND ub.blocked_id = m.receiver_id))",
    "          WHERE false)"],
  // the sweep checks only the receiver's own block, not a block by the sender
  oneway: ["\n             OR (ub.blocker_id = m.sender_id AND ub.blocked_id = m.receiver_id))", ")"],
  // the block leaves the old alerts in the bell
  keepalerts: ["    DELETE FROM public.notifications n\n     WHERE n.type = 'message'", "    DELETE FROM public.notifications n\n     WHERE false AND n.type = 'message'"],
  // read alerts are deleted too (history the member already saw)
  readtoo: ["       AND n.read IS NOT TRUE\n", ""],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the sweep before the fix (expect FAILs)`);
const { check, failures } = checker();

const A = "11111111-1111-4111-8111-111111111111"; // blocks B
const B = "22222222-2222-4222-8222-222222222222"; // sent A messages A never opened; is blocked
const C = "33333333-3333-4333-8333-333333333333"; // nobody blocks C
const D = "44444444-4444-4444-8444-444444444444"; // blocks E: the reminder to the BLOCKER's sender side
const E = "55555555-5555-4555-8555-555555555555";
const J1 = "a1111111-1111-4111-8111-111111111111";
const J2 = "a2222222-2222-4222-8222-222222222222";
const J3 = "a3333333-3333-4333-8333-333333333333";

const db = new PGlite();
const q = async (s) => (await db.query(s)).rows;
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users (id uuid primary key);
  insert into auth.users values ('${A}'), ('${B}'), ('${C}'), ('${D}'), ('${E}');
  create table public.jobs (id uuid primary key, title text);
  insert into public.jobs values ('${J1}', 'Fence repair'), ('${J2}', 'Yard work'), ('${J3}', 'Move a couch');
  create table public.profiles (user_id uuid primary key, full_name text);
  insert into public.profiles values ('${A}', 'Ann Arceneaux'), ('${B}', 'Bo Breaux'), ('${C}', 'Cy Comeaux'), ('${D}', 'Dee Doucet'), ('${E}', 'Eve Esteve');
  create table public.messages (id uuid primary key default gen_random_uuid(), job_id uuid, sender_id uuid, receiver_id uuid,
    content text, read boolean not null default false, created_at timestamptz not null default now(),
    flagged_hidden boolean default false, is_system boolean default false, team_thread_user_id uuid);
  create table public.thread_mutes (user_id uuid, job_id uuid, other_user_id uuid, mute_until timestamptz);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text,
    job_id uuid, read boolean default false);
  create table public.user_blocks (id uuid primary key default gen_random_uuid(), blocker_id uuid not null, blocked_id uuid not null,
    created_at timestamptz not null default now(), unique (blocker_id, blocked_id));
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create function public.member_display_name(text, text) returns text language sql immutable as
    $f$ select coalesce(split_part($1, ' ', 1) || ' ' || left(split_part($1, ' ', 2), 1) || '.', $2) $f$;
`);
await db.exec(readMigration("20261101183017_unread_message_reminders.sql"));
const before = newestFunctionSql("sweep_unread_message_reminders", VERSION);
await db.exec(before.sql);
console.log(`real chain: sweep_unread_message_reminders from ${before.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const sweep = async (at) => (await q(`select public.sweep_unread_message_reminders('${at}'::timestamptz) n`))[0].n;
const remindersFor = async (who) => q(`select message, link from public.notifications where user_id = '${who}' and title = 'Unread message' order by id`);
const link = (job, sender) => `/messages?jobId=${job}&userId=${sender}`;

// 10:00 AM CST Monday 2026-11-02 (16:00Z): B writes A (J1) three times, C writes A (J2), E writes D (J3), D writes E (J3).
await db.exec(`
  insert into public.messages (job_id, sender_id, receiver_id, content, created_at) values
    ('${J1}', '${B}', '${A}', 'hey', '2026-11-02T16:00:00Z'), ('${J1}', '${B}', '${A}', 'hello??', '2026-11-02T16:01:00Z'),
    ('${J1}', '${B}', '${A}', 'answer me', '2026-11-02T16:02:00Z'),
    ('${J2}', '${C}', '${A}', 'still need help?', '2026-11-02T16:00:00Z'),
    ('${J3}', '${E}', '${D}', 'what time', '2026-11-02T16:00:00Z'),
    ('${J3}', '${D}', '${E}', 'noon works', '2026-11-02T16:00:00Z');
  -- The alerts the new messages already made (notify_message_recipient's link shape), plus one A already read.
  insert into public.notifications (user_id, title, message, type, link, job_id, read) values
    ('${A}', 'New message from Bo B.', 'hey', 'message', '${link(J1, B)}', '${J1}', false),
    ('${A}', 'New message from Bo B.', 'old one', 'message', '${link(J1, B)}', '${J1}', true),
    ('${A}', 'New message from Cy C.', 'still need help?', 'message', '${link(J2, C)}', '${J2}', false),
    ('${B}', 'New message from Ann A.', 'earlier', 'message', '${link(J1, A)}', '${J1}', false),
    ('${D}', 'New message from Eve E.', 'what time', 'message', '${link(J3, E)}', '${J3}', false);
`);

// 10:05 AM: A blocks B without opening anything; E is blocked by D.
await db.exec(`insert into public.user_blocks (blocker_id, blocked_id) values ('${A}', '${B}'), ('${D}', '${E}')`);

const aAlerts = await q(`select message, read from public.notifications where user_id = '${A}' and type = 'message' order by id`);
check("JOB-604: the unread alerts naming the blocked person leave the blocker's bell",
  !aAlerts.some((n) => n.message === "hey"), JSON.stringify(aAlerts));
check("JOB-604: an alert the blocker already read stays (it is history, not a badge)",
  aAlerts.some((n) => n.message === "old one" && n.read === true), JSON.stringify(aAlerts));
check("JOB-604: an alert about someone else stays", aAlerts.some((n) => n.message === "still need help?"), JSON.stringify(aAlerts));
const bAlerts = await q(`select message from public.notifications where user_id = '${B}' and type = 'message'`);
check("JOB-604: the blocked person's unread alert naming the blocker goes too", bAlerts.length === 0, JSON.stringify(bAlerts));
const unreadFromB = (await q(`select count(*)::int n from public.messages where receiver_id = '${A}' and sender_id = '${B}' and read = false`))[0].n;
check("JOB-604: the blocker's unread messages from the blocked person no longer count as unread", unreadFromB === 0, `unread=${unreadFromB}`);

// On prod the trigger runs as the blocking member, and enforce_message_non_sender_read_only keeps `read` as it was on
// a row that member SENT (20261011161100: auth.uid() = sender). So D's own message to E stays unread; put it back the
// way prod leaves it, and the sweep's own block check is what must stop E's reminder about D.
await db.exec(`update public.messages set read = false where sender_id = '${D}' and receiver_id = '${E}'`);

// The 15-minute and 2-hour rungs.
await sweep("2026-11-02T16:20:00Z");
await sweep("2026-11-02T18:30:00Z");
const toA = await remindersFor(A);
check("JOB-604: no 'is waiting on your reply' reminder names the blocked person, at 15 min or 2 h",
  !toA.some((r) => r.link === link(J1, B)), JSON.stringify(toA));
check("JOB-604: someone else's unread message is still reminded", toA.some((r) => r.link === link(J2, C)), JSON.stringify(toA));
const toD = await remindersFor(D);
check("JOB-604: the blocker gets no reminder about the person they blocked", !toD.some((r) => r.link === link(J3, E)), JSON.stringify(toD));
const toE = await remindersFor(E);
check("JOB-604: the blocked person gets no reminder about the blocker either", !toE.some((r) => r.link === link(J3, D)), JSON.stringify(toE));

// The block itself never fails because of this trigger.
const blocks = (await q(`select count(*)::int n from public.user_blocks`))[0].n;
check("the blocks themselves were saved", blocks === 2, `blocks=${blocks}`);

const acl = (await q(`select proname, proacl::text a from pg_proc where proname in ('sweep_unread_message_reminders', 'clear_message_alerts_across_block')`));
check("no EXECUTE for PUBLIC, anon or authenticated on either function",
  MODE === "skip" || acl.every((r) => !/(^|[{,])=X|anon=X|authenticated=X/.test(r.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
