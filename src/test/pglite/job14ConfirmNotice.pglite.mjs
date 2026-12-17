#!/usr/bin/env node
/**
 * PGlite proof for JOB-628 (audit 12-03), the day-before confirm notice in
 * 20261217110650_job14_notice_words_say_the_next_step.sql.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/job14ConfirmNotice.pglite.mjs
 *   NEW_MIGRATION=skip ... (red: the old words, "Next: confirm your side before <the job day>")
 *
 * World: dayofConfirmThroughRpc.pglite.mjs's (seriesWorld plus 20261206043000), then this migration's
 * job14_notice_when and confirm_job_still_on, applied 3x.
 */
import { PGlite, readMigration, baseSchema, newestFunctionSql, as, checker, refused, USERS } from "./seriesWorld.mjs";

const BASE = "20261206043000_dayof_confirm_through_rpc.sql";
const BEFORE = BASE.slice(0, 14);
const THIS = "20261217110650_job14_notice_words_say_the_next_step.sql";
const NEW = process.env.NEW_MIGRATION === "skip" ? "" : readMigration(THIS);
// Only this migration's day-before confirm pieces (the rest restate functions this world does not carry).
const piece = (sql, from, to) => { const a = sql.indexOf(from); const b = sql.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`piece ${from}`); return sql.slice(a, b + to.length); };
const FIX = NEW && [
  piece(NEW, "CREATE OR REPLACE FUNCTION public.job14_notice_when", "FROM PUBLIC, anon, authenticated;"),
  piece(NEW, "CREATE OR REPLACE FUNCTION public.confirm_job_still_on", "GRANT EXECUTE ON FUNCTION public.confirm_job_still_on(uuid) TO authenticated;"),
].join("\n");
const { P, A, X } = USERS;
const { check, failures } = checker();
const J = (n) => `c0000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
// The job's day in the job's zone, as the app counts it.
const DAY = (n) => `((now() at time zone 'America/Chicago')::date + ${n})`;

const SEED = `
  delete from public.jobs;
  insert into public.jobs (id, title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at)
  values ('${J(1)}', 'three days out', '${P}', '${A}', 'accepted', ${DAY(3)}, '23:00', now()),
         ('${J(2)}', 'tomorrow', '${P}', '${A}', 'accepted', ${DAY(1)}, '23:00', now()),
         ('${J(3)}', 'cancelled tomorrow', '${P}', null, 'cancelled', ${DAY(1)}, '23:00', null),
         ('${J(4)}', 'yesterday', '${P}', '${A}', 'accepted', ${DAY(-1)}, '23:00', now()),
         ('${J(5)}', 'tomorrow, for the clears', '${P}', '${A}', 'accepted', ${DAY(1)}, '23:00', now());
  update public.jobs set helper_dayof_confirmed_at = now(), poster_confirmed_at = now() where id = '${J(5)}';
`;

const db = new PGlite();
// The newest is_caller_banned (before this migration) reads profiles.under_13_blocked_at, which the base world's
// profiles table predates.
await db.exec(baseSchema(BEFORE).replace("auto_suspended_until timestamptz);", "auto_suspended_until timestamptz, under_13_blocked_at timestamptz);"));
await db.exec(`
  alter table public.jobs add column poster_confirmed_at timestamptz, add column helper_on_the_way_at timestamptz,
    add column stripe_payment_intent_id text, add column tax_kind text, add column materials_note text, add column accepted_at timestamptz;
  ${newestFunctionSql("enforce_poster_jobs_money_lock", BEFORE).sql}
  create trigger trg_poster_jobs_money_lock before update on public.jobs
    for each row execute function public.enforce_poster_jobs_money_lock();
  -- notifications.id is a uuid on prod (20260311004406); the base world's serial would hide a wrong RETURNING type.
  alter table public.notifications drop column id, add column id uuid primary key default gen_random_uuid();
  -- send_notice_email (20261108160000) queues send-notification-email through pg_net, which PGlite lacks: record
  -- each call instead, with the same signature.
  create table public.notice_emails (user_id uuid, title text, message text, type text, link text, job_id uuid);
  create function public.send_notice_email(p_user_id uuid, p_title text, p_message text, p_type text, p_link text, p_job_id uuid)
    returns void language sql security definer set search_path to 'public' as
    $f$ insert into public.notice_emails values (p_user_id, p_title, p_message, p_type, p_link, p_job_id) $f$;
  revoke all on function public.send_notice_email(uuid, text, text, text, text, uuid) from public, anon, authenticated;
`);


await db.exec(readMigration(BASE));
for (let i = 1; i <= 3; i++) {
  if (!FIX) break;
  try { await db.exec(FIX); console.log(`apply #${i}: OK`); }
  catch (e) { console.log(`apply #${i}: FAILED ${String(e.message).split("\n")[0]}`); process.exit(1); }
}
// Tomorrow 9:00 AM; one plain job, one series visit (never reposted), one hired late (deadline = the start).
await db.exec(`
  delete from public.notifications; delete from public.notice_emails; delete from public.jobs;
  insert into public.jobs (id, title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at, accepted_at)
  values ('${J(1)}', 'Mow', '${P}', '${A}', 'accepted', ${DAY(1)}, '09:00', now(), now() - interval '3 days'),
         ('${J(2)}', 'Visit', '${P}', '${A}', 'accepted', ${DAY(1)}, '09:00', now(), now() - interval '3 days'),
         ('${J(3)}', 'Late', '${P}', '${A}', 'accepted', ${DAY(1)}, '09:00', now(), ${DAY(1)} + time '07:30' - interval '0 minutes');
  update public.jobs set parent_job_id = '${J(1)}' where id = '${J(2)}';
  update public.jobs set accepted_at = (${DAY(1)} + time '07:30') at time zone 'America/Chicago' where id = '${J(3)}';
`);
const dy = (await db.query(`select to_char(${DAY(1)}, 'Dy') d`)).rows[0].d;
const msg = async (id, uid) => (await db.query(`select title, message from public.notifications where job_id = '${id}' and user_id = '${uid}'`)).rows;
const rpc = (uid, id) => as(db, "authenticated", uid, `select public.confirm_job_still_on('${id}') at`);

const r1 = await rpc(P, J(1));
const toHelpr = await msg(J(1), A);
check("JOB-628 the poster confirms: the Helpr reads the real deadline (2 hours before the 9 AM start) and the repost",
  r1.ok && toHelpr.length === 1 && toHelpr[0].message === `User confirmed "Mow". Next: tap Confirm you'll be there by ${dy} 7 AM, or the job is reposted to other Helprs.`,
  JSON.stringify([r1, toHelpr]));
await rpc(P, J(2));
const visit = await msg(J(2), A);
check("JOB-628 a series visit is never reposted, so the notice never says so",
  visit.length === 1 && visit[0].message === `User confirmed "Visit". Next: tap Confirm you'll be there by ${dy} 7 AM.`, JSON.stringify(visit));
await rpc(P, J(3));
const late = await msg(J(3), A);
check("JOB-628 hired inside 150 minutes: the deadline is the start, with no repost",
  late.length === 1 && late[0].message === `User confirmed "Late". Next: tap Confirm you'll be there by ${dy} 9 AM.`, JSON.stringify(late));
const r2 = await rpc(A, J(1));
const both = await msg(J(1), P);
check("JOB-628 both confirmed, to the poster: the next step is nothing until the Helpr is on the way",
  r2.ok && both.length === 1 && both[0].title === "You're both confirmed"
    && /^You're both confirmed for "Mow" on .+\. Next: nothing to do until User is on the way\.$/.test(both[0].message), JSON.stringify(both));
await db.exec(`update public.jobs set helper_dayof_confirmed_at = null, poster_confirmed_at = null where id = '${J(2)}'`);
await db.exec(`delete from public.notifications where job_id = '${J(2)}'`);
await rpc(A, J(2));
const toPoster = await msg(J(2), P);
check("JOB-628 the Helpr confirms first: the poster reads 'Confirm it's still on before it starts' with the start",
  toPoster.length === 1 && toPoster[0].message === `User confirmed they'll be at "Visit". Next: tap Confirm it's still on before it starts ${dy} 9 AM.`, JSON.stringify(toPoster));
await rpc(P, J(2));
const bothH = await msg(J(2), A);
check("JOB-628 both confirmed, to the Helpr: tap I'm on my way",
  bothH.some((n) => /^You're both confirmed for "Visit" on .+\. Next: tap I'm on my way when you leave\.$/.test(n.message)), JSON.stringify(bothH));

await db.close();
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
