#!/usr/bin/env node
/**
 * PGlite proof for 20261228154153 (JWO-23, review of 8858d68e05, F1, F3, F4): a report about one crew member is settled
 * member by member, the rest of the crew carries on meanwhile, a report taken back leaves nothing behind, and the words
 * about a member reach that member, the poster and an admin, nobody else. Every migration replayed.
 *
 *   node src/test/pglite/crewReportsAreFair.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/crewReportsAreFair.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261228154153";
const FILE = `${STAMP}_crew_reports_are_fair.sql`;
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 700)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message, hint: e.hint }; } };
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"sub":"${id}","role":"${role}","aal":"aal1"}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
if (!old) {
  const sql = readFileSync(MIGRATIONS_DIR + FILE, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql);
  check("the migration applies three times, and nothing in it was skipped", !db.skippedStatements.some((s) => s.startsWith(STAMP)), db.skippedStatements.filter((s) => s.startsWith(STAMP)));
}
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, ELI, SAM, MAYA, ADMIN, OUTSIDER] = [1, 2, 3, 4, 5, 8].map(uid);
const CREW = uid(6);
for (const [id, name] of [[POSTER, "Pat Poster"], [ELI, "Eli Rowe"], [SAM, "Sam Usher"], [MAYA, "Maya Tate"], [ADMIN, "Ada Min"], [OUTSIDER, "Ola Out"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await quiet("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADMIN]);
const ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const slot = (h, n, over = {}) => {
  const row = { job_id: CREW, helper_id: h, status: "accepted", slot_no: n, share_cents: 5000, helper_confirmed_at: ago(48), ...over };
  const c = Object.keys(row);
  return quiet(`INSERT INTO public.group_job_helpers(${c.join(",")}) VALUES (${c.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
const THERE = { helper_on_the_way_at: ago(30), helper_arrived_at: ago(29), helper_arrival_verified_at: ago(29), proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"] };
const DONE = { ...THERE, helper_completed_at: ago(25) };
const ON_WAY = { helper_on_the_way_at: ago(1) };
/** Eli finished 25 hours ago, Sam is working, Maya is on her way or never came. */
const crew = async (maya = {}, sam = THERE) => {
  await db.exec(`SET session_replication_role = replica; ${old ? "" : "DELETE FROM public.crew_dispute_sides;"} DELETE FROM public.crew_dispute_member_outcomes; DELETE FROM public.disputes; DELETE FROM public.group_job_helpers;
    DELETE FROM public.notifications; DELETE FROM public.job_tracking; DELETE FROM public.applications; DELETE FROM public.jobs; SET session_replication_role = origin`);
  await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, is_group_job, helpers_needed, status, payment_status, date_needed, start_time, created_at)
    VALUES ($1, 'Clean gutters', 'x', 'assembly', 150, '1 Oak St', $2, true, 3, 'in_progress', 'escrow', ((now() - interval '30 hours') AT TIME ZONE 'America/Chicago')::date, '09:00', now())`, [CREW, POSTER]);
  await slot(ELI, 1, DONE); await slot(SAM, 2, sam); await slot(MAYA, 3, maya);
};
const WORDS = "Poor quality work: The gutters are still full of leaves.";
const report = (who, member) => as(who, "SELECT public.rpc_report_crew_member_problem($1, $2, $3) AS id", [CREW, member, WORDS]);
const withdraw = () => as(POSTER, "SELECT public.rpc_withdraw_dispute($1)", [CREW]);
const answer = (who, text) => as(who, "SELECT public.rpc_answer_dispute($1, $2) AS said", [CREW, text]);
const done = (who) => as(who, "SELECT public.rpc_group_member_mark_done($1) AS r", [CREW]);
const job = async () => (await rows("SELECT status::text, payment_status, dispute_status, helper_completed_at IS NOT NULL AS crew_done FROM public.jobs WHERE id = $1", [CREW]))[0];
const dispute = () => one("SELECT id FROM public.disputes WHERE job_id = $1 ORDER BY created_at DESC LIMIT 1", [CREW]);
const noticeTo = (user, title) => rows("SELECT title, message FROM public.notifications WHERE user_id = $1 AND title LIKE $2 ORDER BY created_at DESC", [user, title]);
const all = (list) => JSON.stringify(list);

// ── F4: who can read it, and who can answer ──
await crew();
const filed = await report(POSTER, ELI);
const id = await dispute();
check("the report is filed and the job is on hold", !filed.err && (await job()).status === "disputed", filed);
const NAMED = /Eli|gutters are still full/;
for (const [name, who] of [["Sam", SAM], ["Maya", MAYA], ["Eli himself", ELI]]) {
  const read = [
    (await as(who, "SELECT reason FROM public.disputes WHERE job_id = $1", [CREW])).rows,
    (await as(who, "SELECT dispute_reason FROM public.jobs WHERE id = $1", [CREW])).rows,
    (await as(who, "SELECT title, message FROM public.notifications WHERE user_id = $1", [who])).rows,
  ];
  check(`${name} reads in the shared report that one person's part has a problem, with no name and none of the words`, !NAMED.test(all(read)) && /one person's part/.test(all(read[0])), read);
}
const sides = (who, role) => (old ? { rows: [] } : as(who, "SELECT helper_id, report_words, answer FROM public.crew_dispute_sides WHERE dispute_id = $1", [id], role));
check("Eli reads what was said about him", (await sides(ELI)).rows?.[0]?.report_words === WORDS, await sides(ELI));
check("the poster and an admin read it too, with who it is about", (await sides(POSTER)).rows?.[0]?.helper_id === ELI && (await sides(ADMIN)).rows?.[0]?.report_words === WORDS);
check("Sam, a stranger and a visitor read none of it", (await sides(SAM)).rows?.length === 0 && (await sides(OUTSIDER)).rows?.length === 0 && !old && !!(await sides("", "anon")).err);
const said = await answer(ELI, "I cleaned them all. The photos show it.");
check("Eli's side is saved", !said.err && (await sides(ELI)).rows?.[0]?.answer === "I cleaned them all. The photos show it." && (await sides(ELI)).rows?.[0]?.report_words === WORDS, said);
check("the poster is told he answered, by name", (await noticeTo(POSTER, "Eli R. added their side of the dispute")).length === 1, await noticeTo(POSTER, "%"));
await answer(ELI, "I cleaned them all. See the last photo.");
check("he can change it, and the poster is not told twice", (await sides(ELI)).rows?.[0]?.answer === "I cleaned them all. See the last photo." && (await noticeTo(POSTER, "%added their side%")).length === 1);
await answer(SAM, "Eli was there all day.");
const eliSees = await sides(ELI);
check("Sam can add what he saw; Eli does not read it, the poster and an admin do", eliSees.rows?.length === 1 && (await sides(POSTER)).rows?.length === 2 && (await sides(ADMIN)).rows?.length === 2, eliSees);
check("someone not on the crew can't", /not authorized/.test((await answer(OUTSIDER, "Hi")).err ?? ""));
check("the poster who filed it still can't answer their own report", /dispute_answer_own_dispute/.test((await answer(POSTER, "Hi")).err ?? ""));
check("nobody writes it past the functions", !old && !!(await as(ELI, "UPDATE public.crew_dispute_sides SET answer = 'x' RETURNING id")).err && !!(await as(SAM, "INSERT INTO public.crew_dispute_sides(dispute_id, job_id, helper_id, answer) VALUES ($1, $2, $3, 'x')", [id, CREW, SAM])).err);

// ── F1: the others carry on ──
await crew(ON_WAY);
await report(POSTER, ELI);
const samDone = await done(SAM);
check("Sam marks his part done while the report is open", samDone.rows?.[0]?.r?.already_done === false && samDone.rows?.[0]?.r?.job_complete === false, samDone);
const told = (await noticeTo(POSTER, "Sam U. finished their part"))[0]?.message ?? "";
check("the poster is told, with nothing to tap while the pay is held", /pay stays on hold until our team decides/.test(told) && !/Confirm work|approved on its own/.test(told), told);
const here = await as(MAYA, "SELECT public.rpc_group_member_mark_arrival($1) AS r", [CREW]);
check("Maya can still check in", here.rows?.[0]?.r?.arrival_recorded === true, here);
check("...and the poster can still confirm she came", !(await as(POSTER, "SELECT public.rpc_poster_confirm_member_arrival($1, $2)", [CREW, MAYA])).err);
check("nothing is approved meanwhile, by hand or on its own", !!(await as(POSTER, "SELECT public.rpc_poster_approve_member($1, $2)", [CREW, SAM])).err && (await one("SELECT public.approve_early_crew_members()")) === 0);
await quiet("UPDATE public.group_job_helpers SET proof_before_urls = '{b.jpg}', proof_after_urls = '{a.jpg}', helper_arrived_at = now() - interval '2 hours', poster_confirmed_working_at = now() - interval '2 hours' WHERE helper_id = $1", [MAYA]);
await done(MAYA);
check("the last part done does not finish the crew while the report is open", (await job()).status === "disputed" && !(await job()).crew_done, await job());

// ── F1: the decision ──
const decide = (who, pay, refund, args = "ARRAY(SELECT jsonb_array_elements_text($3::jsonb))::uuid[], ARRAY(SELECT jsonb_array_elements_text($4::jsonb))::uuid[]") =>
  as(who, `SELECT public.rpc_decide_crew_dispute($1, $2, ${args}) AS r`, [did, "Two parts were done.", JSON.stringify(refund), JSON.stringify(pay)]);
await crew();
await report(POSTER, ELI);
const did = await dispute();
await quiet("UPDATE public.group_job_helpers SET helper_completed_at = now() - interval '1 hour' WHERE helper_id = $1", [SAM]);
const bare = await as(ADMIN, "SELECT public.rpc_decide_crew_dispute($1, 'x', ARRAY[$2]::uuid[]) AS r", [did, ELI]);
check("a decision that names only who is refunded is refused: Maya, who never came, was going to be paid", !!bare.err && (await one("SELECT count(*)::int FROM public.crew_dispute_member_outcomes")) === 0, bare);
for (const [name, r, want] of [
  ["one member left out", await decide(ADMIN, [SAM], [ELI]), /crew_decision_member_left_out/],
  ["one member both paid and refunded", await decide(ADMIN, [SAM, ELI], [ELI, MAYA]), /crew_decision_member_left_out/],
  ["somebody not on the crew", await decide(ADMIN, [SAM, OUTSIDER], [ELI, MAYA]), /crew_dispute_unknown_member/],
  ["everyone refunded (that is the full refund)", await decide(ADMIN, [], [ELI, SAM, MAYA]), /crew_dispute_all_refunded/],
  ["a poster deciding their own report", await decide(POSTER, [SAM], [ELI, MAYA]), /admin only/],
]) check(`refused: ${name}`, want.test(r.err ?? ""), r);
check("none of those moved anything", (await job()).status === "disputed" && (await one("SELECT status FROM public.disputes WHERE id = $1", [did])) === "open");
const ruled = await decide(ADMIN, [SAM], [ELI, MAYA]);
const out = old ? [] : await rows("SELECT helper_id, member_outcome, share_cents FROM public.crew_dispute_member_outcomes WHERE dispute_id = $1 ORDER BY slot_no", [did]);
check("the full decision is recorded: Sam is paid, Eli's and Maya's shares go back", all(out.map((o) => [o.helper_id, o.member_outcome, o.share_cents])) === all([[ELI, "refund", 5000], [SAM, "pay", 5000], [MAYA, "refund", 5000]])
  && ruled.rows?.[0]?.r?.pay_cents === 5000 && ruled.rows?.[0]?.r?.refund_share_cents === 10000, { ruled, out });
check("...and waits for the payout run, 24 hours on", (await job()).status === "completed" && (await job()).payment_status === "payout_pending");

// A changed decision: the words follow the case, so the reopened one still knows who the report is about.
await crew();
await report(POSTER, ELI);
await answer(ELI, "I cleaned them all.");
{
  const first = await dispute();
  await as(ADMIN, "SELECT public.rpc_decide_crew_dispute($1, 'x', ARRAY[$2,$3]::uuid[], ARRAY[$4]::uuid[]) AS r", [first, ELI, MAYA, SAM]);
  const again = await as(ADMIN, "SELECT public.rpc_supersede_dispute_decision($1, 'New photos came in today.') AS id", [first]);
  const kept = old ? [] : await rows("SELECT helper_id, report_words, answer FROM public.crew_dispute_sides WHERE dispute_id = $1", [again.rows?.[0]?.id ?? null]);
  check("a changed decision reopens the case with the report and Eli's side on it", kept.length === 1 && kept[0].helper_id === ELI && !!kept[0].report_words && kept[0].answer === "I cleaned them all.", { again, kept });
  const sam = await as(SAM, "SELECT count(*)::int AS n FROM public.crew_dispute_sides");
  check("...still not read by the rest of the crew", (sam.rows?.[0]?.n ?? 0) === 0 && !sam.err, sam);
}

// A member the poster already confirmed keeps their pay, and still has to be on the list.
await crew();
await quiet("UPDATE public.group_job_helpers SET poster_confirmed_completion_at = now() WHERE helper_id = $1", [ELI]);
await quiet("UPDATE public.group_job_helpers SET helper_completed_at = now() - interval '2 hours' WHERE helper_id = $1", [SAM]);
await report(POSTER, SAM);
{
  const d2 = await dispute();
  const go = (pay, refund) => as(ADMIN, "SELECT public.rpc_decide_crew_dispute($1, 'x', ARRAY(SELECT jsonb_array_elements_text($2::jsonb))::uuid[], ARRAY(SELECT jsonb_array_elements_text($3::jsonb))::uuid[]) AS r", [d2, JSON.stringify(refund), JSON.stringify(pay)]);
  check("a confirmed member's share can't be sent back", /crew_dispute_member_already_paid/.test((await go([MAYA], [ELI, SAM])).err ?? ""));
  check("...and the rest can still be decided around them", !(await go([ELI], [SAM, MAYA])).err);
}

// ── F3: a report taken back ──
await crew();
check("control, no report: Eli's part is approved on its own", (await one("SELECT public.approve_early_crew_members()")) === 1);
await crew();
await report(POSTER, ELI);
check("the poster takes it back", !(await withdraw()).err && (await job()).status === "in_progress", await job());
check("then his part is approved on its own, the same", (await one("SELECT public.approve_early_crew_members()")) === 1);
await quiet("UPDATE public.group_job_helpers SET poster_confirmed_completion_at = now() - interval '4 days' WHERE helper_id = $1", [ELI]);
const due = await one("SELECT count(*)::int FROM public.crew_members_due_early_payout()");
const run = readFileSync(new URL("../../../supabase/functions/process-scheduled-payouts/index.ts", import.meta.url), "utf8");
const early = run.slice(run.indexOf("let earlyQuery"), run.indexOf("const { data: earlyRows"));
const picks = /\.or\("disputed_at\.is\.null,dispute_status\.in\.\(resolved,auto_resolved\)"\)/.test(early)
  && (await one("SELECT count(*)::int FROM public.jobs WHERE id = $1 AND (disputed_at IS NULL OR dispute_status IN ('resolved','auto_resolved'))", [CREW])) === 1;
check("3 days later the due list has him, and the payout run's own filter takes the job", due === 1 && picks, { due, picks });
await crew();
await report(POSTER, ELI);
await withdraw();
await quiet("UPDATE public.disputes SET decided_at = decided_at - interval '11 minutes', created_at = created_at - interval '11 minutes'"); // the refile cooldown
const second = await report(POSTER, ELI);
const held = { second, job: await job(), approved: await one("SELECT public.approve_early_crew_members()"), due: await one("SELECT count(*)::int FROM public.crew_members_due_early_payout()") };
check("a second report holds it again", !second.err && held.job.status === "disputed" && held.approved === 0 && held.due === 0, held);

await crew({ ...THERE, helper_completed_at: ago(3) });
await report(POSTER, ELI);
await done(SAM);
await quiet("DELETE FROM public.notifications");
await withdraw();
check("everyone finished while it was open: taking it back finishes the crew", (await job()).crew_done && (await job()).status === "in_progress", await job());
check("...and the poster is told to approve, with a full 24 hours", /approve by /.test((await noticeTo(POSTER, "Your crew finished"))[0]?.message ?? ""), await noticeTo(POSTER, "%"));
await crew();
await report(POSTER, ELI);
await withdraw();
check("someone still to finish: taking it back changes nothing else", !(await job()).crew_done);

// ── The words on the button ──
await crew();
await done(SAM);
const finish = (await noticeTo(POSTER, "Sam U. finished their part"))[0]?.message ?? "";
check("the notice names the button as it reads", /Next: tap Confirm work by \w{3}, \w{3} \d+ at \d+:\d\d [AP]M\. If you don't, it's approved on its own\./.test(finish), finish);

// ── Download My Data ──
await crew();
await report(POSTER, ELI);
await answer(ELI, "I cleaned them all.");
const mine = await as(ELI, "SELECT public.export_my_data($1) AS x", [ELI], "service_role");
const his = mine.rows?.[0]?.x?.crew_dispute_sides ?? mine.rows?.[0]?.x?.data?.crew_dispute_sides;
check("his copy of his data has what was said and what he said", his?.length === 1 && his[0].answer === "I cleaned them all.", mine.err ?? his);

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
