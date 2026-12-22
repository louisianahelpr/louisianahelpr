#!/usr/bin/env node
/**
 * PGlite proof for 20261221202011_withdrawn_dispute_returns_to_its_fix (JOB-487).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/withdrawnDisputeReturnsToItsFix.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/withdrawnDisputeReturnsToItsFix.pglite.mjs   # RED: comes back in_progress
 *
 * Fixture = the LIVE dispute table door (jobs trigger chain, grants, the dispute RPCs), then the newest
 * open_dispute_as, then the migration 3x. The two fix triggers are attached as on prod.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const at = (rel) => new URL(rel, import.meta.url).pathname;
const MIG = "../../../supabase/migrations/";
const read = (rel) => readFileSync(at(rel), "utf8");
const NAME = "20261221202011_withdrawn_dispute_returns_to_its_fix.sql";
const skip = process.env.NEW_MIGRATION === "skip";

/** The newest definition of `fn` in a migration sorted before `before`. */
function newest(fn, before) {
  const needle = `CREATE OR REPLACE FUNCTION public.${fn}(`;
  const file = readdirSync(at(MIG)).filter((f) => f.endsWith(".sql") && f < before).sort().reverse()
    .find((f) => read(MIG + f).includes(needle));
  const src = read(MIG + file);
  const s = src.lastIndexOf(needle);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(src.slice(s));
  const from = s + tag.index + tag[0].length;
  return `${src.slice(s, src.indexOf(tag[1], from) + tag[1].length)};`;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (${detail})`}`);
  if (!ok) failures++;
};

const POSTER = "71c56dfb-b326-4010-b960-b18dd3966e7f";
const HELPER = "437de07d-1bd7-46c8-a451-6b46aa3bcad5";
const db = new PGlite();
await db.exec(read("../../../scripts/probes/fixtures/dispute-table-door.live.sql"));
await db.exec(read(`${MIG}20260915033734_dispute_markers_server_owned.sql`));
await db.exec(`
  CREATE TABLE IF NOT EXISTS public.group_job_helpers (job_id uuid, helper_id uuid, status text);
  CREATE OR REPLACE FUNCTION public.dispute_evidence_url_ok(u text, uid uuid, job uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE OR REPLACE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  ALTER TABLE public.disputes ADD COLUMN IF NOT EXISTS helper_response text;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS revision_count int DEFAULT 0;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS revision_requested_at timestamptz;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS revision_deadline timestamptz;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS revision_completed_at timestamptz;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS revision_acceptance_deadline timestamptz;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS dispute_helper_response text;
  ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS helper_confirmed_at timestamptz;
  CREATE TABLE IF NOT EXISTS public.dispute_settlement_claims (job_id uuid, claimed_at timestamptz, action text, money_step_at timestamptz);
  CREATE OR REPLACE FUNCTION public.dispute_settlement_claim_ttl() RETURNS interval LANGUAGE sql AS $$ SELECT interval '10 minutes' $$;
`);
for (const fn of ["open_dispute_as", "rpc_withdraw_dispute", "enforce_job_status_transition", "set_revision_deadline", "track_revision_scope_creep"]) {
  await db.exec(newest(fn, NAME));
}
if (!skip) for (let i = 0; i < 3; i++) await db.exec(read(MIG + NAME));
await db.exec(`
  DROP TRIGGER IF EXISTS set_revision_deadline_trigger ON public.jobs;
  CREATE TRIGGER set_revision_deadline_trigger BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.set_revision_deadline();
  DROP TRIGGER IF EXISTS jobs_track_revision_scope_creep ON public.jobs;
  CREATE TRIGGER jobs_track_revision_scope_creep BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.track_revision_scope_creep();
  INSERT INTO public.profiles (user_id, idv_status, is_seed) VALUES ('${POSTER}', 'verified', true);
`);
if ((await db.query(`SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.jobs'::regclass AND tgfoid = 'public.enforce_job_status_transition'::regproc`)).rows.length === 0) {
  await db.exec(`CREATE TRIGGER enforce_job_status_transition_t BEFORE UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.enforce_job_status_transition();`);
}

async function as(who, sql) {
  await db.exec(`RESET ROLE; SELECT set_config('request.uid', '${who}', false); SET ROLE authenticated;`);
  try { return { ok: true, rows: (await db.query(sql)).rows }; }
  catch (e) { return { ok: false, err: e.message }; }
  finally { await db.exec("RESET ROLE"); }
}
let n = 0;
/** A job, booked and started, put in the state `set` describes with its triggers off. */
async function job(set) {
  const id = `10000000-0000-4000-8000-0000000001${String(++n).padStart(2, "0")}`;
  await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, title, status, payment_status, stripe_session_id, budget, dispute_evidence_urls)
    VALUES ('${id}', '${POSTER}', '${HELPER}', 'live', 'in_progress', 'escrow', 'cs_${n}', 100, '{}');
    ALTER TABLE public.jobs DISABLE TRIGGER USER; UPDATE public.jobs SET helper_id = '${HELPER}', helper_confirmed_at = now(), ${set} WHERE id = '${id}'; ALTER TABLE public.jobs ENABLE TRIGGER USER;`);
  return id;
}
const row = async (id) => (await db.query(`SELECT status::text AS status, revision_count AS count, revision_deadline AS due,
  revision_completed_at AS sent, revision_acceptance_deadline AS check_by FROM public.jobs WHERE id = '${id}'`)).rows[0];
/** The poster files, then takes it back; the job before and after. */
async function walk(id, filer = POSTER) {
  const before = await row(id);
  const f = await as(filer, `SELECT public.rpc_open_dispute('${id}', 'The fence is still unpainted on one side.', '{}'::text[])`);
  const mid = await row(id);
  const w = await as(filer, `SELECT public.rpc_withdraw_dispute('${id}')`);
  if (!f.ok || !w.ok || mid.status !== "disputed") check("the walk ran", false, f.err ?? w.err ?? mid.status);
  return { before, after: await row(id) };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const FIX = "status = 'revision_requested', revision_count = 1, revision_requested_at = now() - interval '1 day'";
let r = await walk(await job(`${FIX}, revision_deadline = now() + interval '2 days'`));
check("filed during a fix, withdrawn: the job is back in that fix", r.after.status === "revision_requested", r.after.status);
check("with its own deadline and count, not a new round", same(r.before, r.after), JSON.stringify(r.after));

r = await walk(await job(`${FIX}, revision_deadline = now() + interval '2 days'`), HELPER);
check("the Helpr's own withdrawal goes back to the fix too", same(r.before, r.after), JSON.stringify(r.after));

r = await walk(await job(`${FIX}, revision_deadline = now() - interval '1 hour', revision_completed_at = now() - interval '3 hours', revision_acceptance_deadline = now() + interval '1 day'`));
check("the fix was sent and still being checked: back to it, sent", same(r.before, r.after), JSON.stringify(r.after));

r = await walk(await job(`${FIX}, revision_deadline = now() - interval '1 hour'`));
check("the fix ran out of time: in progress, as before", r.after.status === "in_progress", r.after.status);

r = await walk(await job("status = 'in_progress'"));
check("filed on a job in progress: in progress", r.after.status === "in_progress", r.after.status);

r = await walk(await job(`${FIX}, revision_deadline = now() + interval '2 days', poster_completed_at = now()`));
check("already approved: completed, never back to a fix", r.after.status === "completed", r.after.status);

if (!skip) {
  const id = await job("status = 'in_progress'");
  await as(POSTER, `SELECT public.rpc_open_dispute('${id}', 'The fence is still unpainted on one side.', '{}'::text[])`);
  await db.exec(`UPDATE public.disputes SET prior_status = 'revision_requested' WHERE job_id = '${id}'`);
  const p = (await db.query(`SELECT prior_status AS p FROM public.disputes WHERE job_id = '${id}'`)).rows[0].p;
  check("prior_status is the stamp's alone: a later write does not change it", p === "in_progress", p);
}
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
