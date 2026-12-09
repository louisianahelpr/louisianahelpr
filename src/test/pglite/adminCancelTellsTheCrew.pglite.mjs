#!/usr/bin/env node
/**
 * PGlite proof for 20261206143054_admin_cancel_tells_the_crew (JOB-562 review 2):
 *   - admin_cancel_job no longer turns on app.sanctioned_cancel, so notify_on_job_update (20261109231855, the LIVE
 *     newest definition, read from its file) tells every crew member and the hired Helpr '"<job>" was cancelled by our
 *     team.' A crew job has no helper_id, so this was the only notice its members got.
 *   - A disputed job is refused with 'decide_in_disputes' (escrow or payout_pending), and nothing changes.
 *   - Re-opening a cancelled job (cancelled -> open) deletes its 'admin_removed' waiver, and only that row.
 *   - The earlier guarantees still hold: the waiver is written, a party admin and a member are refused.
 *
 *   node src/test/pglite/adminCancelTellsTheCrew.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminCancelTellsTheCrew.pglite.mjs # RED (20261206133653 alone)
 *   MUTANT=<name> node src/test/pglite/adminCancelTellsTheCrew.pglite.mjs      # a planted defect: must FAIL
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const PREV = "20261206133653_admin_cancel_job_settles_no_fee.sql";
const THIS = "20261206143054_admin_cancel_tells_the_crew.sql";
const NOTIFY = "20261109231855_job_cancel_notice_says_who.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The flag is back on around the cancel write: the trigger skips the crew's notice again.
  flagOn: ["  IF COALESCE(p_removal, false) THEN\n    UPDATE public.jobs", "  PERFORM set_config('app.sanctioned_cancel', 'on', true);\n  IF COALESCE(p_removal, false) THEN\n    UPDATE public.jobs"],
  // A disputed job is cancelled like any other.
  disputeOk: ["  IF v_job.status = 'disputed' THEN\n    RAISE EXCEPTION 'decide_in_disputes'", "  IF false THEN\n    RAISE EXCEPTION 'decide_in_disputes'"],
  // Re-open leaves the waiver in place.
  noDrop: ["  DELETE FROM public.job_cancel_id_waivers w\n   WHERE w.job_id = NEW.id", "  PERFORM 1 FROM public.job_cancel_id_waivers w\n   WHERE w.job_id = NEW.id"],
  // Re-open drops every waiver, the poster's own id_check row too.
  dropAll: ["     AND w.reason = 'admin_removed';", "     ;"],
  // No waiver written by the cancel.
  noWaiver: ["  VALUES (p_job_id, 'admin_removed')\n  ON CONFLICT (job_id) DO NOTHING;", "  SELECT p_job_id, 'admin_removed' WHERE false\n  ON CONFLICT (job_id) DO NOTHING;"],
  // The party refusal is gone.
  partyOk: ["  IF v_uid = v_job.customer_id OR v_uid = v_job.helper_id\n", "  IF false\n"],
};
if (MUTANT && !MUTANTS[MUTANT]) throw new Error(`unknown MUTANT ${MUTANT}`);
let sql = readFileSync(DIR + THIS, "utf8");
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT];
  if (!sql.includes(find)) throw new Error(`MUTANT ${MUTANT}: text not found`);
  sql = sql.split(find).join(repl);
}
const notifySrc = readFileSync(DIR + NOTIFY, "utf8");
const start = notifySrc.indexOf("CREATE OR REPLACE FUNCTION public.notify_on_job_update()");
const end = notifySrc.indexOf("$function$;", start);
if (start < 0 || end < 0) throw new Error("notify_on_job_update not found in " + NOTIFY);
const NOTIFY_FN = notifySrc.slice(start, end + "$function$;".length);

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, POSTER, HELPR, ADMIN2, CREW1, CREW2] = [1, 2, 3, 4, 5, 6].map(id);
const [CREW_JOB, SOLO_JOB, DISP_ESC, DISP_PP, REOPEN, POSTER_WAIVED, OWN_POST] = [11, 12, 13, 14, 15, 16, 17].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY,
  title text NOT NULL DEFAULT 'Move a couch',
  customer_id uuid,
  helper_id uuid,
  status text NOT NULL,
  payment_status text,
  payout_scheduled_at timestamptz,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancellation_fee numeric,
  removal_reason text,
  removed_at timestamptz,
  removed_by uuid,
  is_group_job boolean DEFAULT false
);
CREATE TABLE public.group_job_helpers (id bigserial PRIMARY KEY, job_id uuid NOT NULL, helper_id uuid NOT NULL);
REVOKE ALL ON TABLE public.group_job_helpers FROM PUBLIC, anon, authenticated;
CREATE TABLE public.job_cancel_id_waivers (
  job_id uuid PRIMARY KEY REFERENCES public.jobs (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT 'id_check'
);
ALTER TABLE public.job_cancel_id_waivers ADD CONSTRAINT job_cancel_id_waivers_reason_check
  CHECK (reason IN ('id_check', 'payee_frozen'));
REVOKE ALL ON TABLE public.job_cancel_id_waivers FROM PUBLIC, anon, authenticated;
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb);
REVOKE ALL ON TABLE public.admin_audit_log FROM PUBLIC, anon, authenticated;
CREATE TABLE public.notifications (id bigserial PRIMARY KEY, user_id uuid, title text, message text, type text, link text, job_id uuid);
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
`;

const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(NOTIFY_FN);
await db.exec(`CREATE TRIGGER on_job_update AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_job_update();`);
await db.exec(readFileSync(DIR + PREV, "utf8"));
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };

if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(sql);
    if (i === 0) {
      // Supabase's default EXECUTE grant on new functions in public, then the file's own REVOKE.
      await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;`);
      await db.exec(sql);
    }
  }
}

await db.exec(`
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin');
INSERT INTO public.jobs (id, customer_id, helper_id, status, payment_status, is_group_job) VALUES
  ('${CREW_JOB}', '${POSTER}', NULL, 'accepted', 'escrow', true),
  ('${SOLO_JOB}', '${POSTER}', '${HELPR}', 'accepted', 'escrow', false),
  ('${DISP_ESC}', '${POSTER}', '${HELPR}', 'disputed', 'escrow', false),
  ('${DISP_PP}', '${POSTER}', '${HELPR}', 'disputed', 'payout_pending', false),
  ('${REOPEN}', '${POSTER}', NULL, 'open', 'unpaid', false),
  ('${POSTER_WAIVED}', '${POSTER}', NULL, 'cancelled', 'unpaid', false),
  ('${OWN_POST}', '${ADMIN2}', '${HELPR}', 'accepted', 'escrow', false);
INSERT INTO public.group_job_helpers (job_id, helper_id) VALUES ('${CREW_JOB}', '${CREW1}'), ('${CREW_JOB}', '${CREW2}');
INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES ('${POSTER_WAIVED}', 'id_check');
GRANT SELECT, UPDATE ON public.jobs TO authenticated;
`);

async function call(who, job, expected, removal = true, role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    await db.query(`SELECT public.admin_cancel_job($1, $2, 'Spam listing', $3)`, [job, expected, removal]);
    await db.exec("COMMIT;");
    return "";
  } catch (e) {
    await db.exec("ROLLBACK;");
    return String(e.message ?? e);
  }
}
/** An admin's own client write (Manual Override > Re-open), as the admin screen sends it. */
async function reopen(who, job) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
  await db.query(`UPDATE public.jobs SET status = 'open', cancellation_reason = NULL, cancelled_at = NULL, cancelled_by = NULL WHERE id = $1 AND status = 'cancelled'`, [job]);
  await db.exec("COMMIT;");
}
const job = async (j) => (await db.query(`SELECT * FROM public.jobs WHERE id = $1`, [j])).rows[0];
const waiver = async (j) => (await db.query(`SELECT reason FROM public.job_cancel_id_waivers WHERE job_id = $1`, [j])).rows[0]?.reason ?? null;
const notices = async (j, u) => (await db.query(`SELECT title, message FROM public.notifications WHERE link = '/jobs?job=' || $1::text AND user_id = $2`, [j, u])).rows;

// 1. A crew job an admin removes: every member is told, in the trigger's words.
const e1 = await call(ADMIN, CREW_JOB, "accepted", true);
check(e1 === "", `admin removes a crew job (${e1 || "ok"})`);
for (const m of [CREW1, CREW2]) {
  const n = await notices(CREW_JOB, m);
  check(n.length === 1 && n[0].title === "Job cancelled" && /was cancelled by our team\.$/.test(n[0].message),
    `crew member ${m.slice(-2)} gets one 'Job cancelled ... by our team.' notice (${JSON.stringify(n)})`);
}
check((await waiver(CREW_JOB)) === "admin_removed", "the crew job still gets its admin_removed waiver");

// 2. A single Helpr's job cancelled by override: the hired Helpr is told once.
const e2 = await call(ADMIN, SOLO_JOB, "accepted", false);
check(e2 === "", `admin cancels a single Helpr's job (${e2 || "ok"})`);
const n2 = await notices(SOLO_JOB, HELPR);
check(n2.length === 1 && /by our team\.$/.test(n2[0].message), `the hired Helpr gets one 'by our team.' notice (${JSON.stringify(n2)})`);
check((await notices(SOLO_JOB, POSTER)).length === 0, "the trigger sends the poster nothing (the admin screen tells the poster)");

// 3. A disputed job is refused, escrow or payout_pending, and nothing changes.
for (const [j, what] of [[DISP_ESC, "disputed escrow"], [DISP_PP, "disputed payout_pending"]]) {
  const e = await call(ADMIN, j, "disputed", true);
  check(/decide_in_disputes/.test(e), `${what} is refused with decide_in_disputes (${e || "no error"})`);
  check((await job(j))?.status === "disputed" && (await waiver(j)) === null, `${what} is left as it was, with no waiver`);
}

// 4. Re-open after an admin cancel drops the admin_removed waiver; the poster's own id_check waiver is left alone.
const e4 = await call(ADMIN, REOPEN, "open", false);
check(e4 === "" && (await waiver(REOPEN)) === "admin_removed", `admin cancels an open job: waiver written (${e4 || "ok"})`);
await reopen(ADMIN, REOPEN);
check((await job(REOPEN))?.status === "open", "the admin re-opens it");
check((await waiver(REOPEN)) === null, "re-opening drops its admin_removed waiver (a later late cancel prices a fee again)");
await reopen(ADMIN, POSTER_WAIVED);
check((await waiver(POSTER_WAIVED)) === "id_check", "re-opening a job the poster cancelled leaves their id_check waiver");

// 5. Still refused: an admin on the job, and a member.
const e5 = await call(ADMIN2, OWN_POST, "accepted", true);
check(/admin_is_party/.test(e5) && (await job(OWN_POST))?.status === "accepted", `a party admin is still refused (${e5 || "no error"})`);
const e6 = await call(POSTER, OWN_POST, "accepted", true);
check(/admin only/.test(e6), `a member is still refused (${e6 || "no error"})`);
const e7 = await call(POSTER, OWN_POST, "accepted", true, "anon");
check(/permission denied/.test(e7), `anon still cannot execute it (${e7 || "no error"})`);

console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);
