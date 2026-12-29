#!/usr/bin/env node
/**
 * PGlite proof for 20261229040948 (Q2919): a danger said outside a dispute texts the owner once, posts to Slack once without
 * the words, and links to the screen where they are; ordinary words, test data and an admin's words tell nobody; nothing a
 * member does is ever stopped by it. Every migration replayed.
 *
 *   node src/test/pglite/dangerWordsOutsideADispute.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/dangerWordsOutsideADispute.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261229040948";
const old = process.env.OLD === "1";
const db = await allMigrationsDb({ before: STAMP });
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 600)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const signIn = (id, role) => db.exec(`SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"sub":"${id}","role":"${role}","aal":"aal1"}'`);
const signOut = () => db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''");
/** The member's own call from the app. */
const as = async (id, sql, params) => { await signIn(id, "authenticated"); await db.exec("SET ROLE authenticated"); try { return await attempt(sql, params); } finally { await signOut(); } };
/** What a member's function writes: their sign-in, the function's rights. */
const through = async (id, sql, params) => { if (id) await signIn(id, "authenticated"); try { return await attempt(sql, params); } finally { await signOut(); } };
const all = JSON.stringify;
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, HELPR, ADMIN, JOB, ORDER, SHOP_ORDER, STRIKE, SHOP] = [1, 2, 5, 3, 4, 6, 7, 8].map(uid);
for (const [id, name] of [[POSTER, "Pat Poster"], [HELPR, "Eli Rowe"], [ADMIN, "Ada Min"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await quiet("INSERT INTO public.user_roles(user_id, role) VALUES ($1, 'admin')", [ADMIN]);
await db.exec(`CREATE TABLE public.zz_texts (n serial, body jsonb); CREATE TABLE public.zz_slack (n serial, body jsonb);
  CREATE OR REPLACE FUNCTION public.sms_post_to_edge(p_body jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ INSERT INTO public.zz_texts(body) VALUES (p_body) $$;
  CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $$ SELECT 'https://x.test' $$;
  CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $$ SELECT 'k' $$;
  CREATE OR REPLACE FUNCTION public.sms_quiet_release(p_at timestamptz, p_start time, p_end time) RETURNS timestamptz LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT p_at + interval '6 hours' $$`); // always 2 AM
const slackIs = (body) => db.exec(`CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds int DEFAULT 5000) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN IF url LIKE '%slack-ops%' THEN ${body} END IF; RETURN 1; END $$`);
await slackIs("INSERT INTO public.zz_slack(body) VALUES (body);");
if (!old) {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_danger_words_outside_a_dispute.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

const out = async () => ({
  texts: (await rows("SELECT body FROM public.zz_texts ORDER BY n")).map((x) => x.body),
  slack: (await rows("SELECT body FROM public.zz_slack ORDER BY n")).map((x) => x.body),
});
const insert = (table, row) => [`INSERT INTO public.${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`, Object.values(row)];
const fresh = async (seed = false, job = {}) => {
  await db.exec(`SET session_replication_role = replica; DELETE FROM public.zz_texts; DELETE FROM public.zz_slack; DELETE FROM private.support_text_throttle; DELETE FROM public.notifications; DELETE FROM public.user_violations;
    DELETE FROM public.job_revisions; DELETE FROM public.refund_requests; DELETE FROM public.job_guarantee_claims; DELETE FROM public.declutter_problems; DELETE FROM public.declutter_strikes; DELETE FROM public.shop_handovers;
    DELETE FROM public.declutter_orders; DELETE FROM public.shop_orders; DELETE FROM public.jobs; SET session_replication_role = origin`);
  await quiet(...insert("jobs", { id: JOB, title: "Rake leaves", description: "x", category: "assembly", budget: 100, location: "1 Oak St", customer_id: POSTER, helper_id: HELPR, status: "in_progress", payment_status: "escrow",
    date_needed: "2032-10-30", start_time: "09:00", is_seed: seed, helper_confirmed_at: new Date(Date.now() - 864e5).toISOString(), ...job }));
  await quiet(...insert("declutter_orders", { id: ORDER, buyer_id: POSTER, seller_id: HELPR, status: "paid", handover: "pickup_home", is_seed: seed, items_cents: 4000, premium_cents: 270, total_cents: 4270 }));
  await quiet(...insert("shop_orders", { id: SHOP_ORDER, shop_id: SHOP, buyer_id: POSTER, seller_id: HELPR, status: "accepted", ready_date: "2032-10-30", cancel_policy: "until_24h_before_ready", is_seed: seed, items_cents: 2000, premium_cents: 170, total_cents: 2170,
    stripe_payment_intent_id: "pi_1", held_at: "2032-10-01", accept_by: "2032-10-02", captured_at: "2032-10-01", accepted_at: "2032-10-01" }));
  await quiet(...insert("declutter_strikes", { id: STRIKE, user_id: HELPR, offender_side: "seller", reason: "seller_no_show", expires_at: "2033-01-01" }));
};

const GUN = "The poster pulled a gun on me at the door.", KNIFE = "Me amenazó con un cuchillo en la puerta.", CALM = "The gate code did not work, so I waited outside.";
const problem = (over) => insert("declutter_problems", { order_id: ORDER, reporter_id: POSTER, reporter_side: "buyer", reason: "other", ...over });
/** [the line in Q2919, who writes, how it is written, the Admin page, the case] */
const LINES = [
  ["helper_abort_job, before any work", HELPR, (w) => as(HELPR, "SELECT public.helper_abort_job($1, $2) AS r", [JOB, w]), "jobs", JOB],
  ["poster_cancel_job", POSTER, (w) => as(POSTER, "SELECT public.poster_cancel_job($1, $2) AS r", [JOB, w]), "jobs", JOB],
  ["rpc_request_fix", POSTER, (w) => as(POSTER, "SELECT public.rpc_request_fix($1, $2) AS r", [JOB, w]), "jobs", JOB],
  ["a refund request", POSTER, (w) => through(POSTER, ...insert("refund_requests", { job_id: JOB, requester_id: POSTER, responder_id: HELPR, refund_scope: "part", amount_cents: 1000, budget_cents: 10000, reason: w, answer_by: "2032-11-01" })), "jobs", JOB],
  ["a Guarantee request", POSTER, (w) => through(POSTER, ...insert("job_guarantee_claims", { job_id: JOB, poster_id: POSTER, helper_id: HELPR, note: w, helpr_answer_by: "2032-11-01" })), "jobs", JOB],
  ["a Declutter problem", POSTER, (w) => through(POSTER, ...problem({ note: w })), "declutter", ORDER],
  ["a Declutter no-show answer", HELPR, (w) => through(HELPR, ...problem({ reason: "no_show", note: "The seller wasn't there.", other_side_note: w })), "declutter", ORDER],
  ["a Declutter strike appeal", HELPR, (w) => through(HELPR, "UPDATE public.declutter_strikes SET appeal_note = $2, appealed_at = now() WHERE id = $1 RETURNING id", [STRIKE, w]), "declutter", STRIKE],
  ["a Shops problem", POSTER, (w) => through(POSTER, ...insert("shop_handovers", { order_id: SHOP_ORDER, problem_at: "2032-10-30", problem_note: w })), "shops", SHOP_ORDER],
];
for (const [name, who, write, view, id] of LINES) {
  for (const [lang, words, secret] of [["English", GUN, /\bgun\b/i], ["Spanish", KNIFE, /cuchillo|amenaz/i]]) {
    await fresh();
    const w = await write(words);
    const o = await out();
    check(`${name}, ${lang}: it goes through, and she is texted once, at any hour`, !w.err && w.rows?.length === 1 && o.texts.length === 1 && o.texts[0].owner_alert === `safety_${view}`
      && (o.texts[0].owner_alert_job ?? null) === (view === "jobs" ? id : null), { w: w.err, texts: o.texts });
    check(`${name}, ${lang}: one Slack post, marked, with the way to it and none of the words`, o.slack.length === 1 && /^SAFETY: /.test(o.slack[0].title) && o.slack[0].link === `https://www.louisianahelpr.com/admin?view=${view}${view === "jobs" ? `&job=${id}` : ""}`
      && o.slack[0].fields["Written by"] === who && !secret.test(all(o.slack)), o.slack);
  }
  await fresh();
  const calm = await write(CALM);
  check(`${name}: ordinary words tell nobody`, !calm.err && (await out()).texts.length === 0 && (await out()).slack.length === 0, { calm: calm.err, o: await out() });
  await fresh(name !== "a Declutter strike appeal");
  if (name === "a Declutter strike appeal") await quiet("UPDATE public.profiles SET is_seed = true WHERE user_id = $1", [HELPR]);
  const test = await write(GUN);
  check(`${name}: test data tells nobody`, !test.err && (await out()).texts.length === 0 && (await out()).slack.length === 0, { test: test.err, o: await out() });
  await quiet("UPDATE public.profiles SET is_seed = false WHERE user_id = $1", [HELPR]);
}

// Added later, and changed later.
await fresh();
await through(POSTER, ...problem({ note: CALM }));
await through(HELPR, "UPDATE public.declutter_problems SET other_side_note = $1", [GUN]);
check("a danger in the other side's answer counts, the first side's words do not repeat it", (await out()).texts.length === 1 && (await out()).slack[0]?.fields["Written by"] === HELPR, await out());
await db.exec("UPDATE private.support_text_throttle SET last_sent_at = now() - interval '2 hours'");
await through(HELPR, "UPDATE public.declutter_problems SET other_side_note = $1", [`${GUN} It was noon.`]);
await through(HELPR, "UPDATE public.declutter_problems SET other_side_photo_paths = '{a.jpg}'");
check("the same danger said again, or another change to the case, is not sent again", (await out()).texts.length === 1 && (await out()).slack.length === 1, await out());
await through(POSTER, "UPDATE public.declutter_problems SET buyer_side_note = $1", [KNIFE]);
check("the other person in danger on the same case: a text of their own", (await out()).texts.length === 2 && (await out()).slack.length === 2, await out());
await fresh();
await through(POSTER, ...insert("shop_handovers", { order_id: SHOP_ORDER, problem_at: "2032-10-30", problem_note: CALM }));
await through(HELPR, "UPDATE public.shop_handovers SET shop_side_note = $1", [GUN]);
check("the shop's side of a problem counts", (await out()).texts[0]?.owner_alert === "safety_shops", await out());
await fresh();
await through(POSTER, ...insert("job_guarantee_claims", { job_id: JOB, poster_id: POSTER, helper_id: HELPR, note: CALM, helpr_answer_by: "2032-11-01" }));
await through(POSTER, "UPDATE public.job_guarantee_claims SET poster_reject_note = $1", [GUN]);
check("what the poster says about a Guarantee fix counts", (await out()).texts.length === 1, await out());
await fresh();
await through(POSTER, ...problem({ reason: "safety", note: "Please call me back." }));
check("\"Safety\" picked as the reason counts whatever the words", (await out()).texts.length === 1, await out());
for (const flip of [CALM, GUN, CALM, GUN]) await through(HELPR, "UPDATE public.declutter_problems SET other_side_note = $1", [flip]);
check("an answer changed back and forth: one text and one post for that person", (await out()).texts.length === 2 && (await out()).slack.length === 2, await out());

// Whose words do not count.
await fresh();
await through(ADMIN, "UPDATE public.jobs SET cancellation_reason = $1 WHERE id = $2", [`[Admin override] ${GUN}`, JOB]);
await through(null, "UPDATE public.jobs SET cancellation_reason = $1 WHERE id = $2", ["Police closed the road.", JOB]);
check("an admin's note and a server job's reason tell nobody", (await out()).texts.length === 0, await out());

// The 12 an hour are for ordinary reports.
await fresh();
for (let i = 0; i < 12; i++) await quiet("INSERT INTO private.support_text_throttle(conversation_key, last_sent_at) VALUES ($1, now())", [`report:${i}`]);
await through(POSTER, ...problem({ note: GUN }));
check("twelve ordinary reports in the hour: a danger still texts", (await out()).texts.length === 1, await out());
await fresh();
for (let i = 0; i < 14; i++) await quiet("INSERT INTO private.support_text_throttle(conversation_key, last_sent_at) VALUES ($1, now())", [`safety:jobs:${i}`]);
await one("SELECT public.owner_alert_text('report', 'control')");
check("...and dangers use none of the twelve: an ordinary report still waits its turn for 8 AM", (await one("SELECT count(*)::int FROM private.owner_texts_waiting")) === 1 && (await out()).texts.length === 0);

// One part broken loses neither the member's action nor the text.
await fresh();
await slackIs("RAISE EXCEPTION 'down';");
const down = await through(POSTER, ...problem({ note: GUN }));
check("Slack down: the report is saved and she is texted", !down.err && (await out()).texts.length === 1, { down, o: await out() });
await slackIs("INSERT INTO public.zz_slack(body) VALUES (body);");
await fresh();
const rule = await one("SELECT pg_get_functiondef('public.owner_text_is_safety(text, text)'::regprocedure)");
await db.exec("CREATE OR REPLACE FUNCTION public.owner_text_is_safety(p_reason text, p_words text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN RAISE EXCEPTION 'down'; END $$");
const blind = await through(POSTER, ...problem({ note: CALM }));
check("the word check broken: the report is saved and she is texted", !blind.err && (await out()).texts.length === 1, { blind, o: await out() });
await db.exec(rule);
await fresh();
await db.exec("CREATE OR REPLACE FUNCTION public.notify_ops_case_safety(p_view text, p_case uuid, p_uid uuid, p_words text, p_test boolean DEFAULT false, p_sure boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'down'; END $$");
const lost = await through(POSTER, ...problem({ note: GUN }));
check("anything else broken: the member's report still goes through, and the error is on record", !lost.err && (old || (await one("SELECT count(*)::int FROM public.error_logs WHERE tags->>'source' = 'words_say_danger'")) === 1), lost);

console.log(`\n${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
