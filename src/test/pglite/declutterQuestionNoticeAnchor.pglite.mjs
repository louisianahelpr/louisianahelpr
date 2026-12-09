#!/usr/bin/env node
/**
 * PGlite proof for *_declutter_question_notice_anchor (DEC-048 / FTU-1059, fix queue 1203 Q4-44): the "New question"
 * and "The seller answered" notices link to the item's questions (#declutter-questions), not the top of the page.
 *
 *   node src/test/pglite/declutterQuestionNoticeAnchor.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterQuestionNoticeAnchor.pglite.mjs # RED: the chain before it
 *
 * The real chain, read from the migrations: declutter_question_notice (newest before this one with skip, else this
 * migration) on its real trigger. Stubbed, and said so: declutter_notify (inserts the notifications row),
 * are_users_blocked (false), log_cron_defect.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_declutter_question_notice_anchor.sql"));
if (!FILE) throw new Error("migration *_declutter_question_notice_anchor.sql not found");
const VERSION = FILE.slice(0, 14);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the chain before the fix (expect FAILs)`);
const { check, failures } = checker();
const BUYER = "a0000000-0000-0000-0000-000000000001";
const SELLER = "a0000000-0000-0000-0000-000000000002";
const ITEM = "b0000000-0000-0000-0000-000000000001";

const db = new PGlite();
const q = async (sql) => (await db.query(sql)).rows;
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text,
    message text, link text, created_at timestamptz default now());
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.log_cron_defect(a text, b text, c text, d jsonb default null) returns void language sql as $f$ select null::void $f$;
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
    returns void language sql as
    $f$ insert into public.notifications (user_id, type, title, message, link) values (p_user, p_type, p_title, p_message, p_link) $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text);
  insert into public.declutter_items values ('${ITEM}', '${SELLER}', 'Brita bottle');
  create table public.declutter_questions (id uuid primary key default gen_random_uuid(), item_id uuid, asker_id uuid,
    question text, answer text, answered_at timestamptz, removed_at timestamptz, created_at timestamptz not null default now());
`);
if (MODE === "skip") await db.exec(newestFunctionSql("declutter_question_notice", VERSION).sql);
else for (let i = 0; i < 3; i++) await db.exec(readMigration(FILE));
await db.exec(`CREATE TRIGGER trg_declutter_questions_notice
  AFTER INSERT OR UPDATE OF answered_at ON public.declutter_questions
  FOR EACH ROW EXECUTE FUNCTION public.declutter_question_notice();`);

const want = `/declutter/item/${ITEM}#declutter-questions`;
await q(`insert into public.declutter_questions (item_id, asker_id, question) values ('${ITEM}', '${BUYER}', 'Is the filter new?')`);
const asked = (await q(`select title, link, message from public.notifications where user_id = '${SELLER}'`))[0];
check("New question goes to the seller", asked?.title === "New question", asked?.title);
check("New question links to the questions", asked?.link === want, asked?.link);
check("the bell text is unchanged", /Is the filter new\?/.test(asked?.message ?? ""), asked?.message);
await q(`update public.declutter_questions set answer = 'Yes', answered_at = now()`);
const answered = (await q(`select title, link from public.notifications where user_id = '${BUYER}'`))[0];
check("The seller answered goes to the asker", answered?.title === "The seller answered", answered?.title);
check("The seller answered links to the questions", answered?.link === want, answered?.link);
const acl = (await q(`select proacl::text a from pg_proc where proname = 'declutter_question_notice'`))[0]?.a ?? "";
check("the trigger function is nobody's to call", !/(^|[{,])(=|anon=|authenticated=)X/.test(acl), acl);
console.log(failures() ? `\n${failures()} FAIL` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
