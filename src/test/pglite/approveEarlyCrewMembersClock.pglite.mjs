/**
 * JOB-508 PGlite proof (20261222200206): approve_early_crew_members approves a crew member who finished before the rest
 * of the crew at 24 hours after their own Done, and not 1 ms before, on a fixed clock (./lib/fixedClock.mjs).
 *
 *   node src/test/pglite/approveEarlyCrewMembersClock.pglite.mjs
 *   EARLY_CREW_WINDOW="23 hours" node src/test/pglite/approveEarlyCrewMembersClock.pglite.mjs   # RED
 *   EARLY_CREW_NO_START_DATE=1 node src/test/pglite/approveEarlyCrewMembersClock.pglite.mjs     # RED: 20261222200206 as first written
 *
 * Checks: the edge, the Helpr who finished the crew is left to the whole job's approval, a reported problem / refund /
 * revision / unfunded job / unfrozen share is left alone, one approval and one notice each per member, the money list
 * (crew_members_due_early_payout) picks them up 3 days later, and no signed-in member can call it.
 * The start date (20261223120000): a crew job posted before it is never approved here, by the list or by the read under
 * the lock; one posted at or after it is; and applying the migration again never moves it.
 * Registered in src/test/clockFunctionsProven.test.ts.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','disputed','revision_requested');
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status public.job_status DEFAULT 'in_progress', customer_id uuid,
  title text DEFAULT 'Yard cleanup', is_group_job boolean DEFAULT true, payment_status text DEFAULT 'escrow',
  helper_completed_at timestamptz, disputed_at timestamptz, payout_scheduled_at timestamptz, created_at timestamptz);
CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text DEFAULT 'accepted',
  helper_completed_at timestamptz, poster_confirmed_completion_at timestamptz, share_cents int DEFAULT 3000, slot_no int DEFAULT 1);
CREATE TABLE public.disputes (job_id uuid, status text, execution_status text);
CREATE TABLE public.payment_refunds (job_id uuid);
CREATE TABLE public.payout_transfers (job_id uuid, helper_id uuid, status text, stripe_transfer_id text, created_at timestamptz);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, title text, message text, type text, link text);
CREATE TABLE public.defects (msg text);
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.defects VALUES ($3) $f$;
CREATE FUNCTION public.member_display_name(text, text) RETURNS text LANGUAGE sql AS $f$ SELECT COALESCE($1, $2) $f$;
`);
for (const name of ["crew_member_payout_delay", "crew_member_approval_window"]) await db.exec(newestFunction(name).stmt);
if (process.env.EARLY_CREW_WINDOW) {
  await db.exec(`CREATE OR REPLACE FUNCTION public.crew_member_approval_window() RETURNS interval LANGUAGE sql IMMUTABLE AS $f$ SELECT interval '${process.env.EARLY_CREW_WINDOW}' $f$`);
}
await db.exec(onFixedClock(newestFunction("crew_members_due_early_payout").stmt));
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();
// The evening before the 2026 fall-back: 24 real hours later is an hour earlier on the wall.
const DONE = Date.UTC(2026, 9, 31, 20, 0, 0);

// The start date, from the migration's own DO block: written once, at the moment of the first apply.
const SINCE = DONE - 48 * HOUR;
const START_FILE = "20261223120000_crew_auto_approval_start_date.sql";
const startSql = readFileSync(new URL(`../../../supabase/migrations/${START_FILE}`, import.meta.url), "utf8");
const doBlock = /DO \$do\$[\s\S]*?\$do\$;/.exec(startSql)?.[0] ?? "";
const since = async () => (await q("SELECT public.crew_auto_approval_since() AS t"))[0].t.toISOString();
await setClock(db, iso(SINCE));
await db.exec(onFixedClock(doBlock));
check("the start date is the moment the migration was applied", (await since()) === iso(SINCE), await since());
for (const later of [1, 24, 240]) { await setClock(db, iso(SINCE + later * HOUR)); await db.exec(onFixedClock(doBlock)); }
check("applying the migration again never moves it", (await since()) === iso(SINCE), await since());

let { file, stmt } = newestFunction("approve_early_crew_members");
if (process.env.EARLY_CREW_NO_START_DATE) {
  file = "20261222200206_early_crew_member_approved_alone.sql";
  const first = readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url), "utf8");
  stmt = /CREATE OR REPLACE FUNCTION public\.approve_early_crew_members\(\)[\s\S]*?\$function\$[\s\S]*?\$function\$;/.exec(first)[0];
}
const fixed = onFixedClock(stmt);
check(`every clock read is on the fixed clock (${file})`, !/\bnow\s*\(\s*\)/i.test(fixed) && /_probe_now\(\)/.test(fixed));
for (let i = 0; i < 3; i++) await db.exec(fixed); // replay-safe
await db.exec(`REVOKE ALL ON FUNCTION public.approve_early_crew_members() FROM PUBLIC, anon, authenticated;`);

const POSTER = "00000000-0000-0000-0000-0000000000b2";
const EARLY = "00000000-0000-0000-0000-0000000000a1";
const LATE = "00000000-0000-0000-0000-0000000000a2";
await q(`INSERT INTO public.profiles VALUES ($1, 'Hallie H.')`, [EARLY]);

/** One crew: EARLY done at DONE, LATE done at `lateDone` (null = still working). */
async function crew({ job = {}, slot = {}, lateDone = null } = {}) {
  await db.exec("TRUNCATE public.jobs, public.group_job_helpers, public.notifications, public.disputes, public.payment_refunds, public.defects");
  const j = { status: "in_progress", payment_status: "escrow", helper_completed_at: lateDone, disputed_at: null, created_at: iso(SINCE + HOUR), ...job };
  const [{ id }] = await q(`INSERT INTO public.jobs (customer_id, status, payment_status, helper_completed_at, disputed_at, created_at)
    VALUES ($1, $2::public.job_status, $3, $4::timestamptz, $5::timestamptz, $6::timestamptz) RETURNING id`, [POSTER, j.status, j.payment_status, j.helper_completed_at, j.disputed_at, j.created_at]);
  const s = { share_cents: 3000, slot_no: 1, ...slot };
  await q(`INSERT INTO public.group_job_helpers (job_id, helper_id, helper_completed_at, share_cents, slot_no) VALUES ($1, $2, $3, $4, $5)`, [id, EARLY, iso(DONE), s.share_cents, s.slot_no]);
  await q(`INSERT INTO public.group_job_helpers (job_id, helper_id, helper_completed_at, slot_no) VALUES ($1, $2, $3, 2)`, [id, LATE, lateDone]);
  return id;
}
const run = async (ms) => { await setClock(db, iso(ms)); return (await q("SELECT public.approve_early_crew_members() AS n"))[0].n; };
const approved = async () => (await q("SELECT helper_id FROM public.group_job_helpers WHERE poster_confirmed_completion_at IS NOT NULL")).map((r) => r.helper_id);

const jobId = await crew();
check("24 h less 1 ms after their Done: not approved", (await run(DONE + 24 * HOUR - 1)) === 0 && (await approved()).length === 0);
check("exactly 24 h: approved, and only them", (await run(DONE + 24 * HOUR)) === 1 && (await approved()).join() === EARLY);
{
  const notes = await q("SELECT user_id, title, message, type, link FROM public.notifications ORDER BY type");
  const mine = notes.find((n) => n.user_id === EARLY);
  const posters = notes.find((n) => n.user_id === POSTER);
  check("the Helpr is told, with their pay day", notes.length === 2 && mine?.title === "Your work was approved" && mine.link === `/jobs?job=${jobId}`
    && mine.message === `Your part of "Yard cleanup" was approved on its own after 24 hours. You'll be paid on Wed, Nov 4.`, mine?.message);
  check("the poster is told", posters?.title === "Hallie H.'s part was approved" && posters.link === `/posts?job=${jobId}`
    && posters.message === `Hallie H.'s part of "Yard cleanup" was approved on its own after 24 hours. They're paid on Wed, Nov 4.`, posters?.message);
}
check("a second run approves nobody and tells nobody", (await run(DONE + 30 * HOUR)) === 0 && (await q("SELECT 1 FROM public.notifications")).length === 2);
const due = async (ms) => { await setClock(db, iso(ms)); return (await q("SELECT helper_id FROM public.crew_members_due_early_payout()")).map((r) => r.helper_id).join(); };
check("they are paid 3 days after the approval, not before", (await due(DONE + 96 * HOUR - 1)) === "" && (await due(DONE + 96 * HOUR)) === EARLY);

const later = DONE + 30 * HOUR;
await crew({ lateDone: iso(DONE + 2 * HOUR) });
check("the crew finished: the earlier member is approved, the last one waits for the whole job", (await run(later)) === 1 && (await approved()).join() === EARLY);
for (const [label, world] of [
  ["a revision request", { job: { status: "revision_requested" } }],
  ["a disputed job", { job: { disputed_at: iso(DONE) } }],
  ["a payment that is not held", { job: { payment_status: "pending" } }],
  ["a share never frozen", { slot: { share_cents: null } }],
]) {
  await crew(world);
  check(`left alone: ${label}`, (await run(later)) === 0 && (await approved()).length === 0);
}
{
  const id = await crew();
  await q("INSERT INTO public.disputes VALUES ($1, 'open', NULL)", [id]);
  check("left alone: an open problem report", (await run(later)) === 0);
  await q("UPDATE public.disputes SET status = 'decided', execution_status = 'pending'");
  check("left alone: a decision not carried out yet", (await run(later)) === 0);
  await q("UPDATE public.disputes SET execution_status = 'executed'");
  await q("INSERT INTO public.payment_refunds VALUES ($1)", [id]);
  check("left alone: a job with a refund on it", (await run(later)) === 0);
  await db.exec("DELETE FROM public.payment_refunds");
  check("...and approved once none of those stand", (await run(later)) === 1);
}
// The start date: a crew job posted before it keeps the poster's own tap, however long the part has waited.
const told = async () => (await q("SELECT 1 FROM public.notifications")).length;
await crew({ job: { created_at: iso(SINCE - 1) } });
check("posted 1 ms before the start date, 30 h and 30 days after their Done: not approved, nobody told",
  (await run(later)) === 0 && (await run(DONE + 720 * HOUR)) === 0 && (await approved()).length === 0 && (await told()) === 0);
await crew({ job: { created_at: null } });
check("a job with no posting date: not approved", (await run(later)) === 0 && (await approved()).length === 0);
await crew({ job: { created_at: iso(SINCE) } });
check("posted at the start date: approved", (await run(later)) === 1 && (await approved()).join() === EARLY);
check("...and a second run changes nothing", (await run(later + HOUR)) === 0 && (await told()) === 2);
{
  // The list and the read under the lock each hold the line on their own.
  const line = "       AND j.created_at >= public.crew_auto_approval_since()\n";
  const lockedLine = "  " + line;
  const inList = fixed.replace(line, (m, at) => (fixed.slice(at - 2, at) === "  " ? m : ""));
  const inLock = fixed.replace(lockedLine, "");
  check("the rule is read twice: in the list and under the lock", inList !== fixed && inLock !== fixed && inList !== inLock
    && fixed.split("public.crew_auto_approval_since()").length === 3);
  for (const [label, body] of [["under the lock alone", inList], ["in the list alone", inLock]]) {
    await db.exec(body);
    await crew({ job: { created_at: iso(SINCE - 1) } });
    check(`an older job is refused ${label}`, (await run(later)) === 0 && (await approved()).length === 0);
  }
  await db.exec(fixed);
}
await db.exec("SET ROLE authenticated");
check("a signed-in member cannot call it", await db.query("SELECT public.approve_early_crew_members()").then(() => false, (e) => /permission denied/.test(e.message)));
await db.exec("RESET ROLE");
check("no row errored", (await q("SELECT msg FROM public.defects")).length === 0);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exitCode = failures ? 1 : 0;
