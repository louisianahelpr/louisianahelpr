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

// ── Someone may be in danger: the owner's text, Slack and Admin, at 2 AM ──
{
  await db.exec(`CREATE TABLE public.zz_texts (body jsonb); CREATE TABLE public.zz_slack (body jsonb);
    CREATE OR REPLACE FUNCTION public.sms_post_to_edge(p_body jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_texts VALUES (p_body) $$;
    CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $$ SELECT 'https://x.test' $$;
    CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $$ SELECT 'k' $$;
    CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_slack SELECT body WHERE url LIKE '%slack-ops-alert' RETURNING 1::bigint $$`);
  check("2 AM in Louisiana is the owner's quiet time", (await one("SELECT public.sms_quiet_release('2026-12-29T08:00:00Z', time '21:00', time '08:00') > '2026-12-29T08:00:00Z'")) === true);
  // From here it is 2 AM whatever the clock says: every ordinary text is held until morning.
  await db.exec("CREATE OR REPLACE FUNCTION public.sms_quiet_release(p_at timestamptz, p_start time, p_end time) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT p_at + interval '6 hours' $$");
  await one("SELECT public.owner_alert_text('report', 'control')");
  check("control: an ordinary report waits for morning", (await one("SELECT count(*)::int FROM public.zz_texts")) === 0 && (await one("SELECT count(*)::int FROM private.owner_texts_waiting")) === 1);
  const tell = async (words, member = ELI) => {
    await crew();
    await db.exec("DELETE FROM public.zz_texts; DELETE FROM public.zz_slack; DELETE FROM private.support_text_throttle");
    const r = await as(POSTER, "SELECT public.rpc_report_crew_member_problem($1, $2, $3) AS id", [CREW, member, words]);
    const d = r.rows?.[0]?.id ?? null;
    return {
      err: r.err, texts: (await rows("SELECT body FROM public.zz_texts")).map((x) => x.body.owner_alert),
      slack: (await rows("SELECT body FROM public.zz_slack")).map((x) => x.body), crewReads: (await as(SAM, "SELECT reason FROM public.disputes WHERE job_id = $1", [CREW])).rows,
      marked: (await as(ADMIN, "SELECT * FROM public.admin_list_safety_disputes(ARRAY[$1]::uuid[]) AS id", [d])).rows?.length,
    };
  };
  for (const [name, words, secret] of [["English", "Poor quality work: He threatened me with a knife in the yard.", /knife|threat/i], ["Spanish", "Mal trabajo: Me amenazó con un cuchillo en el patio.", /cuchillo|amenaz/i]]) {
    const t = await tell(words);
    check(`${name}: she is texted at once, as a safety problem, one text`, !t.err && all(t.texts) === all(["safety_dispute"]), t);
    check(`${name}: Slack is marked as safety, and never holds the words`, t.slack.length === 1 && /^SAFETY: /.test(t.slack[0].title) && t.slack[0].fields.Safety === "yes" && !secret.test(JSON.stringify(t.slack)), t.slack);
    check(`${name}: Admin marks the case`, t.marked === 1, t.marked);
    check(`${name}: the crew still reads only the neutral line`, all(t.crewReads) === all([{ reason: "A problem was reported with one person's part of this job." }]), t.crewReads);
  }
  const plain = await tell(WORDS);
  check("a bad job is an ordinary dispute: no safety mark anywhere", !plain.err && all(plain.texts) === all(["dispute"]) && !/SAFETY/.test(JSON.stringify(plain.slack)) && plain.marked === 0, plain);
  // What somebody writes back. Eli's answer to a report about bad work, then Sam's, then the poster's to a Helpr's report.
  const out = async () => ({
    texts: (await rows("SELECT body FROM public.zz_texts")).map((x) => x.body.owner_alert), slack: (await rows("SELECT body FROM public.zz_slack")).map((x) => x.body),
    marked: (await as(ADMIN, "SELECT * FROM public.admin_list_safety_disputes(ARRAY(SELECT id FROM public.disputes)) AS id")).rows?.length,
  });
  for (const [name, words, secret] of [["English", "The poster pulled a gun on me.", /\bgun\b/i], ["Spanish", "El cliente me apuntó con una pistola.", /pistola/i]]) {
    await tell(WORDS);
    const a = await answer(ELI, words);
    const t = await out();
    check(`${name} answer: she is texted at once, minutes after the ordinary one`, !a.err && all(t.texts) === all(["dispute", "safety_dispute"]), { a, t });
    check(`${name} answer: Slack is marked and holds none of it, and Admin marks the case`, t.slack.length === 2 && /^SAFETY: /.test(t.slack[1].title) && !secret.test(JSON.stringify(t.slack)) && t.marked === 1, t);
    check(`${name} answer: the rest of the crew reads none of it`, !secret.test(JSON.stringify([(await as(SAM, "SELECT * FROM public.crew_dispute_sides")).rows, (await as(SAM, "SELECT * FROM public.disputes")).rows, (await as(SAM, "SELECT * FROM public.notifications")).rows])));
    await db.exec("UPDATE private.support_text_throttle SET last_sent_at = now() - interval '2 hours'");
    await answer(ELI, `${words} It happened at noon.`);
    check(`${name} answer: changed later, it is not sent again`, all((await out()).texts) === all(["dispute", "safety_dispute"]), await out());
  }
  await tell("Poor quality work: He threatened me with a knife in the yard.");
  await answer(ELI, "The poster pulled a gun on me.");
  check("both sides in danger within a minute: a text for each", all((await out()).texts) === all(["safety_dispute", "safety_dispute"]), await out());
  await tell(WORDS);
  await answer(ELI, "I cleaned them all.");
  check("an ordinary answer texts nobody", all((await out()).texts) === all(["dispute"]) && (await out()).marked === 0, await out());
  await crew();
  await as(ELI, "SELECT public.rpc_open_dispute($1, 'The person who posted the job will not confirm my work.', '{}'::text[])", [CREW]);
  await db.exec("DELETE FROM public.zz_texts; DELETE FROM private.support_text_throttle");
  const back = await answer(POSTER, "He came at me with a knife.");
  check("the poster's answer to a Helpr's report counts the same", !back.err && all((await out()).texts) === all(["safety_dispute"]) && (await out()).marked === 1, { back, o: await out() });
  await tell(WORDS);
  await quiet("UPDATE public.jobs SET is_seed = true WHERE id = $1", [CREW]);
  await answer(ELI, "The poster pulled a gun on me.");
  check("a test job's answer texts nobody", all((await out()).texts) === all(["dispute"]), await out());

  // A job with one Helpr: their answer goes straight onto the job, as the app writes it.
  const SOLO = uid(9);
  const solo = async (seed = false) => {
    await crew();
    await quiet("DELETE FROM public.jobs WHERE id = $1", [SOLO]);
    await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, payment_status, date_needed, start_time, is_seed, helper_confirmed_at, helper_arrived_at)
      VALUES ($1, 'Rake leaves', 'x', 'assembly', 100, '1 Oak St', $2, $3, 'in_progress', 'escrow', current_date - 1, '09:00', $4, now() - interval '2 days', now() - interval '1 day')`, [SOLO, POSTER, ELI, seed]);
    const o = await as(POSTER, "SELECT public.rpc_open_dispute($1, 'Work was not done: The leaves are still there.', '{}'::text[]) AS id", [SOLO]);
    await db.exec("DELETE FROM public.zz_texts; DELETE FROM public.zz_slack; DELETE FROM private.support_text_throttle");
    return o;
  };
  const write = (text) => as(ELI, "UPDATE public.jobs SET dispute_helper_response = $2 WHERE id = $1 RETURNING dispute_helper_response AS said", [SOLO, text]);
  // The app writes it once and the database refuses a second one from the Helpr, so a later change is the server's.
  const change = (text) => as(ELI, "UPDATE public.jobs SET dispute_helper_response = $2 WHERE id = $1 RETURNING dispute_helper_response AS said", [SOLO, text], "service_role");
  for (const [name, text, secret] of [["English", "The poster pulled a gun on me.", /\bgun\b/i], ["Spanish", "El cliente me apuntó con una pistola.", /pistola/i]]) {
    const o = await solo();
    const w = await write(text);
    const t = await out();
    check(`one Helpr, ${name}: the answer is saved and she is texted once`, !o.err && w.rows?.[0]?.said === text && all(t.texts) === all(["safety_dispute"]), { o, w, t });
    check(`one Helpr, ${name}: Slack is marked and holds none of it, and Admin marks the case`, t.slack.length === 1 && /^SAFETY: /.test(t.slack[0].title) && !secret.test(JSON.stringify(t.slack)) && t.marked === 1, t);
    await db.exec("UPDATE private.support_text_throttle SET last_sent_at = now() - interval '2 hours'");
    const own = await write(`${text} It happened at noon.`);
    const changed = await change(`${text} It happened at noon.`);
    check(`one Helpr, ${name}: changed later, it is not sent again`, /written once/.test(own.err ?? "") && /at noon/.test(changed.rows?.[0]?.said ?? "") && (await out()).texts.length === 1, { own, changed, o: await out() });
  }
  for (const who of [POSTER, ELI]) check("one Helpr: nobody on the job is told of the mark", /admin_only/.test((await as(who, "SELECT * FROM public.admin_list_safety_disputes('{}'::uuid[])")).err ?? ""));
  await solo();
  await write("I raked them all.");
  check("one Helpr: an ordinary answer texts nobody", (await out()).texts.length === 0 && (await out()).marked === 0, await out());
  const added = await change("I raked them all, and the poster threatened me.");
  check("...and a danger added later does", !added.err && all((await out()).texts) === all(["safety_dispute"]), { added, o: await out() });
  await solo(true);
  await write("The poster pulled a gun on me.");
  check("one Helpr: a test job's answer texts nobody", (await out()).texts.length === 0, await out());

  // A day they agreed to finish on came and somebody didn't: the note, from either side.
  const missed = async (who, note, seed = false) => {
    await crew();
    await quiet("DELETE FROM public.job_missed_returns"); await quiet("DELETE FROM public.job_continue_events"); await quiet("DELETE FROM public.job_continue_days"); await quiet("DELETE FROM public.jobs WHERE id = $1", [SOLO]);
    await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, payment_status, date_needed, start_time, is_seed, helper_confirmed_at, helper_arrived_at)
      VALUES ($1, 'Rake leaves', 'x', 'assembly', 100, '1 Oak St', $2, $3, 'in_progress', 'escrow', current_date - 3, '09:00', $4, now() - interval '4 days', now() - interval '3 days')`, [SOLO, POSTER, ELI, seed]);
    await quiet("INSERT INTO public.job_continue_days(job_id, proposed_by, new_date, new_start_time, status) VALUES ($1, $2, current_date - 2, '09:00', 'set')", [SOLO, ELI]);
    await db.exec("DELETE FROM public.zz_texts; DELETE FROM public.zz_slack; DELETE FROM private.support_text_throttle");
    const r = await as(who, "SELECT public.report_continue_day_missed($1, $2, '{}'::text[]) AS r", [SOLO, note]);
    return { r, ...(await out()), kept: await one("SELECT w.note FROM public.missed_return_words w JOIN public.job_missed_returns m ON m.id = w.report_id WHERE m.job_id = $1", [SOLO]) };
  };
  for (const [name, who, note, secret] of [["the Helpr, in English", ELI, "The poster pulled a gun on me.", /\bgun\b/i], ["the poster, in Spanish", POSTER, "Me amenazó con un cuchillo.", /cuchillo|amenaz/i]]) {
    const t = await missed(who, note);
    check(`missed return, ${name}: the note is saved and she is texted once, to Stuck jobs`, !t.r.err && t.kept === note && all(t.texts) === all(["safety_stalled"]), t);
    check(`missed return, ${name}: Slack is marked, links there and holds none of it`, t.slack.length === 1 && /^SAFETY: /.test(t.slack[0].title) && t.slack[0].link === `https://www.louisianahelpr.com/admin?view=stalled&job=${SOLO}` && !secret.test(JSON.stringify(t.slack)), t.slack);
  }
  for (const note of ["Nobody came.", null]) { const t = await missed(POSTER, note); check(`missed return, ${note ?? "no note"}: texts nobody`, !t.r.err && t.texts.length === 0 && t.slack.length === 0, t); }
  check("missed return on a test job: texts nobody", (await missed(ELI, "The poster pulled a gun on me.", true)).texts.length === 0);

  // A long report: the danger comes after 2,500 characters.
  const long = await tell("Poor quality work: " + "leaves everywhere. ".repeat(140) + "He threatened me with a knife.");
  check("a danger at the very end of a long report counts, and an admin can read it", !long.err && all(long.texts) === all(["safety_dispute"]) && long.marked === 1
    && /with a knife\.$/.test(await one("SELECT report_words FROM public.crew_dispute_sides")), { ...long, crewReads: null });

  // One part broken never costs her the text.
  const def = (fn, ns = "public") => one("SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = $1 AND n.nspname = $2", [fn, ns]);
  const post = await def("http_post", "net"), words = await def("owner_text_is_safety"), vault = await def("get_service_role_key");
  const SLACK_DOWN = "CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN IF url LIKE '%slack-ops%' THEN RAISE EXCEPTION 'down'; END IF; RETURN 1; END $$";
  const CHECK_DOWN = "CREATE OR REPLACE FUNCTION public.owner_text_is_safety(p_reason text, p_words text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN RAISE EXCEPTION 'down'; END $$";
  await db.exec(SLACK_DOWN);
  const s1 = await tell("Poor quality work: He threatened me with a knife in the yard.");
  await answer(ELI, "The poster pulled a gun on me.");
  check("Slack down: the report and the answer are saved, and both texts go", !s1.err && all((await out()).texts) === all(["safety_dispute", "safety_dispute"]) && (await one("SELECT answer FROM public.crew_dispute_sides")) !== null, { s1, o: await out() });
  await db.exec(post);
  await solo();
  await db.exec(SLACK_DOWN);
  const s5 = await write("The poster pulled a gun on me.");
  check("one Helpr, Slack down: the answer is saved and the text goes", s5.rows?.length === 1 && all((await out()).texts) === all(["safety_dispute"]), { s5, o: await out() });
  await db.exec(post);
  await solo();
  await db.exec(CHECK_DOWN);
  const s6 = await write("I raked them all.");
  check("one Helpr, the word check broken: the answer is saved and she is texted", s6.rows?.length === 1 && all((await out()).texts) === all(["safety_dispute"]), { s6, o: await out() });
  await db.exec(words);
  await solo();
  await db.exec(SLACK_DOWN);
  const m1 = await missed(ELI, "The poster pulled a gun on me.");
  check("missed return, Slack down: the report is saved and the text goes", !m1.r.err && !!m1.kept && all(m1.texts) === all(["safety_stalled"]), m1);
  await db.exec(post);
  await db.exec(CHECK_DOWN);
  const m2 = await missed(ELI, "I was sick.");
  check("missed return, the word check broken: the report is saved and she is texted", !m2.r.err && m2.kept === "I was sick." && all(m2.texts) === all(["safety_stalled"]), m2);
  await db.exec(words);
  await solo();
  await db.exec("ALTER TABLE private.support_text_throttle RENAME TO zz_away");
  const s7 = await write("The poster pulled a gun on me.");
  check("one Helpr, the text itself broken: the answer is still saved", s7.rows?.length === 1, s7);
  await db.exec("ALTER TABLE private.zz_away RENAME TO support_text_throttle");
  await db.exec("CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'vault'; END $$");
  await db.exec("DELETE FROM public.zz_texts; DELETE FROM private.support_text_throttle"); // the alert alone: a member's own push reads the vault too
  await one("SELECT public.notify_ops_dispute_filed($1, 'Clean gutters', 'Work was not done: no.', $2, false)", [CREW, POSTER]);
  check("the vault unreadable: the ordinary text still goes", all((await out()).texts) === all(["dispute"]), await out());
  await db.exec(vault);
  await db.exec(CHECK_DOWN);
  const s3 = await tell(WORDS);
  check("the word check broken: she is texted as if it were a danger, and it is logged", !s3.err && all(s3.texts) === all(["safety_dispute"]) && (await one("SELECT count(*)::int FROM public.error_logs WHERE tags->>'source' = 'dispute_words_are_safety'")) > 0, s3);
  const s4 = await answer(ELI, "I cleaned them all.");
  check("...and an answer is still saved", !s4.err && s4.rows?.[0]?.said === "I cleaned them all.", s4);
  await db.exec(words);

  check("the words are gone once the call is over", !(await one("SELECT NULLIF(current_setting('app.crew_report_words', true), '')")));
  for (let i = 0; i < 12; i++) await one("SELECT public.owner_alert_text('safety_dispute', $1)", [`x${i}`]);
  await db.exec("DELETE FROM public.zz_texts; DELETE FROM private.owner_texts_waiting");
  check("a danger in a dispute uses none of the 12 ordinary texts an hour", (await one("SELECT public.owner_alert_text('report', 'after')")) === true);
  for (const who of [SAM, ELI, POSTER]) check("the mark is for admins only", /admin_only/.test((await as(who, "SELECT * FROM public.admin_list_safety_disputes('{}'::uuid[])")).err ?? ""));
}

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
