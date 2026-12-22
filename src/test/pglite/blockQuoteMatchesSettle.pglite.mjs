#!/usr/bin/env node
/**
 * PGlite proof for 20261221203030_block_quote_and_unaccepted_offer_reopens.sql (JOB-414, Jobs deep audit 12-03, money).
 *
 *   npx tsx src/test/pglite/blockQuoteMatchesSettle.pglite.mjs            # GREEN: applied 3x
 *   npx tsx src/test/pglite/blockQuoteMatchesSettle.pglite.mjs --before   # RED: no quote; an unaccepted offer cancels
 *
 * For every kind of shared job, block_quote answers exactly what block_user_and_settle then returns, and leaves no
 * block, notice, strike, waiver, fee row or job change behind. An offer nobody accepted closes and reopens the job.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261221203030_block_quote_and_unaccepted_offer_reopens.sql";
const BEFORE = process.argv.includes("--before");
const MIGRATION = readFileSync(DIR + THIS, "utf8");
const DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}
// The schema of the JOB-415 proof, read from it, so the two proofs cannot drift.
const base = readFileSync(new URL("./job415HelprBlockReopens.pglite.mjs", import.meta.url), "utf8");
const ddl = base.slice(base.indexOf("await db.exec(`") + 15, base.indexOf("${FNS.map(fnStmt)"));
const crew = readFileSync(DIR + "20261007073145_crew_block_fee_ledger.sql", "utf8");
const ci = crew.indexOf("CREATE TABLE IF NOT EXISTS public.crew_block_fees");
// 20261221203010's four-argument backout_notice_text (a visit's date) calls this three-argument one.
const WORDS_3ARG = (() => {
  const t = readFileSync(DIR + "20261203192005_confirm_reminders_say_the_deadline.sql", "utf8");
  const i = t.indexOf("CREATE OR REPLACE FUNCTION public.backout_notice_text(");
  const tag = /AS\s+(\$\w*\$)/.exec(t.slice(i))[1];
  return `${t.slice(i, t.indexOf(tag, t.indexOf(tag, i) + tag.length) + tag.length)};\n`;
})();
const FNS = ["job_hours_until_start", "cancellation_fee_percent", "is_late_cancellation", "crew_fee_pays_unconfirmed",
  "crew_slot_share_cents", "job_work_started", "backout_notice_text", "record_backout_notice", "block_user_and_settle"];

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail && !ok ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(2), HELPR = U(3), MEMBER = U(4), ADMIN = U(9), JOB = U(101), CREW = U(102);
const db = new PGlite();
await db.exec(ddl.replace("${CREW_DDL}", crew.slice(ci, crew.indexOf("\n);", ci) + 3)) + WORDS_3ARG + FNS.map(fnStmt).join("\n\n") +
  "\nCREATE TRIGGER t_backout AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.record_backout_notice();");
if (!BEFORE) for (let i = 1; i <= 3; i++) await db.exec(MIGRATION);

const one = async (sql) => (await db.query(sql)).rows[0];
const at = (iv) => `(now() AT TIME ZONE 'America/Chicago' + interval '${iv}')`;
async function seed({ start = "90 minutes", status = "accepted", confirmed = true, arrived = false, unverified = false, frozen = false, crewJob = false } = {}) {
  await db.exec(`RESET ROLE;
    DELETE FROM public.notifications; DELETE FROM public.user_violations; DELETE FROM public.user_blocks; DELETE FROM public.user_roles;
    DELETE FROM public.job_cancel_id_waivers; DELETE FROM public.applications; DELETE FROM public.crew_block_fees;
    DELETE FROM public.group_job_helpers; DELETE FROM public.jobs; DELETE FROM public.stub_unverified; DELETE FROM public.stub_frozen;
    INSERT INTO auth.users VALUES ('${POSTER}'), ('${HELPR}'), ('${MEMBER}'), ('${ADMIN}') ON CONFLICT DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${ADMIN}', 'admin');
    ${unverified ? `INSERT INTO public.stub_unverified VALUES ('${HELPR}');` : ""}
    ${frozen ? `INSERT INTO public.stub_frozen VALUES ('${HELPR}');` : ""}`);
  const conf = confirmed ? "now() - interval '2 days'" : "NULL";
  if (crewJob) {
    await db.exec(`INSERT INTO public.jobs (id, customer_id, title, budget, status, is_group_job, helpers_needed, date_needed, start_time)
        VALUES ('${CREW}', '${POSTER}', 'Clear a yard', 200, '${status}', true, 2, ${at(start)}::date, ${at(start)}::time);
      INSERT INTO public.group_job_helpers (job_id, helper_id, slot_no, share_cents, helper_confirmed_at)
        VALUES ('${CREW}', '${HELPR}', 1, 10000, ${conf}), ('${CREW}', '${MEMBER}', 2, 10000, ${conf});`);
    return;
  }
  await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, title, budget, status, date_needed, start_time, helper_confirmed_at, helper_arrived_at, helper_arrival_verified_at, response_deadline)
      VALUES ('${JOB}', '${POSTER}', '${HELPR}', 'Move a couch', 100, '${status}', ${at(start)}::date, ${at(start)}::time, ${conf},
              ${arrived ? "now(), now()" : "NULL, NULL"}, ${confirmed ? "NULL" : "now() + interval '5 hours'"});
    INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${JOB}', '${HELPR}', 'accepted');`);
}
async function call(fn, who, whom) {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${who}', false); SET ROLE authenticated;`);
  try { return (await one(`SELECT public.${fn} AS r`.replace("$1", `'${whom}'`))).r; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec("RESET ROLE"); }
}
const world = async () => JSON.stringify((await one(`SELECT
  (SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.jobs j) AS jobs, (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.id) FROM public.group_job_helpers g) AS crew,
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM public.applications a) AS apps, (SELECT count(*) FROM public.notifications) AS n,
  (SELECT count(*) FROM public.user_violations) AS v, (SELECT count(*) FROM public.user_blocks) AS b,
  (SELECT count(*) FROM public.job_cancel_id_waivers) AS w, (SELECT count(*) FROM public.crew_block_fees) AS f`)));
const strikes = async (u) => (await one(`SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = '${u}'`)).n;

const CASES = [
  ["poster, committed, 90 min out", {}, POSTER, { action: "cancelled", poster: true, strike: true, cancellation_fee: 50 }],
  ["poster, committed, a week out", { start: "7 days" }, POSTER, { action: "cancelled", strike: false, cancellation_fee: 0 }],
  ["poster, ID outstanding", { unverified: true }, POSTER, { action: "cancelled", strike: false, cancellation_fee: 0 }],
  ["poster, frozen Helpr", { frozen: true }, POSTER, { action: "cancelled", strike: false, cancellation_fee: 0 }],
  ["Helpr, committed, 90 min out", {}, HELPR, { action: "reopened", poster: false, strike: true, cancellation_fee: 0 }],
  ["Helpr, committed, a week out", { start: "7 days" }, HELPR, { action: "reopened", poster: false, strike: false }],
  ["poster, work started", { status: "in_progress", arrived: true }, POSTER, { action: "admin_review", poster: true, strike: false }],
  ["poster, offer not accepted", { confirmed: false }, POSTER, { action: "offer_closed", poster: true, strike: false }],
  ["Helpr, offer not accepted", { confirmed: false }, HELPR, { action: "offer_closed", poster: false, strike: false }],
  ["poster, crew, 90 min out", { crewJob: true }, POSTER, { action: "member_left", poster: true, strike: true, block_fee: 50 }],
  ["Helpr, crew, 90 min out", { crewJob: true }, HELPR, { action: "member_left", poster: false, strike: true }],
  ["Helpr, crew, a week out", { crewJob: true, start: "7 days" }, HELPR, { action: "member_left", poster: false, strike: false }],
  ["poster, crew started", { crewJob: true, status: "in_progress" }, POSTER, { action: "admin_review", crew: true }],
];
for (const [name, opts, who, want] of CASES) {
  await seed(opts);
  const other = who === POSTER ? HELPR : POSTER;
  const before = await world();
  const quote = await call("block_quote($1)", who, other);
  check(`${name}: the quote leaves nothing behind`, !quote?.error && (await world()) === before, quote?.error);
  const settle = await call("block_user_and_settle($1, NULL)", who, other);
  check(`${name}: the quote is what the block does`, JSON.stringify(quote) === JSON.stringify(settle), JSON.stringify({ quote, settle }));
  const e = settle?.settled?.[0] ?? {};
  check(`${name}: ${JSON.stringify(want)}`, settle?.settled?.length === 1 && Object.entries(want).every(([k, v]) => e[k] === v), JSON.stringify(settle));
  check(`${name}: a strike is filed exactly when the entry says so`, (await strikes(who)) === (e.strike ? 1 : 0));
}

for (const [who, other] of [[POSTER, HELPR], [HELPR, POSTER]]) {
  await seed({ confirmed: false });
  await call("block_user_and_settle($1, NULL)", who, other);
  const j = await one(`SELECT status::text, helper_id, response_deadline, cancellation_fee FROM public.jobs WHERE id = '${JOB}'`);
  const a = await one(`SELECT status, closed_reason FROM public.applications WHERE job_id = '${JOB}'`);
  const n = await one(`SELECT user_id::text AS u, link FROM public.notifications WHERE job_id = '${JOB}'`);
  const seat = who === POSTER ? "poster" : "Helpr";
  check(`${seat} blocks before the accept: the job is open again with nobody on it`, j.status === "open" && j.helper_id === null && j.response_deadline === null && j.cancellation_fee === null, JSON.stringify(j));
  check(`${seat} blocks before the accept: the application closes as party_blocked`, a.status === "rejected" && a.closed_reason === "party_blocked", JSON.stringify(a));
  check(`${seat} blocks before the accept: the other side is told, on their own link`, n?.u === other && n.link === `${who === POSTER ? "/jobs" : "/posts"}?job=${JOB}`, JSON.stringify(n));
}
if (!BEFORE) {
  await db.exec("SET ROLE anon;");
  const anon = await db.query(`SELECT public.block_quote('${HELPR}')`).then(() => "ran", (e) => e.message);
  await db.exec("RESET ROLE;");
  check("anon cannot call block_quote", /permission denied/.test(anon), anon);
}
console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
