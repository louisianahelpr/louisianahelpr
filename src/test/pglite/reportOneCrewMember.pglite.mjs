#!/usr/bin/env node
/**
 * PGlite proof (JWO-23, 20261228095932): the poster of a crew job reports ONE member's finished part, and that report
 * really holds the pay. Every migration is replayed in order, so the approval, the payout list, the dispute triggers
 * and the member's own Done are the real ones.
 *
 *   node src/test/pglite/reportOneCrewMember.pglite.mjs                  # GREEN
 *   NO_REPORT=1 node src/test/pglite/reportOneCrewMember.pglite.mjs      # RED: no report, the part approves and is due
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const db = await allMigrationsDb();
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 400)}`}`); };
const one = async (sql, params) => Object.values((await db.query(sql, params)).rows[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { err: e.message }; } };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, DONE_ONE, STILL_ON, OUTSIDER, NOT_YET] = [1, 2, 3, 4, 5].map(uid);
const [CREW, SOLO] = [uid(6), uid(7)];
const WORDS = "Poor quality work: The gutters are still full of leaves.";

const seed = async () => {
  await db.exec("SET session_replication_role = replica; DELETE FROM public.disputes; DELETE FROM public.group_job_helpers; DELETE FROM public.jobs; DELETE FROM public.notifications");
  for (const [id, group] of [[CREW, true], [SOLO, false]]) {
    await db.query(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, is_group_job, helpers_needed, status, payment_status, date_needed, start_time, created_at)
      VALUES ($1, 'Clean gutters', 'x', 'assembly', 150, '1 Oak St', $2, $3, $4, 3, 'in_progress', 'escrow', current_date - 2, '09:00',now() + interval '1 minute')`, [id, POSTER, group ? null : DONE_ONE, group]);
  }
  for (const [i, [m, done, yes]] of [[DONE_ONE, true, true], [STILL_ON, false, true], [NOT_YET, false, false]].entries()) {
    await db.query(`INSERT INTO public.group_job_helpers(job_id, helper_id, slot_no, share_cents, helper_confirmed_at, helper_on_the_way_at, helper_arrived_at, poster_confirmed_arrival_at, helper_completed_at)
      VALUES ($1, $2, $3, 5000, CASE WHEN $4 THEN now() - interval '40 hours' END, now() - interval '32 hours', now() - interval '31 hours', now() - interval '31 hours', CASE WHEN $5 THEN now() - interval '25 hours' END)`, [CREW, m, i + 1, yes, done]);
  }
  await db.exec("SET session_replication_role = origin");
};
for (const id of [POSTER, DONE_ONE, STILL_ON, OUTSIDER, NOT_YET]) {
  await db.exec("SET session_replication_role = replica");
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'Casey Tester', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await db.exec("SET session_replication_role = origin");
}
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id ?? ""}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''"); }
};
const report = (who, member, words = WORDS, job = CREW) => as(who, "SELECT public.rpc_report_crew_member_problem($1, $2, $3) AS id", [job, member, words]);
const confirmed = () => one("SELECT count(*)::int FROM public.group_job_helpers WHERE poster_confirmed_completion_at IS NOT NULL");
const due = () => one("SELECT count(*)::int FROM public.crew_members_due_early_payout()");
const sweep = () => one("SELECT public.approve_early_crew_members()");
const status = () => one("SELECT status::text FROM public.jobs WHERE id = $1", [CREW]);

const sql = readFileSync(`${MIGRATIONS_DIR}20261228154153_crew_reports_are_fair.sql`, "utf8");
for (let i = 0; i < 2; i++) await db.exec(sql);
check("applying the migration three times in all changes nothing", (await one("SELECT count(*)::int FROM pg_proc WHERE proname = 'rpc_report_crew_member_problem'")) === 1);

// Who may call it.
await seed();
for (const [name, r, want] of [
  ["someone else", await report(OUTSIDER, DONE_ONE), /not_authorized/],
  ["a crew member", await report(STILL_ON, DONE_ONE), /not_authorized/],
  ["a visitor who is not signed in", await as(null, "SELECT public.rpc_report_crew_member_problem($1, $2, $3)", [CREW, DONE_ONE, WORDS], "anon"), /permission denied/],
  ["the poster, about someone not on the crew", await report(POSTER, OUTSIDER), /not_on_this_crew/],
  ["the poster, about a Helpr who never said yes", await report(POSTER, NOT_YET), /not_on_this_crew/],
  ["the poster of a one-Helpr job", await report(POSTER, DONE_ONE, WORDS, SOLO), /not_a_crew_job/],
  ["a report with no words of its own", await report(POSTER, DONE_ONE, "Other:"), /dispute_needs_description/],
]) check(`refused: ${name}`, want.test(r.err ?? ""), r);
check("none of those moved the job", (await status()) === "in_progress" && (await one("SELECT count(*)::int FROM public.disputes")) === 0);

// The report holds the pay: 25 hours after their Done the part would be approved on the next sweep.
if (process.env.NO_REPORT !== "1") {
  const r = await report(POSTER, DONE_ONE);
  check("the poster's report is filed", typeof r.rows?.[0]?.id === "string", r);
}
// Who it is about and the words are kept apart from what the whole crew reads (20261228154153, crewReportsAreFair.pglite.mjs).
check("it is kept against that Helpr, in the poster's words", (await one("SELECT report_words FROM public.crew_dispute_sides WHERE helper_id = $1", [DONE_ONE])) === WORDS, await one("SELECT reason FROM public.disputes"));
check("the job is on hold", (await status()) === "disputed", await status());
check("their part is not approved on its own", (await sweep()) === 0 && (await confirmed()) === 0, await confirmed());
const tap = await as(POSTER, "SELECT public.rpc_poster_approve_member($1, $2)", [CREW, DONE_ONE]);
check("nobody can approve it by hand meanwhile", !!tap.err, tap);
await db.exec("SET session_replication_role = replica; UPDATE public.group_job_helpers SET poster_confirmed_completion_at = now() - interval '4 days' WHERE helper_completed_at IS NOT NULL; SET session_replication_role = origin");
check("nothing on this crew is due for payment while it is open, even a part confirmed earlier", (await due()) === 0, await due());
check("both Helprs who are on the crew are told", (await one("SELECT count(DISTINCT user_id)::int FROM public.notifications WHERE title = 'A dispute was opened' AND user_id IN ($1, $2)", [DONE_ONE, STILL_ON])) === 2);
const again = await report(POSTER, STILL_ON);
check("a second report says one is open, and its words are not lost quietly", /dispute_already_open/.test(again.err ?? ""), again);

// A part already confirmed is past the point where a report could hold it.
await seed();
await db.exec("SET session_replication_role = replica; UPDATE public.group_job_helpers SET poster_confirmed_completion_at = now() WHERE helper_completed_at IS NOT NULL; SET session_replication_role = origin");
const late = await report(POSTER, DONE_ONE);
check("a confirmed part is refused in words", /already_approved/.test(late.err ?? ""), late);

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
