#!/usr/bin/env node
/**
 * PGlite proof for 20261206172129_shops_talk_unread_reminders.sql (fix queue 12-03, Q1-25: SHO-383).
 *
 * A shop chat message still unread at 15 minutes reminds its recipient once; at 2 hours once more; never more than 2
 * per chat per recipient per Louisiana day; never in the quiet hours. A reply (by side) or a read mark stops it. A
 * blocked pair, a deleted sender, a shop not on Helpr, a seed shop, a test-subject recipient and a recipient without
 * the shops switch are skipped. The notice is 'shops_messages' with the chat's own link and no message words. The
 * shared sweep runs it as a third block, 'shop_chats', and one failing half never stops the others.
 *
 *   node src/test/pglite/shopsTalkUnreadReminders.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsTalkUnreadReminders.pglite.mjs  # RED: no shop sweep
 *
 * Real: sweep_shop_talk_reminders and sweep_chat_unread_reminders (this migration, verbatim; with NEW_MIGRATION=skip
 * sweep_chat_unread_reminders comes from its newest CREATE before it, 20261101200929), unread_reminder_quiet (its
 * newest CREATE, 20261101183017). Stubbed, and said so: are_users_blocked, shop_state_ok, is_test_subject and
 * feature_enabled_for_user read small tables; declutter_notify and log_cron_defect record their calls; the job and
 * Declutter sweeps return 0 (or raise, to prove the blocks are separate).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(url("20261206172129_shops_talk_unread_reminders.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-4383-8000-${String(n).padStart(12, "0")}`;
const BUYER = id(1), OWNER = id(2), BUYER2 = id(3), TESTER = id(4), NOSWITCH = id(5), OWNER2 = id(6), OWNER3 = id(7);
const SHOP = id(50), HIDDEN = id(51), SEED = id(52);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, is_seed boolean NOT NULL DEFAULT false, ok boolean NOT NULL DEFAULT true);
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid REFERENCES public.shops(id), buyer_id uuid,
  buyer_read_at timestamptz, shop_read_at timestamptz);
CREATE TABLE public.shop_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), talk_id uuid REFERENCES public.shop_talks(id),
  sender_id uuid, sender_side text NOT NULL, body text NOT NULL DEFAULT 'hi', created_at timestamptz NOT NULL);
CREATE TABLE public.blocks (a uuid, b uuid);
CREATE TABLE public.testers (u uuid);
CREATE TABLE public.no_switch (u uuid);
CREATE TABLE public.notices (user_id uuid, type text, title text, body text, link text, other uuid);
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE TABLE public.cron_work_expectations (jobname text, note text);
INSERT INTO public.cron_work_expectations VALUES ('sweep-unread-message-reminders', 'old');
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.blocks x WHERE (x.a = $1 AND x.b = $2) OR (x.a = $2 AND x.b = $1)) $f$;
CREATE FUNCTION public.shop_state_ok(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT COALESCE((SELECT ok FROM public.shops WHERE id = p), false) $f$;
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.testers WHERE u = p) $f$;
CREATE FUNCTION public.feature_enabled_for_user(k text, p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT NOT EXISTS (SELECT 1 FROM public.no_switch WHERE u = p) $f$;
CREATE FUNCTION public.declutter_notify(u uuid, t text, ti text, b text, l text, o uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, t, ti, b, l, o) $f$;
CREATE FUNCTION public.log_cron_defect(fn text, ref text, msg text, extra jsonb) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.defects VALUES (fn, ref, msg) $f$;
CREATE FUNCTION public.sweep_unread_message_reminders(p timestamptz) RETURNS integer LANGUAGE plpgsql AS $f$
BEGIN IF current_setting('test.jobs_fail', true) = '1' THEN RAISE EXCEPTION 'boom'; END IF; RETURN 0; END $f$;
CREATE FUNCTION public.sweep_declutter_talk_reminders(p timestamptz) RETURNS integer LANGUAGE sql AS 'SELECT 0';
${cutFn("20261101183017_unread_message_reminders.sql", "unread_reminder_quiet")}
INSERT INTO auth.users SELECT unnest(ARRAY['${BUYER}','${OWNER}','${BUYER2}','${TESTER}','${NOSWITCH}','${OWNER2}','${OWNER3}']::uuid[]);
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${OWNER}', 'Mae''s Bakery');
INSERT INTO public.shops (id, owner_id, name, ok) VALUES ('${HIDDEN}', '${OWNER2}', 'Hidden Shop', false);
INSERT INTO public.shops (id, owner_id, name, is_seed) VALUES ('${SEED}', '${OWNER3}', 'Seed Shop', true);
INSERT INTO public.testers VALUES ('${TESTER}');
INSERT INTO public.no_switch VALUES ('${NOSWITCH}');
`);
if (skip) await db.exec(cutFn("20261101200929_declutter_talk_unread_reminders.sql", "sweep_chat_unread_reminders"));
else for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const q = async (sql) => (await db.query(sql)).rows;

// 2026-12-07 is a Monday; 10:00 AM Central = 16:00Z.
const T0 = Date.parse("2026-12-07T16:00:00Z");
const at = (min) => new Date(T0 + min * 60_000).toISOString();
const sweep = async (min) => (await q(`SELECT public.sweep_chat_unread_reminders('${at(min)}') AS r`))[0].r;
const talk = async (shop, buyer) => (await q(`INSERT INTO public.shop_talks (shop_id, buyer_id) VALUES ('${shop}', '${buyer}') RETURNING id`))[0].id;
const msg = async (t, sender, side, min) => (await q(`INSERT INTO public.shop_talk_messages (talk_id, sender_id, sender_side, created_at) VALUES ('${t}', ${sender ? `'${sender}'` : "NULL"}, '${side}', '${at(min)}') RETURNING id`))[0].id;
const notices = async (u) => q(`SELECT * FROM public.notices WHERE user_id = '${u}' ORDER BY body`);
const clear = () => db.exec(`DELETE FROM public.notices`);

// A buyer writes to the shop at minute 0.
const t1 = await talk(SHOP, BUYER);
await msg(t1, BUYER, "buyer", 0);
let r = await sweep(10);
ok((await notices(OWNER)).length === 0, "nothing before 15 minutes");
r = await sweep(16);
let n = await notices(OWNER);
ok(n.length === 1, "rung 1 at 15 minutes reaches the shop's owner");
ok(n[0]?.type === "shops_messages" && n[0]?.title === "Unread message" && n[0]?.link === `/shops/${SHOP}?talk=${t1}`,
  `the notice is shops_messages with the chat's own link (${n[0]?.type} ${n[0]?.link})`);
ok(n[0]?.body === "A shopper is waiting on your reply about Mae's Bakery. Next: open the message and reply." && !/\bhi\b/.test(n[0]?.body ?? ""),
  `the shop's words, never the message (${n[0]?.body})`);
ok(r?.shop_chats === 1 && r?.job_chats === 0 && r?.declutter_chats === 0, `the shared sweep reports shop_chats (${JSON.stringify(r)})`);
await sweep(20);
ok((await notices(OWNER)).length === 1, "rung 1 is sent once");
await sweep(100);
ok((await notices(OWNER)).length === 1, "no rung 2 before 2 hours");
await sweep(125);
n = await notices(OWNER);
ok(n.length === 2 && n.some((x) => /still waiting/.test(x.body)), "rung 2 at 2 hours, in different words");
await sweep(400);
ok((await notices(OWNER)).length === 2, "no third reminder for one message");

// A second message the same day: the 2-a-day cap per chat holds.
await msg(t1, BUYER, "buyer", 300);
await sweep(330);
ok((await notices(OWNER)).length === 2, "at most 2 per chat per recipient per Louisiana day");

// The shop answers: the buyer is reminded (by the shop's name); a reply by side stops reminders to the shop.
await clear();
const t2 = await talk(SHOP, BUYER2);
await msg(t2, BUYER2, "buyer", 0);
await msg(t2, OWNER, "shop", 5);
await sweep(30);
ok((await notices(OWNER)).filter((x) => x.link.endsWith(t2)).length === 0, "the shop answered: no reminder to the shop");
n = await notices(BUYER2);
ok(n.length === 1 && n[0].body === "Mae's Bakery is waiting on your reply. Next: open the message and reply.",
  `the buyer is reminded by the shop's name (${n[0]?.body})`);

// A read mark stops it.
await clear();
const t3 = await talk(SHOP, NOSWITCH);
const t4 = await talk(SHOP, id(20));
await q(`INSERT INTO auth.users VALUES ('${id(20)}')`);
await msg(t4, OWNER, "shop", 0);
await q(`UPDATE public.shop_talks SET buyer_read_at = '${at(2)}' WHERE id = '${t4}'`);
await msg(t3, OWNER, "shop", 0);
await sweep(30);
ok((await notices(id(20))).length === 0, "a message the recipient has read is not reminded");
ok((await notices(NOSWITCH)).length === 0, "a recipient without the shops switch is skipped");

// Skips: blocked pair, deleted sender, hidden shop, seed shop, test-subject recipient, quiet hours.
await clear();
const tb = await talk(SHOP, id(21)); await q(`INSERT INTO auth.users VALUES ('${id(21)}')`);
await q(`INSERT INTO public.blocks VALUES ('${id(21)}', '${OWNER}')`);
await msg(tb, OWNER, "shop", 0);
const td = await talk(SHOP, id(22)); await q(`INSERT INTO auth.users VALUES ('${id(22)}')`);
await msg(td, null, "buyer", 0);
const th = await talk(HIDDEN, id(23)); await q(`INSERT INTO auth.users VALUES ('${id(23)}')`);
await msg(th, id(23), "buyer", 0);
const ts = await talk(SEED, id(24)); await q(`INSERT INTO auth.users VALUES ('${id(24)}')`);
await msg(ts, id(24), "buyer", 0);
const tt = await talk(SHOP, TESTER);
await msg(tt, OWNER, "shop", 0);
await sweep(30);
ok((await notices(id(21))).length === 0, "a blocked pair is skipped");
ok((await notices(OWNER)).filter((x) => x.link.endsWith(td)).length === 0, "a deleted sender (NULL sender_id) is skipped");
ok((await notices(OWNER2)).length === 0, "a shop that is not on Helpr is skipped");
ok((await notices(OWNER3)).length === 0, "a seed shop is skipped");
ok((await notices(TESTER)).length === 0, "a test-subject recipient is skipped");

await clear();
const tq = await talk(SHOP, id(25)); await q(`INSERT INTO auth.users VALUES ('${id(25)}')`);
await msg(tq, OWNER, "shop", 700); // 9:40 PM Central
await sweep(720); // 10:00 PM Central
ok((await notices(id(25))).length === 0, "nothing in the quiet hours (after 9 PM Central)");

// One failing half never stops the shop half.
await clear();
await db.exec(`SELECT set_config('test.jobs_fail', '1', false)`);
const tf = await talk(SHOP, id(26)); await q(`INSERT INTO auth.users VALUES ('${id(26)}')`);
await msg(tf, OWNER, "shop", 1340); // next morning 8:20 AM Central
r = await sweep(1360);
ok((await notices(id(26))).length === 1 && JSON.stringify(r?.failed ?? []) === '["job_chats"]',
  `a failing job half is recorded and the shop half still sends (${JSON.stringify(r)})`);

// FIXED CLOCK (Q1357): the cron job calls the wrapper with no time, so "sweep_shop_talk_reminders" reads now() (its
// DEFAULT). Its newest body reloaded with now() fixed, either side of 15 minutes.
if (!skip) {
  await db.exec(`DELETE FROM public.shop_talk_messages; DELETE FROM public.notices; SELECT set_config('test.jobs_fail', '', false);`);
  await installClock(db);
  await db.exec(onFixedClock(newestFunction("sweep_shop_talk_reminders").stmt));
  const tc = await talk(SHOP, id(27)); await q(`INSERT INTO auth.users VALUES ('${id(27)}')`);
  await msg(tc, OWNER, "shop", 2880); // two days on, 10:00 AM Central
  await setClock(db, at(2894));
  const c1 = (await q(`SELECT public.sweep_shop_talk_reminders() AS n`))[0].n;
  ok(c1 === 0 && (await notices(id(27))).length === 0, `fixed clock: 14 minutes, the no-argument sweep sends nothing (${c1})`);
  await setClock(db, at(2895));
  const c2 = (await q(`SELECT public.sweep_shop_talk_reminders() AS n`))[0].n;
  ok(c2 === 1 && (await notices(id(27))).length === 1, `fixed clock: at 15 minutes, one reminder (${c2})`);
} else {
  ok(false, "fixed clock (no shop sweep without the migration)");
}

if (!skip) {
  const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'sweep_shop_talk_reminders'`))[0]?.a ?? "";
  ok(acl.includes("service_role=X") && !acl.includes("authenticated=X") && !/(^|[{,])anon=/.test(acl), `service role only (${acl})`);
  const note = (await q(`SELECT note FROM public.cron_work_expectations`))[0].note;
  ok(/shop chat/.test(note), "the cron expectation note names shop chats");
} else {
  ok(false, "grants (no function without the migration)");
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
