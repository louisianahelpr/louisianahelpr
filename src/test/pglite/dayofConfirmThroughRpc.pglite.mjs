#!/usr/bin/env node
/**
 * PGlite proof for 20261206043000_dayof_confirm_through_rpc (fix queue 1203 Q4-08, JOB-238).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/dayofConfirmThroughRpc.pglite.mjs
 *
 * World: seriesWorld.mjs (the real jobs trigger chain from the newest migrations before this one, including
 * enforce_helper_jobs_column_whitelist), plus the newest enforce_poster_jobs_money_lock before this migration on
 * its own trigger, and a poster_confirmed_at / helper_on_the_way_at column the base table lacks.
 *
 * RED (the triggers before this migration): the booked Helpr stamps helper_dayof_confirmed_at three days early
 * with a made-up time, and the poster stamps poster_confirmed_at, each with a plain UPDATE.
 * GREEN (migration applied 3x): both direct stamps are refused; clears still pass; confirm_job_still_on stamps the
 * server clock only inside the window, only for the job's poster or booked Helpr, only on a booked job; a real stamp
 * queues exactly one job_confirmed notice (and its email) to the other side in the same transaction, a second tap none.
 */
import { PGlite, readMigration, baseSchema, newestFunctionSql, as, checker, refused, USERS } from "./seriesWorld.mjs";

const THIS = "20261206043000_dayof_confirm_through_rpc.sql";
const BEFORE = THIS.slice(0, 14);
const FIX = readMigration(THIS);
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
    add column stripe_payment_intent_id text, add column tax_kind text, add column materials_note text;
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

const stampOf = async (id) =>
  (await db.query(`select helper_dayof_confirmed_at h, poster_confirmed_at p from public.jobs where id = '${id}'`)).rows[0];

async function directWrites() {
  await db.exec(SEED);
  const helprEarly = await as(db, "authenticated", A,
    `update public.jobs set helper_dayof_confirmed_at = '2031-01-01T12:00:00Z' where id = '${J(1)}' returning id`);
  const posterEarly = await as(db, "authenticated", P,
    `update public.jobs set poster_confirmed_at = '2031-01-01T12:00:00Z' where id = '${J(1)}' returning id`);
  const after = await stampOf(J(1));
  const helprClear = await as(db, "authenticated", A,
    `update public.jobs set helper_dayof_confirmed_at = null where id = '${J(5)}' returning id`);
  const posterClear = await as(db, "authenticated", P,
    `update public.jobs set poster_confirmed_at = null where id = '${J(5)}' returning id`);
  return { helprEarly, posterEarly, after, helprClear, posterClear };
}

console.log("── RED: the triggers before this migration ───────────────────────────");
const before = await directWrites();
check("R JOB-238 the booked Helpr stamps the day-before confirm three days early with a made-up time",
  before.helprEarly.ok && before.helprEarly.rows.length === 1 && before.after.h !== null, JSON.stringify(before.helprEarly));
check("R JOB-238 the poster stamps poster_confirmed_at with a plain UPDATE",
  before.posterEarly.ok && before.posterEarly.rows.length === 1 && before.after.p !== null, JSON.stringify(before.posterEarly));

for (let i = 1; i <= 3; i++) {
  try {
    await db.exec(FIX);
    console.log(`apply #${i}: OK`);
  } catch (e) {
    console.log(`apply #${i}: FAILED ${String(e.message).split("\n")[0]}`);
    process.exit(1);
  }
}

console.log("── GREEN: after the migration ────────────────────────────────────────");
const after = await directWrites();
check("A JOB-238 a direct Helpr stamp is refused (42501) and nothing is written",
  refused(after.helprEarly, /only confirm through confirm_job_still_on/) && after.after.h === null, JSON.stringify(after.helprEarly));
check("A JOB-238 a direct poster stamp is refused and nothing is written",
  refused(after.posterEarly, /only confirm through confirm_job_still_on/) && after.after.p === null, JSON.stringify(after.posterEarly));
check("A JOB-238 the Helpr may still clear their own stamp (helper_cancel_booking, helper_abort_job, ban settlements)",
  after.helprClear.ok && after.helprClear.rows.length === 1, JSON.stringify(after.helprClear));
check("A JOB-238 the poster may still clear theirs (schedule move, reopen)",
  after.posterClear.ok && after.posterClear.rows.length === 1, JSON.stringify(after.posterClear));

await db.exec(SEED);
await db.exec("delete from public.notifications; delete from public.notice_emails;");
const notices = async (id) => (await db.query(
  `select user_id u, title, message, type, link from public.notifications where job_id = '${id}' order by title`)).rows;
const emails = async (id) => (await db.query(`select user_id u, title, type from public.notice_emails where job_id = '${id}'`)).rows;
const rpc = (uid, id, role = "authenticated") => as(db, role, uid, `select public.confirm_job_still_on('${id}') at`);
const early = await rpc(A, J(1));
check("A JOB-238 confirm_job_still_on refuses before midnight the day before (confirm_not_open), nothing written",
  refused(early, /confirm_not_open/) && (await stampOf(J(1))).h === null, JSON.stringify(early));
const helpr = await as(db, "authenticated", A,
  `select public.confirm_job_still_on('${J(2)}') at, current_setting('app.confirm_rpc', true) flag, now() n`);
const helprRow = await stampOf(J(2));
check("A JOB-238 inside the window the Helpr's stamp is the server clock, returned to the caller",
  helpr.ok && helprRow.h !== null && new Date(helprRow.h).getTime() === new Date(helpr.rows[0].at).getTime()
    && new Date(helpr.rows[0].at).getTime() === new Date(helpr.rows[0].n).getTime() && helprRow.p === null, JSON.stringify(helpr));
check("A JOB-238 the confirm flag does not outlive the RPC's one UPDATE", helpr.ok && (helpr.rows[0].flag ?? "") === "", JSON.stringify(helpr.rows?.[0]));
// The day the job_confirmed template prints ("Sat, Dec 5"), from the row itself.
const day2 = (await db.query(`select to_char(date_needed, 'Dy, Mon FMDD') d from public.jobs where id = '${J(2)}'`)).rows[0].d;
const afterHelpr = await notices(J(2));
check("A JOB-238 one Helpr confirm queues exactly one notice, to the poster, in the job_confirmed template's words",
  afterHelpr.length === 1 && afterHelpr[0].u === P && afterHelpr[0].title === "User confirmed the job"
    && afterHelpr[0].message === `User confirmed "tomorrow". Next: confirm your side before ${day2}.`
    && afterHelpr[0].type === "info" && afterHelpr[0].link === `/jobs/${J(2)}`, JSON.stringify(afterHelpr));
const emailsAfterHelpr = await emails(J(2));
check("A JOB-238 and emails it once through send_notice_email (type info, as create-notification chained it)",
  emailsAfterHelpr.length === 1 && emailsAfterHelpr[0].u === P && emailsAfterHelpr[0].type === "info", JSON.stringify(emailsAfterHelpr));
const again = await rpc(A, J(2));
check("A JOB-238 a second tap returns the stamp already there", again.ok
  && new Date(again.rows[0].at).getTime() === new Date(helprRow.h).getTime(), JSON.stringify(again));
check("A JOB-238 a second tap queues no notice and no email",
  (await notices(J(2))).length === 1 && (await emails(J(2))).length === 1, JSON.stringify(await notices(J(2))));
const poster = await rpc(P, J(2));
check("A JOB-238 the poster's tap stamps poster_confirmed_at", poster.ok && (await stampOf(J(2))).p !== null, JSON.stringify(poster));
const both = (await notices(J(2))).filter((n) => n.u === A);
check("A JOB-238 the second side's confirm tells the Helpr they're both confirmed (no ask)",
  both.length === 1 && both[0].title === "You're both confirmed"
    && both[0].message === `You're both confirmed for "tomorrow" on ${day2}.`, JSON.stringify(both));
const stranger = await rpc(X, J(2));
check("A JOB-238 anyone else is refused (not_your_job)", refused(stranger, /not_your_job/), JSON.stringify(stranger));
const dead = await rpc(P, J(3));
check("A JOB-238 a cancelled job is refused (job_not_live)", refused(dead, /job_not_live/), JSON.stringify(dead));
const late = await rpc(A, J(4));
check("A JOB-238 after the job day ends the Helpr's confirm is closed (confirm_closed)", refused(late, /confirm_closed/), JSON.stringify(late));
const anon = await rpc("", J(2), "anon");
check("A JOB-238 anon has no EXECUTE", refused(anon, /permission denied/), JSON.stringify(anon));
const nullArg = await rpc(A, "00000000-0000-0000-0000-000000000000");
check("A JOB-238 an unknown job is job_not_found", refused(nullArg, /job_not_found/), JSON.stringify(nullArg));
check("A JOB-238 refused calls (early, stranger, cancelled, closed, anon, unknown) queue no notice",
  (await db.query(`select count(*)::int n from public.notifications where job_id <> '${J(2)}'`)).rows[0].n === 0
    && (await db.query(`select count(*)::int n from public.notice_emails where job_id <> '${J(2)}'`)).rows[0].n === 0);
await db.exec(`update public.profiles set full_name = null where user_id = '${A}'`);
await db.exec(`update public.jobs set helper_dayof_confirmed_at = null, poster_confirmed_at = null, title = '  ' where id = '${J(5)}'`);
await rpc(A, J(5));
const noName = await notices(J(5));
check("A JOB-238 a Helpr with no profile name reads 'Your Helpr', a blank title reads 'your job'",
  noName.length === 1 && noName[0].title === "Your Helpr confirmed the job"
    && noName[0].message.startsWith('Your Helpr confirmed "your job". Next: confirm your side before '), JSON.stringify(noName));
const afterRpc = await as(db, "authenticated", A,
  `update public.jobs set helper_dayof_confirmed_at = now() + interval '1 day' where id = '${J(2)}' returning id`);
check("A JOB-238 after a real confirm the Helpr still cannot move the stamp with a PATCH", refused(afterRpc, /confirm_job_still_on/), JSON.stringify(afterRpc));

await db.close();
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
