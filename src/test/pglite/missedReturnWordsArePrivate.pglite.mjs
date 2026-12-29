#!/usr/bin/env node
/**
 * PGlite proof for 20261229014615: what somebody writes about a missed return reaches them and an admin, never the person
 * it is about, by any direct read or in Download My Data; reports filed before it move too; and a danger in a changed
 * answer is posted to Slack at most once in 15 minutes. Every migration replayed.
 *
 *   node src/test/pglite/missedReturnWordsArePrivate.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/missedReturnWordsArePrivate.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261229014615";
const FILE = `${STAMP}_missed_return_words_are_private.sql`;
const old = process.env.OLD === "1";
const db = await allMigrationsDb({ before: STAMP });
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 700)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '${id ? `{"sub":"${id}","role":"${role}","aal":"aal1"}` : `{"role":"${role}"}`}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
const all = JSON.stringify;
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, HELPR, ADMIN, OUTSIDER] = [1, 2, 5, 8].map(uid);
for (const [id, name] of [[POSTER, "Pat Poster"], [HELPR, "Eli Rowe"], [ADMIN, "Ada Min"], [OUTSIDER, "Ola Out"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await quiet("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADMIN]);
await db.exec(`CREATE TABLE public.zz_texts (body jsonb); CREATE TABLE public.zz_slack (body jsonb);
  CREATE OR REPLACE FUNCTION public.sms_post_to_edge(p_body jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_texts VALUES (p_body) $$;
  CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $$ SELECT 'https://x.test' $$;
  CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $$ SELECT 'k' $$`);
const SLACK_UP = "CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_slack SELECT body WHERE url LIKE '%slack-ops-alert' RETURNING 1::bigint $$";
const SLACK_DOWN = "CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN IF url LIKE '%slack-ops%' THEN RAISE EXCEPTION 'down'; END IF; RETURN 1; END $$";
await db.exec(SLACK_UP);

const aJob = async (id, status = "in_progress") => {
  await quiet(`INSERT INTO public.jobs(id, title, description, category, budget, location, customer_id, helper_id, status, payment_status, date_needed, start_time, helper_confirmed_at, helper_arrived_at)
    VALUES ($1, 'Rake leaves', 'x', 'assembly', 100, '1 Oak St', $2, $3, $4, 'escrow', current_date - 3, '09:00', now() - interval '4 days', now() - interval '3 days')`, [id, POSTER, HELPR, status]);
  await quiet("INSERT INTO public.job_continue_days(job_id, proposed_by, new_date, new_start_time, status) VALUES ($1, $2, current_date - 2, '09:00', 'set')", [id, HELPR]);
};
const reportAs = (who, job, note, photos = []) => as(who, "SELECT public.report_continue_day_missed($1, $2, $3::text[]) AS r", [job, note, photos]);
const out = async () => ({ texts: (await rows("SELECT body FROM public.zz_texts")).map((x) => x.body.owner_alert), slack: (await rows("SELECT body FROM public.zz_slack")).map((x) => x.body) });
const clear = () => db.exec("DELETE FROM public.zz_texts; DELETE FROM public.zz_slack; DELETE FROM private.support_text_throttle");

const GUN = "The poster pulled a gun on me.", KNIFE = "Me amenazó con un cuchillo.";
const photo = (job) => `${POSTER}/disputes/${job}/missed-1.jpg`;
const CASES = [
  // [name, job, writer, the other side, their words, photos, what the words look like]
  ["before the change, the Helpr", uid(3), HELPR, POSTER, GUN, false, /\bgun\b/],
  ["before the change, the poster", uid(4), POSTER, HELPR, KNIFE, true, /cuchillo|missed-1/],
  ["after it, the Helpr", uid(6), HELPR, POSTER, GUN, false, /\bgun\b/],
  ["after it, the poster", uid(7), POSTER, HELPR, KNIFE, true, /cuchillo|missed-1/],
];
for (const c of CASES) await aJob(c[1]);
// A message on a continue day is meant for the other side: it stays.
await quiet("INSERT INTO public.job_continue_events(job_id, actor_id, action, detail) VALUES ($1, $2, 'proposed', '{\"note\":\"I need one more part\"}')", [CASES[0][1], HELPR]);
const filed = [];
for (const [, job, who, , words, pics] of CASES.slice(0, 2)) filed.push(await reportAs(who, job, words, pics ? [photo(job)] : []));
if (!old) {
  const sql = readFileSync(MIGRATIONS_DIR + FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("the migration applies three times over reports already filed", true);
}
await clear();
for (const [, job, who, , words, pics] of CASES.slice(2)) filed.push(await reportAs(who, job, words, pics ? [photo(job)] : []));
check("all four reports are filed", filed.every((f) => !f.err), filed);
check("each new one still texts the owner and posts to Slack once, without the words", all((await out()).texts) === all(["safety_stalled", "safety_stalled"]) && (await out()).slack.length === 2 && !/gun|cuchillo/.test(all((await out()).slack)), await out());

/** Every direct read of the report, and the app's own two. */
const reads = async (who, job, role) => ({
  report: await as(who, "SELECT * FROM public.job_missed_returns WHERE job_id = $1", [job], role),
  event: await as(who, "SELECT * FROM public.job_continue_events WHERE job_id = $1 AND action IN ('missed_poster', 'cant_come_back')", [job], role),
  words: await as(who, "SELECT w.* FROM public.missed_return_words w", [], role),
  notices: await as(who, "SELECT title, message FROM public.notifications WHERE job_id = $1", [job], role),
  days: await as(who, "SELECT * FROM public.job_continue_days WHERE job_id = $1", [job], role),
});
const exported = async (who) => one("SELECT public.export_my_data($1) AS d", [who]);
for (const [name, job, writer, other, words, pics, secret] of CASES) {
  const o = await reads(other, job);
  const mine = JSON.stringify(Object.values(o).map((x) => (x.rows ?? []).filter((r) => r.reported_by !== other)));
  check(`${name}'s words: the other side reads none of them`, !secret.test(mine), mine);
  check(`${name}'s words: ...and still sees that it was reported, when and by which side`, o.report.rows?.length === 1 && o.report.rows[0].reporter_side === (writer === POSTER ? "poster" : "helpr") && !!o.report.rows[0].created_at && o.event.rows?.length === 1, o);
  const w = await reads(writer, job);
  const own = (w.words.rows ?? []).filter((r) => r.note === words);
  check(`${name}'s words: the writer reads their own`, own.some((r) => r.reported_by === writer), w.words);
  const a = await as(ADMIN, "SELECT m.reporter_side, m.created_at, m.resolved_at, w.note, w.photos FROM public.job_missed_returns m LEFT JOIN public.missed_return_words w ON w.report_id = m.id WHERE m.job_id = $1", [job]);
  check(`${name}'s words: Admin reads all of it`, a.rows?.length === 1 && a.rows[0].note === words && all(a.rows[0].photos) === all(pics ? [photo(job)] : []), a);
  for (const [who, role, label] of [[OUTSIDER, "authenticated", "a stranger"], ["", "anon", "a visitor"]]) {
    const s = await reads(who, job, role);
    check(`${name}'s words: ${label} reads nothing at all`, Object.values(s).every((x) => (x.rows ?? []).length === 0) && (role !== "anon" || /permission denied/.test(`${s.report.err}`) && /permission denied/.test(`${s.words.err}`)), s);
  }
  // App versions before the change name the two columns (Admin) or two others (both sides): a row, never an error.
  for (const [who, label] of [[ADMIN, "an old Admin"], [other, "an old app of the other side"]]) {
    const r = await as(who, "SELECT reporter_side, note, photos, created_at, resolved_at FROM public.job_missed_returns WHERE job_id = $1", [job]);
    check(`${name}'s words: ${label} still gets the row`, r.rows?.length === 1 && Array.isArray(r.rows[0].photos), r);
  }
}
const [xp, xh, xo] = [await exported(POSTER), await exported(HELPR), await exported(OUTSIDER)];
check("Download My Data: the poster's file has the poster's words and photos, none of the Helpr's", /cuchillo/.test(all(xp)) && /missed-1/.test(all(xp)) && !/\bgun\b/.test(all(xp)) && xp.missed_return_words?.length === 2, xp?.missed_return_words);
check("Download My Data: the Helpr's file has the Helpr's words, none of the poster's", /\bgun\b/.test(all(xh)) && !/cuchillo|missed-1/.test(all(xh)) && xh.missed_return_words?.length === 2, xh?.missed_return_words);
check("Download My Data: both still list all four reports", xp.job_missed_returns?.length === 4 && xh.job_missed_returns?.length === 4, [xp.job_missed_returns?.length, xh.job_missed_returns?.length]);
check("Download My Data: a stranger's file has none", !/\bgun\b|cuchillo/.test(all(xo)) && (xo.missed_return_words ?? []).length === 0);
check("a message on a continue day still reaches the other side", (await as(POSTER, "SELECT detail->>'note' AS n FROM public.job_continue_events WHERE action = 'proposed'")).rows?.[0]?.n === "I need one more part");
for (const [who, label] of [[POSTER, "the poster"], [HELPR, "the Helpr"], [ADMIN, "an admin"]]) {
  const w = [
    await as(who, "INSERT INTO public.missed_return_words(report_id, reported_by, note) SELECT id, $1, 'x' FROM public.job_missed_returns LIMIT 1", [who]),
    await as(who, "UPDATE public.missed_return_words SET note = 'x'"), await as(who, "DELETE FROM public.missed_return_words"),
  ];
  check(`${label} writes none of it from the app`, w.every((x) => /permission denied/.test(x.err ?? "")), w);
}
const EMPTY = uid(9);
await aJob(EMPTY);
const none = await reportAs(HELPR, EMPTY, null);
check("a report with no note is filed as before", !none.err && (await as(POSTER, "SELECT 1 FROM public.job_missed_returns WHERE job_id = $1 AND resolved_at IS NULL", [EMPTY])).rows?.length === 1, none);

// ── A danger in a changed answer, posted to Slack ──
const DISPUTED = "a1a1a1a1-0000-4000-8000-000000000000";
await aJob(DISPUTED);
const opened = await as(POSTER, "SELECT public.rpc_open_dispute($1, 'Work was not done: The leaves are still there.', '{}'::text[]) AS id", [DISPUTED]);
const answer = (text) => as(HELPR, "UPDATE public.jobs SET dispute_helper_response = $2 WHERE id = $1 RETURNING 1", [DISPUTED, text], "service_role");
const later = (m) => db.exec(`UPDATE private.support_text_throttle SET last_sent_at = last_sent_at - interval '${m} minutes'`);
await clear();
const flips = [];
for (const text of [GUN, "I raked them all.", GUN, "I raked it.", KNIFE]) flips.push(await answer(text));
check("an answer changed back and forth: every change is saved", !opened.err && flips.every((f) => f.rows?.length === 1), { opened, flips });
check("...and it is one text and one Slack post", all((await out()).texts) === all(["safety_dispute"]) && (await out()).slack.length === 1, await out());
const other = await attempt("SELECT public.notify_ops_dispute_answer_safety($1, $2, $3, NULL)", [DISPUTED, POSTER, KNIFE]);
check("the other person's danger, a minute later, is posted too", !other.err && (await out()).slack.length === 2 && (await out()).texts.length === 2, { other, o: await out() });
await later(14); await answer("I raked it."); await answer(GUN);
check("14 minutes on: nothing more", (await out()).slack.length === 2, await out());
await later(2); await answer("I raked it."); await answer(GUN);
check("16 minutes on: posted and texted again", (await out()).slack.length === 3 && (await out()).texts.length === 3, await out());
await answer("I raked it."); await clear();
await db.exec(SLACK_DOWN); await answer(GUN); await answer("I raked it.");
await db.exec(SLACK_UP); await answer(GUN);
check("Slack was down: the next danger is posted, the failed one did not use up the 15 minutes", (await out()).slack.length === 1 && (await out()).texts.length === 1, await out());
await answer("I raked it."); await clear();
await db.exec("ALTER TABLE private.support_text_throttle RENAME TO zz_away");
const blind = await answer(GUN);
check("the limit can't be read: the answer is saved and Slack is posted anyway", blind.rows?.length === 1 && (await out()).slack.length === 1, { blind, o: await out() });
await db.exec("ALTER TABLE private.zz_away RENAME TO support_text_throttle");
await answer("I raked it."); await clear();
const missedAgain = await attempt("SELECT public.notify_ops_dispute_answer_safety($1, $2, $3, NULL), public.notify_ops_dispute_answer_safety($1, $2, $3, NULL, 'stalled')", [DISPUTED, HELPR, GUN]);
check("the same person in both places: a post for each", !missedAgain.err && (await out()).slack.length === 2, { missedAgain, o: await out() });

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
