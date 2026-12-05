#!/usr/bin/env node
/**
 * PGlite proof for 20261205172905_admin_party_cannot_force_own_job_status (JOB-564, fix queue 12-03 Q1-14 review): an
 * admin who is a job's poster, its Helpr or on its crew can no longer force that job's status with the admin bypass
 * (Manual Override's plain UPDATE). Her member moves still work, the dispute opener's own withdraw
 * (rpc_withdraw_dispute's app.dispute_withdraw_rpc flag) still works, and an admin who is not on the job, a member and
 * a service call are unchanged.
 *
 *   node src/test/pglite/adminPartyCannotForceOwnJobStatus.pglite.mjs                  # base, then the migration 3x
 *   NEW_MIGRATION=skip node src/test/pglite/adminPartyCannotForceOwnJobStatus.pglite.mjs # RED: the old bypass lets her
 *   MUTANT=<name> node src/test/pglite/adminPartyCannotForceOwnJobStatus.pglite.mjs    # a planted defect: must FAIL
 *
 * Base: the old enforce_job_status_transition body cut from 20260828020000_cancellation_requires_rpc (its newest
 * CREATE) and run verbatim, on the trigger from 20260504152414. auth.uid/has_role/jobs/group_job_helpers are stubs.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const baseFile = readFileSync(MIG_DIR + "20260828020000_cancellation_requires_rpc.sql", "utf8");
const start = baseFile.indexOf("CREATE OR REPLACE FUNCTION public.enforce_job_status_transition()");
const BASE = baseFile.slice(start, baseFile.indexOf("$function$;", start) + "$function$;".length);
if (start < 0 || !BASE.includes("Admins bypass this check")) throw new Error("base body not found");
let mig = readFileSync(MIG_DIR + "20261205172905_admin_party_cannot_force_own_job_status.sql", "utf8");
const MUTANTS = {
  // The crew forgotten: an admin on a group job's crew can still force it.
  nocrew: ["        OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = OLD.id AND g.helper_id = auth.uid()))", "        OR false)"],
  // The Helpr side forgotten.
  posteronly: ["        OR auth.uid() = OLD.helper_id OR auth.uid() = NEW.helper_id\n", "\n"],
  // A dispute decision left on her member list.
  disputedok: ["         ('completed', 'disputed')\n", "         ('completed', 'disputed'), ('disputed', 'in_progress'), ('disputed', 'completed')\n"],
  // The withdraw flag ignored: the opener can't drop her own dispute.
  nowithdraw: ["COALESCE(current_setting('app.dispute_withdraw_rpc', true), '') = '1')", "false)"],
  // The party branch blocks every move, member ones too.
  blockall: ["       AND (OLD.status::text, NEW.status::text) NOT IN (", "       AND true OR (OLD.status::text, NEW.status::text) NOT IN ("],
  // The grant not restated.
  nogrants: ["REVOKE ALL ON FUNCTION public.enforce_job_status_transition() FROM PUBLIC, anon, authenticated;", ""],
};
const MUTANT = process.env.MUTANT ?? "";
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, MEMBER, OTHER, ADMIN2] = [U(1), U(2), U(3), U(4)];

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $f$;
  CREATE TABLE public.jobs (id uuid PRIMARY KEY, status text, customer_id uuid, helper_id uuid);
  CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, status text DEFAULT 'accepted');
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin');
  INSERT INTO public.jobs VALUES
    ('${U(10)}', 'disputed', '${OTHER}', '${ADMIN}'),
    ('${U(11)}', 'disputed', '${ADMIN}', '${MEMBER}'),
    ('${U(12)}', 'disputed', '${OTHER}', NULL),
    ('${U(13)}', 'completed', '${ADMIN}', '${MEMBER}'),
    ('${U(14)}', 'open', '${ADMIN}', NULL),
    ('${U(15)}', 'accepted', '${OTHER}', '${ADMIN}'),
    ('${U(16)}', 'disputed', '${OTHER}', '${MEMBER}'),
    ('${U(17)}', 'disputed', '${ADMIN}', '${MEMBER}'),
    ('${U(18)}', 'open', '${MEMBER}', NULL),
    ('${U(19)}', 'completed', '${OTHER}', '${MEMBER}');
  INSERT INTO public.group_job_helpers (job_id, helper_id) VALUES ('${U(12)}', '${ADMIN}');
`);
await db.exec(BASE);
await db.exec(`CREATE TRIGGER trg_enforce_job_status_transition BEFORE UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_job_status_transition();`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(mig);
const as = (u) => db.exec(`SELECT set_config('request.jwt.claim.sub', '${u ?? ""}', false)`);
const PARTY = "You're part of this job, so another admin has to do this. Nothing was changed.";
const move = async (job, to, pre = "") => {
  try {
    await db.exec(`BEGIN; ${pre} UPDATE public.jobs SET status = '${to}' WHERE id = '${job}'; COMMIT;`);
    return "ok";
  } catch (e) {
    await db.exec("ROLLBACK");
    return String(e.message);
  }
};
const status = async (job) => (await db.query(`SELECT status FROM public.jobs WHERE id = '${job}'`)).rows[0].status;

await as(ADMIN);
let r = await move(U(10), "in_progress");
check(r === PARTY && (await status(U(10))) === "disputed", `the admin who is the Helpr can't force her disputed job to in_progress (${r})`);
r = await move(U(10), "completed");
check(r === PARTY && (await status(U(10))) === "disputed", `... nor to completed (${r})`);
r = await move(U(11), "cancelled");
check(r === PARTY && (await status(U(11))) === "disputed", `the admin who posted it can't settle her own dispute by override (${r})`);
r = await move(U(12), "completed");
check(r === PARTY, `an admin on the crew can't force the group job (${r})`);
r = await move(U(13), "open");
check(r === PARTY, `a move no member can make on her own job (completed -> open) is refused (${r})`);
r = await move(U(14), "cancelled");
check(r === "ok" && (await status(U(14))) === "cancelled", `her member move on her own post (open -> cancelled) still works (${r})`);
r = await move(U(15), "in_progress");
check(r === "ok", `her member move as the Helpr (accepted -> in_progress) still works (${r})`);
r = await move(U(17), "in_progress", "SELECT set_config('app.dispute_withdraw_rpc', '1', true);");
check(r === "ok" && (await status(U(17))) === "in_progress", `the opener's own withdraw (rpc_withdraw_dispute flag) still works (${r})`);
r = await move(U(16), "completed");
check(r === "ok" && (await status(U(16))) === "completed", `an admin NOT on the job still decides the dispute (${r})`);
r = await move(U(19), "open");
check(r === "ok", `an admin NOT on the job still forces any move (completed -> open) (${r})`);
await as(ADMIN2);
r = await move(U(10), "completed");
check(r === "ok", `another admin decides the job the first admin is on (${r})`);
await as(MEMBER);
r = await move(U(18), "cancelled");
check(r === "ok", `a member's matrix move is unchanged (${r})`);
r = await move(U(18), "completed");
check(/Invalid job status transition/.test(r), `a member's off-matrix move is still refused by the matrix (${r})`);
await as(null);
r = await move(U(11), "in_progress");
check(r === "ok", `a service call (no uid) follows the matrix, unchanged (${r})`);
const acl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'enforce_job_status_transition'`)).rows[0]?.a ?? "";
check(!!acl && !/(^|[{,])=/.test(acl) && !/anon=/.test(acl) && !/authenticated=/.test(acl), `not callable by PUBLIC/anon/authenticated (${acl})`);

console.log(failures ? `FAILED ${failures}` : "ALL PASS");
process.exit(failures ? 1 : 0);
