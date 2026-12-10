#!/usr/bin/env node
/**
 * PGlite proof for 20261209212000_q4_60_cancel_tracking_backout_rows (fix queue 1203, packet Q4-60).
 *
 *   node src/test/pglite/q460CancelTrackingBackout.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q460CancelTrackingBackout.pglite.mjs # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). The "before" world runs the newest
 * definitions before this migration, cut from their own files: enforce_jobs_arrival_integrity (20260915074058),
 * the job_tracking write policies (20260915055415), enforce_job_tracking_arrival_gate (20261103230126) and
 * sweep_backout_notice_reminders (20261019020032). Stubbed, said so: backout_notice_text / backout_notice_applies /
 * close_moot_backout_notices (fixed text, always applies, closes nothing) and are_users_blocked (a blocks table).
 *
 * JOB-416: on the way -> no-show reopen -> rehire: the new Helpr starts with no on-the-way or day-of stamp.
 * JOB-418: on the way, then the poster cancels: the Helpr's UPDATE is refused and the poster reads NULL coordinates;
 *          a block refuses the Helpr's write on a live job; a no-show reopen clears the old Helpr's position; a
 *          live job's ping still works; a completed job's row is left alone. Review round: a revision_requested job's
 *          working and done writes pass; the tracker's 'done' write after the release completed the job passes; a
 *          position ping on a completed or cancelled job is still refused.
 * JOB-418 backfill: rows seeded BEFORE the migration (a cancelled job, a no-show Helpr who left a reopened job, a
 *          replaced Helpr) read NULL after it; a live, a completed and a crew job's rows keep their position.
 * JOB-423: three sweep runs for one back-out leave ONE bell row, and each run still INSERTs (push/SMS fire).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
// NEW_SQL_PATH: run an earlier cut of this migration instead (used to show the review's red cases).
const NEW = process.env.NEW_SQL_PATH
  ? readFileSync(process.env.NEW_SQL_PATH, "utf8")
  : read(`${MIGDIR}20261209212000_q4_60_cancel_tracking_backout_rows.sql`);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definitions (expect FAILs)`);

function cut(file, name) {
  const sql = read(MIGDIR + file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}
function cutBlock(file, startMarker, endMarker) {
  const sql = read(MIGDIR + file);
  const s = sql.indexOf(startMarker);
  const e = sql.indexOf(endMarker, s);
  return sql.slice(s, e + endMarker.length);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const POSTER = "71c56dfb-b326-4010-b960-b18dd3966e7f";
const HELPER = "437de07d-1bd7-46c8-a451-6b46aa3bcad5";
const HELPER2 = "5a2b3c4d-0000-4000-8000-000000000002";
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
  $f$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $f$;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT auth.uid() IS NULL
     AND coalesce(auth.role(), '') NOT IN ('anon', 'authenticated')
     AND coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
$f$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status public.job_status NOT NULL DEFAULT 'accepted', title text,
  date_needed date, start_time time, is_group_job boolean DEFAULT false,
  helper_completed_at timestamptz, poster_completed_at timestamptz,
  helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
  poster_confirmed_working_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_arrival_near_miss_ft int,
  helper_on_the_way_at timestamptz, helper_dayof_confirmed_at timestamptz,
  require_photo_proof boolean DEFAULT true, proof_before_urls text[]
);
CREATE TABLE public.group_job_helpers (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, job_id uuid, helper_id uuid,
  helper_arrived_at timestamptz, poster_confirmed_arrival_at timestamptz, helper_completed_at timestamptz,
  proof_before_urls text[], helper_arrival_verified_at timestamptz);
CREATE TABLE public.job_tracking (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, job_id uuid, helper_id uuid, status text,
  latitude numeric, longitude numeric, eta_minutes int, updated_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now());
ALTER TABLE public.job_tracking ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Job participants can view tracking" ON public.job_tracking FOR SELECT USING (
  (SELECT auth.uid()) IN (SELECT customer_id FROM public.jobs WHERE id = job_tracking.job_id) OR (SELECT auth.uid()) = helper_id);
GRANT SELECT, INSERT, UPDATE ON public.job_tracking TO authenticated;
GRANT SELECT, UPDATE ON public.jobs TO authenticated;
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE FUNCTION public.are_users_blocked(_user_a uuid, _user_b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id = _user_a AND b.blocked_id = _user_b) OR (b.blocker_id = _user_b AND b.blocked_id = _user_a)) $f$;
GRANT EXECUTE ON FUNCTION public.are_users_blocked(uuid, uuid) TO authenticated;
CREATE TABLE public.notifications (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid, title text, message text,
  type text, link text, read boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.push_log (notification_id uuid);
CREATE FUNCTION public.fan_out_stub() RETURNS trigger LANGUAGE plpgsql AS
  $f$ BEGIN INSERT INTO public.push_log VALUES (NEW.id); RETURN NEW; END $f$;
CREATE TRIGGER notifications_fan_out_to_push AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fan_out_stub();
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, user_id uuid, actor_name text,
  backout_kind text, created_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz, last_push_at timestamptz);
CREATE FUNCTION public.backout_notice_text(p_kind text, p_actor text, p_title text, OUT title text, OUT message text)
  LANGUAGE sql AS $f$ SELECT 'Job cancelled'::text, ('Sam cancelled "' || p_title || '". Don''t go.')::text $f$;
CREATE FUNCTION public.backout_notice_applies(p_kind text, p_status text) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.close_moot_backout_notices(p_job uuid) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$;
`);

// The previous definitions, as prod runs them.
await db.exec(cut("20260915074058_arrival_bad_pin_poster_confirm.sql", "enforce_jobs_arrival_integrity"));
await db.exec(`CREATE TRIGGER trg_jobs_arrival_integrity BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.enforce_jobs_arrival_integrity();`);
await db.exec(cutBlock("20260915055415_job_tracking_checkins_require_job_membership.sql", "DO $$", "END $$;"));
await db.exec(cut("20261103230126_q2390_refund_answers_admin_decisions_payout_arrival_ban_not_found_is_404.sql", "enforce_job_tracking_arrival_gate"));
await db.exec(`CREATE TRIGGER trg_job_tracking_arrival_gate BEFORE INSERT OR UPDATE ON public.job_tracking FOR EACH ROW EXECUTE FUNCTION public.enforce_job_tracking_arrival_gate();`);
await db.exec(cut("20261019020032_backout_notices_close_on_closed_job.sql", "sweep_backout_notice_reminders"));

// JOB-418 backfill: rows that already exist in prod before this migration runs. Seeded in the "before" world.
//   #20 cancelled job, Helpr's row still has a position      -> cleared
//   #21 no-show reopen (helper_id NULL, open), old Helpr row -> cleared
//   #22 reassigned to HELPER2, the departed HELPER's row     -> cleared (HELPER2's own row kept)
//   #23 live job, the hired Helpr's row                      -> kept
//   #24 completed job                                        -> kept
//   #25 crew job, a member's row (not jobs.helper_id)        -> kept
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, is_group_job) VALUES
  ('${id(20)}', '${POSTER}', '${HELPER}', 'cancelled', 'Old cancel', false),
  ('${id(21)}', '${POSTER}', NULL, 'open', 'Old no-show', false),
  ('${id(22)}', '${POSTER}', '${HELPER2}', 'accepted', 'Old reassign', false),
  ('${id(23)}', '${POSTER}', '${HELPER}', 'in_progress', 'Live', false),
  ('${id(24)}', '${POSTER}', '${HELPER}', 'completed', 'Done', false),
  ('${id(25)}', '${POSTER}', NULL, 'in_progress', 'Crew', true);
  INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude, eta_minutes) VALUES
  ('${id(20)}', '${HELPER}', 'on_the_way', 30.45, -91.18, 12),
  ('${id(21)}', '${HELPER}', 'on_the_way', 30.45, -91.18, 12),
  ('${id(22)}', '${HELPER}', 'on_the_way', 30.45, -91.18, 12),
  ('${id(22)}', '${HELPER2}', 'on_the_way', 30.50, -91.20, 5),
  ('${id(23)}', '${HELPER}', 'on_the_way', 30.45, -91.18, 12),
  ('${id(24)}', '${HELPER}', 'done', 30.45, -91.18, 0),
  ('${id(25)}', '${HELPER2}', 'on_the_way', 30.45, -91.18, 12);`);

if (MODE !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
  check("applies 3x (replay-safe)", true);
}

async function as(role, uid, sql) {
  try {
    await db.exec(`set request.jwt.claim.sub = '${uid ?? ""}'; set request.jwt.claim.role = '${role}'; set role ${role};`);
    const out = await db.query(sql);
    await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claim.role;");
    return { ok: true, rows: out.rows, affected: out.affectedRows };
  } catch (e) {
    await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claim.role;");
    return { ok: false, err: String(e.message).split("\n")[0] };
  }
}

// A booked job, Helpr on the way with a live position.
async function onTheWay(n, helper = HELPER) {
  await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, helper_on_the_way_at, helper_dayof_confirmed_at)
    VALUES ('${id(n)}', '${POSTER}', '${helper}', 'in_progress', 'Mow the lawn', now() - interval '20 minutes', now() - interval '3 hours');
    INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude, eta_minutes)
    VALUES ('${id(n)}', '${helper}', 'on_the_way', 30.45, -91.18, 12);`);
}
const ping = (n, helper = HELPER) =>
  as("authenticated", helper, `UPDATE public.job_tracking SET latitude = 30.46, longitude = -91.17 WHERE job_id = '${id(n)}'`);
const posterReads = async (n) =>
  (await as("authenticated", POSTER, `SELECT latitude, longitude, eta_minutes FROM public.job_tracking WHERE job_id = '${id(n)}'`)).rows ?? [];

// JOB-418 backfill ---------------------------------------------------------------------------------------------
{
  const pos = async (n, helper) => (await db.query(`SELECT latitude, longitude, eta_minutes, status FROM public.job_tracking
    WHERE job_id = '${id(n)}' AND helper_id = '${helper}'`)).rows[0];
  const cleared = (r) => r && r.latitude === null && r.longitude === null && r.eta_minutes === null;
  const kept = (r) => r && r.latitude !== null && r.longitude !== null && r.eta_minutes !== null;
  const r20 = await pos(20, HELPER);
  check("JOB-418 backfill: an already-cancelled job's row loses its position, keeps its step", cleared(r20) && r20.status === "on_the_way", JSON.stringify(r20));
  const r21 = await pos(21, HELPER);
  check("JOB-418 backfill: a no-show Helpr who already left a reopened job loses their position", cleared(r21), JSON.stringify(r21));
  const r22 = await pos(22, HELPER);
  check("JOB-418 backfill: a Helpr already replaced on a job loses their position", cleared(r22), JSON.stringify(r22));
  check("JOB-418 backfill: the new Helpr's row on that job keeps its position", kept(await pos(22, HELPER2)));
  check("JOB-418 backfill: a live job's row keeps its position", kept(await pos(23, HELPER)));
  check("JOB-418 backfill: a completed job's row keeps its position", kept(await pos(24, HELPER)));
  check("JOB-418 backfill: a crew member's row keeps its position", kept(await pos(25, HELPER2)));
  const seen20 = await posterReads(20);
  check("JOB-418 backfill: the poster reads NULL coordinates on the old cancelled job", seen20.length === 1 && seen20[0].latitude === null, JSON.stringify(seen20));
}

// JOB-416 ------------------------------------------------------------------------------------------------------
await onTheWay(1);
// report_helper_no_show's reopen (the trusted ladder write clears helper_id and reopens).
await db.exec(`UPDATE public.jobs SET helper_id = NULL, status = 'open' WHERE id = '${id(1)}'`);
await db.exec(`UPDATE public.jobs SET helper_id = '${HELPER2}', status = 'accepted' WHERE id = '${id(1)}'`);
const rehired = (await db.query(`SELECT helper_on_the_way_at, helper_dayof_confirmed_at FROM public.jobs WHERE id = '${id(1)}'`)).rows[0];
check("JOB-416: after a no-show and a rehire, the new Helpr has no on-the-way stamp", rehired.helper_on_the_way_at === null, String(rehired.helper_on_the_way_at));
check("JOB-416: ...and no day-of confirm stamp", rehired.helper_dayof_confirmed_at === null, String(rehired.helper_dayof_confirmed_at));
await onTheWay(2);
await db.exec(`UPDATE public.jobs SET status = 'completed', helper_completed_at = now() WHERE id = '${id(2)}'`);
const done = (await db.query(`SELECT helper_on_the_way_at FROM public.jobs WHERE id = '${id(2)}'`)).rows[0];
check("JOB-416: a job that just changes status keeps its on-the-way stamp", done.helper_on_the_way_at !== null);

// JOB-418 ------------------------------------------------------------------------------------------------------
await onTheWay(3);
const livePing = await ping(3);
check("JOB-418: a live job's position ping still works", livePing.ok && livePing.affected === 1, JSON.stringify(livePing));
// poster_cancel_job runs as the poster and keeps helper_id on the row.
const cancel = await as("authenticated", POSTER, `UPDATE public.jobs SET status = 'cancelled' WHERE id = '${id(3)}'`);
check("JOB-418: the poster's cancel itself goes through", cancel.ok && cancel.affected === 1, JSON.stringify(cancel));
const afterCancel = await ping(3);
check("JOB-418: after the cancel, the Helpr's UPDATE is refused", afterCancel.ok && afterCancel.affected === 0, JSON.stringify(afterCancel));
const seen = await posterReads(3);
check("JOB-418: the poster reads NULL coordinates", seen.length === 1 && seen[0].latitude === null && seen[0].longitude === null && seen[0].eta_minutes === null, JSON.stringify(seen));
const ins = await as("authenticated", HELPER, `INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude) VALUES ('${id(3)}', '${HELPER}', 'on_the_way', 1, 1)`);
check("JOB-418: a new tracking row on the cancelled job is refused", !ins.ok, JSON.stringify(ins));

await onTheWay(4);
await db.exec(`INSERT INTO public.user_blocks VALUES ('${POSTER}', '${HELPER}')`);
const blockedPing = await ping(4);
check("JOB-418: once the two are blocked, the Helpr's UPDATE is refused", blockedPing.ok && blockedPing.affected === 0, JSON.stringify(blockedPing));
await db.exec(`DELETE FROM public.user_blocks`);

await onTheWay(5);
const noShow = await as("authenticated", POSTER, `UPDATE public.jobs SET helper_id = NULL, status = 'open' WHERE id = '${id(5)}'`);
check("JOB-418: the poster's no-show reopen goes through", noShow.ok && noShow.affected === 1, JSON.stringify(noShow));
const raw5 = (await db.query(`SELECT latitude, status FROM public.job_tracking WHERE job_id = '${id(5)}'`)).rows[0];
check("JOB-418: the no-show Helpr's last position is cleared, their step kept", raw5.latitude === null && raw5.status === "on_the_way", JSON.stringify(raw5));

await onTheWay(6);
await db.exec(`UPDATE public.jobs SET status = 'completed', helper_completed_at = now() WHERE id = '${id(6)}'`);
const raw6 = (await db.query(`SELECT latitude FROM public.job_tracking WHERE job_id = '${id(6)}'`)).rows[0];
check("JOB-418: a completed job's tracking row is left alone", raw6.latitude !== null, JSON.stringify(raw6));

// JOB-418 review round: the live statuses the policies must still allow, and the ones they must not.
// revision_requested: the poster asked for changes; the Helpr goes back to working, then done.
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, poster_confirmed_arrival_at, helper_arrived_at, proof_before_urls)
  VALUES ('${id(8)}', '${POSTER}', '${HELPER}', 'revision_requested', 'Fix the gutter', now() - interval '2 hours', now() - interval '2 hours', ARRAY['b.jpg']);
  INSERT INTO public.job_tracking (job_id, helper_id, status) VALUES ('${id(8)}', '${HELPER}', 'done');`);
const revWorking = await as("authenticated", HELPER, `UPDATE public.job_tracking SET status = 'working', latitude = 30.4, longitude = -91.1 WHERE job_id = '${id(8)}'`);
check("JOB-418: a revision_requested job's 'working' write passes", revWorking.ok && revWorking.affected === 1, JSON.stringify(revWorking));
await db.exec(`UPDATE public.jobs SET helper_completed_at = now() WHERE id = '${id(8)}'`);
const revDone = await as("authenticated", HELPER, `UPDATE public.job_tracking SET status = 'done' WHERE job_id = '${id(8)}'`);
check("JOB-418: a revision_requested job's 'done' write passes", revDone.ok && revDone.affected === 1, JSON.stringify(revDone));
await db.exec(`DELETE FROM public.job_tracking WHERE job_id = '${id(8)}'`);
const revIns = await as("authenticated", HELPER, `INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude) VALUES ('${id(8)}', '${HELPER}', 'working', 30.4, -91.1)`);
check("JOB-418: a revision_requested job's first tracker INSERT passes", revIns.ok && revIns.affected === 1, JSON.stringify(revIns));

// statusUpdate.ts: create-payment 'release' completes the job FIRST, then the tracker writes 'done' (with the
// last location). Both the UPDATE of an existing row and the INSERT of a first row must pass.
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, helper_completed_at, poster_completed_at)
  VALUES ('${id(9)}', '${POSTER}', '${HELPER}', 'completed', 'Haul the couch', now(), now());
  INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude) VALUES ('${id(9)}', '${HELPER}', 'working', 30.4, -91.1);`);
const doneAfterRelease = await as("authenticated", HELPER, `UPDATE public.job_tracking SET status = 'done', latitude = 30.41, longitude = -91.11 WHERE job_id = '${id(9)}'`);
check("JOB-418: the tracker's 'done' UPDATE after the job is completed passes", doneAfterRelease.ok && doneAfterRelease.affected === 1, JSON.stringify(doneAfterRelease));
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, helper_completed_at, poster_completed_at)
  VALUES ('${id(10)}', '${POSTER}', '${HELPER}', 'completed', 'Rake the leaves', now(), now());`);
const doneInsAfterRelease = await as("authenticated", HELPER, `INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude) VALUES ('${id(10)}', '${HELPER}', 'done', 30.4, -91.1)`);
check("JOB-418: the tracker's first 'done' INSERT after the job is completed passes", doneInsAfterRelease.ok && doneInsAfterRelease.affected === 1, JSON.stringify(doneInsAfterRelease));

// Still refused: a position ping (step unchanged, not done) on a completed job, and any non-done write on it.
await onTheWay(11);
await db.exec(`UPDATE public.jobs SET status = 'completed', helper_completed_at = now(), poster_completed_at = now() WHERE id = '${id(11)}'`);
const completedPing = await ping(11);
check("JOB-418: a position ping on a completed job is refused", !completedPing.ok || completedPing.affected === 0, JSON.stringify(completedPing));
const completedIns = await as("authenticated", HELPER, `INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude) VALUES ('${id(11)}', '${HELPER}', 'on_the_way', 1, 1)`);
check("JOB-418: a non-done tracker INSERT on a completed job is refused", !completedIns.ok, JSON.stringify(completedIns));
// Cancelled: even a 'done' step is refused (the cancel path above already covers the ping).
const cancelledDone = await as("authenticated", HELPER, `UPDATE public.job_tracking SET status = 'done' WHERE job_id = '${id(3)}'`);
check("JOB-418: a 'done' write on a cancelled job is refused", !cancelledDone.ok || cancelledDone.affected === 0, JSON.stringify(cancelledDone));

// JOB-423 ------------------------------------------------------------------------------------------------------
const startSoon = `((now() + interval '6 hours') at time zone 'America/Chicago')`;
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, date_needed, start_time)
  VALUES ('${id(7)}', '${POSTER}', NULL, 'open', 'Paint the fence', (${startSoon})::date, (${startSoon})::time);
  INSERT INTO public.backout_notices (job_id, user_id, actor_name, backout_kind, created_at)
  VALUES ('${id(7)}', '${HELPER}', 'Sam', 'poster_cancelled', now() - interval '1 hour');`);
const runs = [];
for (let i = 0; i < 3; i++) {
  // The clock moves 2 hours between runs: the notice and the rows already written age together.
  await db.exec(`UPDATE public.backout_notices SET last_push_at = NULL, created_at = created_at - interval '2 hours'`);
  await db.exec(`UPDATE public.notifications SET created_at = created_at - interval '2 hours' WHERE user_id = '${HELPER}'`);
  runs.push((await db.query(`SELECT public.sweep_backout_notice_reminders() AS n`)).rows[0].n);
}
const pushes = (await db.query(`SELECT count(*)::int c FROM public.push_log`)).rows[0].c;
const bell = (await db.query(`SELECT count(*)::int c, bool_and(NOT read) unread FROM public.notifications WHERE user_id = '${HELPER}'`)).rows[0];
check("JOB-423: every 2-hour run still sends (3 runs, 3 pushes)", runs.join(",") === "1,1,1" && pushes === 3, `runs ${runs} pushes ${pushes}`);
check("JOB-423: the bell holds ONE unread row for the back-out", bell.c === 1 && bell.unread === true, JSON.stringify(bell));
const otherJob = (await db.query(`SELECT count(*)::int c FROM public.notifications`)).rows[0].c;
check("JOB-423: nothing else is removed", otherJob === 1);

if (MODE !== "skip") {
  const g = (await db.query(`SELECT has_function_privilege('authenticated', 'public.clear_tracking_position_on_job_exit()', 'EXECUTE') a,
    has_function_privilege('authenticated', 'public.sweep_backout_notice_reminders()', 'EXECUTE') b`)).rows[0];
  check("grants: neither function is callable by members", g.a === false && g.b === false, JSON.stringify(g));
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
