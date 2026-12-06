#!/usr/bin/env node
/**
 * PGlite proof for *_declutter_question_emails (FTU-0561, fix queue 1203 Q1-10): a Declutter question and the
 * seller's answer are emailed, without the words asked or answered, at most once per item page per person per 15 min.
 *
 *   node src/test/pglite/declutterQuestionEmails.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterQuestionEmails.pglite.mjs # RED: the chain before it
 *   MUTANT=<name> node src/test/pglite/declutterQuestionEmails.pglite.mjs      # each must FAIL
 *
 * The real chain, read from the migrations (never retyped): declutter_question_notice (newest) on its real trigger
 * (trg_declutter_questions_notice, as 20261028162048 creates it), send_notice_email (newest before this migration),
 * and, with NEW_MIGRATION=skip, email_declutter_notice and trg_email_declutter_notice as they were before it.
 * Stubbed, and said so: declutter_notify (inserts the notifications row with the given type, as
 * declutter_notify_strict does once declutter_notice_type has mapped the two question titles to declutter_questions);
 * are_users_blocked (false); is_test_member (a fixed test id); get_supabase_url / get_service_role_key (fixed
 * strings); net.http_post (records each call: the real one queues send-notification-email); log_notification;
 * log_cron_defect; member_display_name (first word and last initial, as the real one does for "Bea Buyer"; only the
 * named mutant calls it: Q2278 says the seller never learns who asked).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_declutter_question_emails.sql"));
if (!FILE) throw new Error("migration *_declutter_question_emails.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // the trigger does not fire for question notices
  nokind: ["'declutter_refunds', 'declutter_questions')", "'declutter_refunds')"],
  // the asker's own words go into the email
  leak: ["PERFORM public.send_notice_email(NEW.user_id, NEW.title, v_message, NEW.type, NEW.link, NULL);", "PERFORM public.send_notice_email(NEW.user_id, NEW.title, NEW.message, NEW.type, NEW.link, NULL);"],
  // no 15-minute limit
  nothrottle: ["                  AND n.created_at > NEW.created_at - interval '15 minutes') THEN", "                  AND false) THEN"],
  // a test account is emailed
  testmailed: ["  IF NEW.user_id IS NULL OR public.is_test_member(NEW.user_id) THEN", "  IF NEW.user_id IS NULL THEN"],
  // the asker's name goes back into the seller's email (Q2278: never)
  named: ["      v_message := format('Someone asked a question about \"%s\"', v_title);",
    "      v_message := format('%s asked a question about \"%s\"', COALESCE((SELECT public.member_display_name(p.full_name, 'Someone') FROM public.declutter_questions q LEFT JOIN public.profiles p ON p.user_id = q.asker_id WHERE q.item_id = v_item_id AND q.created_at = now() ORDER BY q.id LIMIT 1), 'Someone'), v_title);"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the chain before the fix (expect FAILs)`);
const { check, failures } = checker();

const BUYER = "a0000000-0000-0000-0000-000000000001";
const SELLER = "a0000000-0000-0000-0000-000000000002";
const TESTER = "a0000000-0000-0000-0000-000000000003";
const ITEM = "b0000000-0000-0000-0000-000000000001";
const ITEM2 = "b0000000-0000-0000-0000-000000000002";
const TITEM = "b0000000-0000-0000-0000-000000000003";

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await db.exec(`
  create schema auth; create schema net;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${BUYER}'), ('${SELLER}'), ('${TESTER}');
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false);
  insert into public.profiles values ('${BUYER}', 'Bea Buyer', false), ('${SELLER}', 'Sam Seller', false), ('${TESTER}', 'Test T', true);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text,
    message text, link text, job_id uuid, declutter_ref uuid, created_at timestamptz default now());
  create table public.net_calls (id serial primary key, url text, body jsonb);
  create table public.notification_logs (user_id uuid, category text, channel text, status text, subject text, job_id uuid, error text);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as
    $f$ insert into public.net_calls (url, body) values (url, body) returning id::bigint $f$;
  create function public.get_supabase_url() returns text language sql stable as $f$ select 'https://x.supabase.co' $f$;
  create function public.get_service_role_key() returns text language sql stable as $f$ select 'k' $f$;
  create function public.log_notification(_user_id uuid, _category text, _channel text, _status text, _subject text default null,
    _job_id uuid default null, _error text default null, _message_id text default null) returns void language sql as
    $f$ insert into public.notification_logs values (_user_id, _category, _channel, _status, _subject, _job_id, _error) $f$;
  create function public.is_test_member(p uuid) returns boolean language sql stable as $f$ select p = '${TESTER}'::uuid $f$;
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.log_cron_defect(a text, b text, c text, d jsonb default null) returns void language sql as $f$ select null::void $f$;
  create function public.member_display_name(n text, f text default 'A neighbor') returns text language sql immutable as
    $f$ select case when coalesce(btrim(n), '') = '' then f
                    when position(' ' in btrim(n)) = 0 then btrim(n)
                    else split_part(btrim(n), ' ', 1) || ' ' || left(split_part(btrim(n), ' ', 2), 1) || '.' end $f$;
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
    returns void language sql as
    $f$ insert into public.notifications (user_id, type, title, message, link) values (p_user, p_type, p_title, p_message, p_link) $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text);
  insert into public.declutter_items values ('${ITEM}', '${SELLER}', 'Brita bottle'), ('${ITEM2}', '${SELLER}', 'Oak chair'),
    ('${TITEM}', '${TESTER}', 'Test lamp');
  create table public.declutter_questions (id uuid primary key default gen_random_uuid(), item_id uuid, asker_id uuid,
    question text, answer text, answered_at timestamptz, removed_at timestamptz, created_at timestamptz not null default now());
`);
for (const n of ["send_notice_email", "declutter_question_notice"]) await db.exec(newestFunctionSql(n, VERSION).sql);
await db.exec(`CREATE TRIGGER trg_declutter_questions_notice
  AFTER INSERT OR UPDATE OF answered_at ON public.declutter_questions
  FOR EACH ROW EXECUTE FUNCTION public.declutter_question_notice();`);
if (MODE === "skip") {
  // The chain before: the newest email_declutter_notice and trg_email_declutter_notice before this migration.
  await db.exec(newestFunctionSql("email_declutter_notice", VERSION).sql);
  const prior = readMigration("20261110205345_push_titles_fit_lock_screen.sql");
  const start = prior.indexOf("DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;");
  const end = prior.indexOf("EXECUTE FUNCTION public.email_declutter_notice();", start) + "EXECUTE FUNCTION public.email_declutter_notice();".length;
  await db.exec(prior.slice(start, end));
} else {
  for (let i = 0; i < 3; i++) await db.exec(FIX);
}

const calls = async () => q("select body from public.net_calls order by id");
const count = async () => Number((await q("select count(*)::int n from public.net_calls"))[0].n);

// 1. A buyer asks: the seller is emailed with the item, never the question and never who asked (Q2278).
let n0 = await count();
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${ITEM}', '${BUYER}', 'Is the filter new? Call me at the store')`);
let mail = (await calls()).slice(n0);
check("a question emails the seller once", mail.length === 1 && mail[0]?.body.user_id === SELLER, `${mail.length} call(s)`);
check('the email names the item, not the asker: Someone asked a question about "Brita bottle"',
  mail[0]?.body.message === 'Someone asked a question about "Brita bottle"', mail[0]?.body.message);
check("the seller's email does not carry the asker's name (Bea, Bea B., Buyer)", !/Bea|Buyer/.test(JSON.stringify(mail[0]?.body ?? {})));
check("the email carries neither the question's words nor the bell's own text", !/filter|store/i.test(JSON.stringify(mail[0]?.body ?? {})));
check("it goes under the notice's own kind and title, so the Questions email switch decides",
  mail[0]?.body.type === "declutter_questions" && mail[0]?.body.title === "New question" && mail[0]?.body.link === `/declutter/item/${ITEM}`,
  `${mail[0]?.body.type} ${mail[0]?.body.title}`);
const bell = (await q(`select message from public.notifications where user_id = '${SELLER}' order by created_at desc limit 1`))[0];
check("the bell row still shows the question (unchanged)", /Is the filter new\?/.test(bell?.message ?? ""), bell?.message);

// 2. A second question on the same item inside 15 minutes: bell yes, email no.
n0 = await count();
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${ITEM}', '${BUYER}', 'Does it come with the lid?')`);
check("a second question on the same item inside 15 minutes is not emailed", (await count()) - n0 === 0, `${(await count()) - n0} call(s)`);
check("…but it is still in the bell", Number((await q(`select count(*)::int n from public.notifications where user_id = '${SELLER}' and type = 'declutter_questions'`))[0].n) === 2);

// 3. Another item is its own thread.
n0 = await count();
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${ITEM2}', '${BUYER}', 'What wood is it?')`);
mail = (await calls()).slice(n0);
check("a question on a different item is emailed", mail.length === 1 && mail[0]?.body.message === 'Someone asked a question about "Oak chair"', mail[0]?.body.message);
check("that email does not name the asker either", !/Bea|Buyer/.test(JSON.stringify(mail[0]?.body ?? {})));

// 4. After 15 minutes the same item emails again.
await q(`update public.notifications set created_at = created_at - interval '16 minutes' where user_id = '${SELLER}' and link = '/declutter/item/${ITEM}'`);
n0 = await count();
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${ITEM}', '${BUYER}', 'Still for sale?')`);
check("after 15 minutes the same item emails again", (await count()) - n0 === 1, `${(await count()) - n0} call(s)`);

// 5. The seller answers: the asker is emailed, without the answer.
n0 = await count();
await q(`update public.declutter_questions set answer = 'Yes, new filter, text 337-555-0100', answered_at = now() where item_id = '${ITEM2}'`);
mail = (await calls()).slice(n0);
check("an answer emails the asker once", mail.length === 1 && mail[0]?.body.user_id === BUYER && mail[0]?.body.title === "The seller answered", `${mail.length} call(s)`);
check('the answer email says: The seller answered your question about "Oak chair"', mail[0]?.body.message === 'The seller answered your question about "Oak chair"', mail[0]?.body.message);
check("the answer's words are not in the email", !/filter|337/.test(JSON.stringify(mail[0]?.body ?? {})));

// 6. A test account is never emailed.
n0 = await count();
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${TITEM}', '${BUYER}', 'Hello there')`);
check("a question to a test account is not emailed", (await count()) - n0 === 0);

// 7. Other kinds are unchanged: an action notice is still emailed with its own message; a chat line still is not.
n0 = await count();
await q(`insert into public.notifications (user_id, type, title, message, link) values ('${BUYER}', 'declutter_sales', 'Reserved for you: check out within 30 minutes', 'm1', '/declutter?view=cart')`);
mail = (await calls()).slice(n0);
check("an action notice is still emailed, with its own words", mail.length === 1 && mail[0]?.body.message === "m1", mail[0]?.body.message);
n0 = await count();
await q(`insert into public.notifications (user_id, type, title, message, link) values ('${BUYER}', 'declutter_sales', 'New message about your order', 'hi', '/declutter?tab=buying')`);
check("an order-chat line is still not emailed (the Unread message reminder is)", (await count()) - n0 === 0);
n0 = await count();
await q(`insert into public.notifications (user_id, type, title, message, link) values ('${BUYER}', 'declutter_questions', 'Something new', 'secret words', '/declutter/item/${ITEM}')`);
check("any other question-kind title is not emailed, so no member text can ride along", (await count()) - n0 === 0);

// grants
const acl = (await q(`select proacl::text a from pg_proc where proname = 'email_declutter_notice'`))[0]?.a ?? "";
check("the trigger function is nobody's to call (no PUBLIC/anon/authenticated EXECUTE)", !/(^|[{,])(=|anon=|authenticated=)X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAIL` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
