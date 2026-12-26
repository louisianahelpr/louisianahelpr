/**
 * PGlite proof for the audit 12-25 message fixes (MSG-01, 04, 05, 06, 07, 10, 11, 13 and MON-05):
 *   20261226052717_member_notices_without_dashes      20261226052721_poster_payment_text_opens_the_job
 *   20261226052718_backout_email_says_what_is_true    20261226052722_declutter_answer_reminders_bundles_only
 *   20261226052720_must_act_notices_are_emailed       20261226052723_crew_payout_notice_once
 *
 *   node src/test/pglite/auditMessages1225.pglite.mjs                      (green, the migrations run 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/auditMessages1225.pglite.mjs   (red: the bugs as reported)
 *
 * Every function the migrations change is created from its newest definition BEFORE them (the text prod runs, compared by
 * md5 on 2026-12-25), so the rewrites run against the real bodies. The helpers those bodies call are small stubs; the
 * email sender is a stub that records what would be sent. Nothing leaves this process.
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIRST = "20261226052717";
const NEW = ["20261226052717", "20261226052718", "20261226052720", "20261226052721", "20261226052722", "20261226052723"]
  .map((v) => readdirSync(DIR).find((f) => f.startsWith(v)));
const skip = process.env.NEW_MIGRATION === "skip";

/** Every definition of `name` in the newest migration before these that has one (both overloads when it has two). */
const old = readdirSync(DIR).filter((f) => f.endsWith(".sql") && f < FIRST).sort().map((f) => [f, readFileSync(DIR + f, "utf8")]);
function defOf(name, argHint = "") {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+(?:public\\.)?${name}\\s*\\(${argHint}`, "gi");
  for (let i = old.length - 1; i >= 0; i--) {
    const sql = old[i][1];
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const rest = sql.slice(m.index);
    const open = /\bAS\s+(\$\w*\$)/i.exec(rest);
    const start = open.index + open[0].length;
    return rest.slice(0, rest.indexOf(open[1], start) + open[1].length) + ";";
  }
  throw new Error(`no definition of ${name}`);
}

let passes = 0;
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  ok ? passes++ : failures++;
};
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [POSTER, HELPR, H2, H3] = [1, 2, 3, 4].map(id);

const db = new PGlite();
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','disputed','revision_requested');
CREATE TYPE public.job_category AS ENUM ('other');
CREATE TYPE public.app_role AS ENUM ('admin','customer','helper');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, budget numeric DEFAULT 40, date_needed date, start_time time, customer_id uuid,
  helper_id uuid, status public.job_status, payment_status text, helper_fee_percent numeric, helper_fee_flat_cents integer,
  helper_confirmed_at timestamptz, helper_completed_at timestamptz, is_group_job boolean DEFAULT false, helpers_needed integer,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, response_deadline timestamptz, direct_offer_status text,
  offered_to_helper_id uuid, parent_job_id uuid, cancelled_by uuid, cancelled_at timestamptz, cancellation_reason text,
  late_cancellation boolean, cancellation_fee numeric, cancellation_fee_status text, stripe_payment_intent_id text,
  onboarding_fee_amount numeric, payout_scheduled_at timestamptz, direct_offer_expires_at timestamptz, instant_decline_until timestamptz,
  dispute_status text);
CREATE TABLE public.dispute_settlement_claims (job_id uuid PRIMARY KEY, action text NOT NULL, money_step_at timestamptz);
CREATE TABLE public.id_outstanding (user_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text);
CREATE TABLE public.applications (id uuid PRIMARY KEY, job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (id uuid DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, helper_confirmed_at timestamptz,
  helper_completed_at timestamptz, helper_arrived_at timestamptz, helper_on_the_way_at timestamptz, share_cents integer, joined_at timestamptz);
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, user_id uuid, actor_name text, backout_kind text,
  created_at timestamptz DEFAULT now(), acknowledged_at timestamptz, last_push_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text,
  job_id uuid, read boolean DEFAULT false, created_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE public.emails (user_id uuid, title text, message text, type text, via text);
CREATE TABLE public.payout_transfers (id uuid DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, amount_cents integer, status text,
  created_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE public.job_card_holds (job_id uuid, capture_amount_cents integer);
CREATE TABLE public.job_cancel_id_waivers (job_id uuid PRIMARY KEY, reason text);
CREATE TABLE public.crew_cancellation_fee_shares (job_id uuid, helper_id uuid, committed boolean, share_basis_cents integer, fee_percent integer,
  share_amount numeric, PRIMARY KEY (job_id, helper_id));
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, item_id uuid, awaiting text, amount_cents integer,
  status text, is_seed boolean DEFAULT false, respond_by timestamptz, reminded_at timestamptz);
CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, is_seed boolean DEFAULT false,
  respond_by timestamptz, reminded_at timestamptz);
CREATE TABLE public.declutter_bundle_request_items (request_id uuid, item_id uuid);
-- Stubs for what the real bodies call.
CREATE FUNCTION public.send_notice_email(p_user_id uuid, p_title text, p_message text, p_type text, p_link text, p_job_id uuid) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (p_user_id, p_title, p_message, p_type, 'notice') $$;
CREATE FUNCTION public.send_backout_email(p_user uuid, p_job uuid, p_title text, p_message text, p_link text) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (p_user, p_title, p_message, 'job_updates', 'backout') $$;
CREATE FUNCTION public.log_notification(uuid, text, text, text, text, uuid, text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.member_display_name(n text, f text) RETURNS text LANGUAGE sql AS $$ SELECT COALESCE(n, f) $$;
CREATE FUNCTION public.has_role(uuid, public.app_role) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.job_work_started(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.crew_fee_pays_unconfirmed() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.payout_waits_on_identity(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.id_outstanding WHERE user_id = $1) $$;
CREATE FUNCTION public.cancel_fee_payee_frozen(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.job_hours_until_start(d date, t time, n timestamptz) RETURNS numeric LANGUAGE sql AS
  $$ SELECT (extract(epoch FROM ((d + COALESCE(t, '00:00')) AT TIME ZONE 'America/Chicago') - n) / 3600)::numeric $$;
CREATE FUNCTION public.cancellation_fee_percent(c boolean, h numeric) RETURNS integer LANGUAGE sql AS $$ SELECT CASE WHEN c AND h < 24 THEN 50 ELSE 0 END $$;
CREATE FUNCTION public.is_late_cancellation(c boolean, h numeric) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.crew_slot_share_cents(bigint, integer, integer) RETURNS bigint LANGUAGE sql AS $$ SELECT $1 / $2 $$;
CREATE FUNCTION public.helpr_flat_fee_cents(numeric, numeric, integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.helpr_payout_round_down_cents(integer) RETURNS integer LANGUAGE sql AS $$ SELECT $1 - $1 % 100 $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid DEFAULT NULL) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message, type, link) VALUES (p_user, p_title, p_message, p_type, p_link) $$;
CREATE FUNCTION public.declutter_buyer_total_cents(integer) RETURNS integer LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);

const REAL = ["job_offer_cutoff", "job_payment_is_listed", "backout_notice_applies", "close_moot_backout_notices", "record_backout_notice",
  "sweep_backout_notice_reminders", "decline_job_offer", "poster_cancel_job", "settle_one_off_jobs_for_banned_account", "block_user_and_settle",
  "expire_unanswered_offers", "message_violation_ladder", "apply_cancellation_violation_consequence", "apply_job_denial_consequence",
  "notify_poster_on_status_change", "open_dispute_as", "rpc_escalate_dispute", "series_release_dates", "helper_cancel_booking", "apply_to_job",
  "search_profiles_by_name", "jobs_notice_email_type", "sms_kind_for", "sms_category_of", "sms_claim_due", "notify_on_payment_escrowed",
  "respond_to_direct_offer",
  "notify_on_job_update", "email_jobs_notice", "notification_job_id_from_link", "notifications_fill_job_id", "notifications_job_notice_type", "declutter_answer_reminders"];
for (const fn of REAL) await db.exec(defOf(fn));
await db.exec(defOf("backout_notice_text", "p_kind text, p_actor text, p_title text\\)"));
await db.exec(defOf("backout_notice_text", "p_kind text, p_actor text, p_title text, p_visit_date date\\)"));
const triggerOf = (name) => {
  for (let i = old.length - 1; i >= 0; i--) {
    const m = [...old[i][1].matchAll(new RegExp(`CREATE TRIGGER ${name}\\s[\\s\\S]*?;`, "g"))].at(-1);
    if (m) return m[0];
  }
  throw new Error(`no trigger ${name}`);
};
for (const t of ["trg_jobs_record_backout_notice", "aa_notifications_job_notice_type", "trg_notifications_fill_job_id", "trg_email_jobs_notice"]) await db.exec(triggerOf(t));
await db.exec(`CREATE TRIGGER t_upd AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_job_update();
CREATE TRIGGER t_pay AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_payment_escrowed();
INSERT INTO public.profiles VALUES ('${POSTER}','Pat Poster','active'),('${HELPR}','Sam Helpr','active'),('${H2}','Bea Two','active'),('${H3}','Cy Three','active');`);

if (!skip) {
  let snap = "";
  for (let i = 1; i <= 3; i++) {
    for (const f of NEW) {
      let err = "";
      try { await db.exec(readFileSync(DIR + f, "utf8")); } catch (e) { err = e.message; }
      check(`${f} applies (pass ${i} of 3)`, !err, err);
    }
    const now = (await db.query(`select string_agg(proname || md5(prosrc), ',' order by proname, pronargs) s from pg_proc where pronamespace = 'public'::regnamespace`)).rows[0].s;
    if (i > 1) check(`pass ${i} changes nothing`, now === snap);
    snap = now;
  }
}

// MSG-11: no string a member reads has an em dash.
const DASHED = ["expire_unanswered_offers", "poster_cancel_job", "settle_one_off_jobs_for_banned_account", "block_user_and_settle", "message_violation_ladder",
  "apply_cancellation_violation_consequence", "apply_job_denial_consequence", "notify_poster_on_status_change", "open_dispute_as", "rpc_escalate_dispute",
  "series_release_dates", "helper_cancel_booking", "apply_to_job", "search_profiles_by_name", "decline_job_offer"];
for (const fn of DASHED) {
  const src = (await db.query(`select prosrc from pg_proc where proname = '${fn}' and pronamespace = 'public'::regnamespace`)).rows[0].prosrc;
  check(`MSG-11: ${fn} has no em dash in its words`, !src.replace(/--[^\n]*/g, "").includes("—"));
}

const q = async (sql) => (await db.query(sql)).rows;
const reset = () => db.exec("TRUNCATE public.jobs, public.applications, public.group_job_helpers, public.backout_notices, public.notifications, public.emails, public.payout_transfers, public.crew_cancellation_fee_shares, public.job_cancel_id_waivers, public.dispute_settlement_claims, public.id_outstanding");
const chicago = "(now() AT TIME ZONE 'America/Chicago')";
const J = id(100);
async function offerRunsOut({ pay = "held", start = "3 days" } = {}) {
  await reset();
  await db.exec(`SELECT set_config('request.uid', '', false);
    INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, date_needed, start_time)
    VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'accepted', '${pay}', (${chicago} + interval '${start}')::date, (${chicago} + interval '${start}')::time);
    UPDATE public.jobs SET status = 'open', helper_id = NULL WHERE id = '${J}';`);
  return (await q(`select * from public.emails where user_id = '${POSTER}'`));
}

// MSG-01
let e = await offerRunsOut();
check("MSG-01: an open job still reads as before", e.length === 1 && e[0].message === `Your offer for "Mow the yard" expired without an answer. It's open to everyone again.`, JSON.stringify(e));
e = await offerRunsOut({ pay: "failed" });
check("MSG-01: a failed payment says pay again, never open to everyone", e.length === 1 && /Open the job to pay again\.$/.test(e[0].message) && !/open to everyone/.test(e[0].message), JSON.stringify(e));
e = await offerRunsOut({ start: "5 minutes" });
check("MSG-01: too late to hire again says pick a new date", e.length === 1 && /Pick a new date to keep it\.$/.test(e[0].message) && !/open to everyone/.test(e[0].message), JSON.stringify(e));
// The repeat push, 45 minutes later, reads the job again.
await offerRunsOut({ start: "5 hours", pay: "failed" });
await db.exec(`UPDATE public.backout_notices SET created_at = now() - interval '45 minutes'; TRUNCATE public.notifications; SELECT public.sweep_backout_notice_reminders();`);
let n = await q("select title, message from public.notifications");
check("MSG-01: the 2-hourly repeat says pay again too", n.length === 1 && /pay again/.test(n[0].message), JSON.stringify(n));
// decline_job_offer's bell notice: the words match the email, and the title still texts as a job update.
for (const [label, pay, start, want] of [["paid", "held", "4 days", /open to everyone again/], ["unpaid", "failed", "4 days", /pay again/], ["late", "held", "5 minutes", /Pick a new date/]]) {
  await reset();
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, date_needed, start_time)
    VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'accepted', '${pay}', (${chicago} + interval '${start}')::date, (${chicago} + interval '${start}')::time);
    INSERT INTO public.applications VALUES ('${id(200)}', '${J}', '${HELPR}', 'accepted'); SELECT set_config('request.uid', '${HELPR}', false); SELECT public.decline_job_offer('${id(200)}');`);
  n = await q(`select title, message, public.sms_kind_for(type, title, '${J}') kind from public.notifications where user_id = '${POSTER}'`);
  e = await q(`select message from public.emails where user_id = '${POSTER}'`);
  check(`MSG-01: a declined offer on a job that is ${label}: bell and email agree`, n.length === 1 && want.test(n[0].message) && e.length === 1 && want.test(e[0].message), JSON.stringify({ n, e }));
  check(`MSG-01: ... and it still texts as a job update`, n[0]?.kind === "job_update", JSON.stringify(n));
}
// respond_to_direct_offer's bell notice had the same line.
for (const [start, want] of [["4 days", /open to everyone again/], ["5 minutes", /Pick a new date/]]) {
  await reset();
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, offered_to_helper_id, direct_offer_status, status, payment_status, date_needed, start_time)
    VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'pending', 'open', 'escrow', (${chicago} + interval '${start}')::date, (${chicago} + interval '${start}')::time);
    SELECT set_config('request.uid', '${HELPR}', false); SELECT public.respond_to_direct_offer('${J}', false);`);
  n = await q(`select message from public.notifications where user_id = '${POSTER}'`);
  e = await q(`select message from public.emails where user_id = '${POSTER}'`);
  check(`MSG-01: a declined direct offer, start in ${start}: bell and email agree`, n.length === 1 && want.test(n[0].message) && e.length === 1 && want.test(e[0].message), JSON.stringify({ n, e }));
}

// MSG-06
for (const [label, start, wantPaid] of [["a paid late cancel", "5 hours", true], ["an early cancel", "4 days", false]]) {
  await reset();
  await db.exec(`SELECT set_config('request.uid', '${POSTER}', false), set_config('app.cancel_notice_emailed', '', false);
    INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, helper_confirmed_at, date_needed, start_time)
    VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'accepted', 'escrow', now(), (${chicago} + interval '${start}')::date, (${chicago} + interval '${start}')::time);
    SELECT public.poster_cancel_job('${J}');`);
  e = await q(`select * from public.emails where user_id = '${HELPR}'`);
  n = await q(`select title, message from public.notifications where user_id = '${HELPR}'`);
  check(`MSG-06: ${label} is one email with "Don't go."`, e.length === 1 && /Don't go\./.test(e[0].message), JSON.stringify(e));
  check(`MSG-06: ${label} follows Changes to my jobs and ${wantPaid ? "says the pay" : "says there is none"}`, e[0]?.type === "job_updates" && (wantPaid ? /about \$18\.00/ : /no payment/).test(e[0]?.message ?? ""), JSON.stringify(e));
  check(`MSG-06: ${label}: one bell notice and the banner`, n.length === 1 && (await q("select 1 from public.backout_notices")).length === 1);
}
// A crew: HELPR confirmed, ID check outstanding. H2 confirmed. H3 never confirmed, ID check outstanding.
await reset();
await db.exec(`SELECT set_config('request.uid', '${POSTER}', false), set_config('app.cancel_notice_emailed', '', false);
  INSERT INTO public.id_outstanding VALUES ('${HELPR}'), ('${H3}');
  INSERT INTO public.jobs (id, title, customer_id, status, payment_status, is_group_job, helpers_needed, budget, date_needed, start_time)
  VALUES ('${J}', 'Move', '${POSTER}', 'accepted', 'escrow', true, 3, 120, (${chicago} + interval '5 hours')::date, (${chicago} + interval '5 hours')::time);
  INSERT INTO public.group_job_helpers (job_id, helper_id, share_cents, helper_confirmed_at) VALUES ('${J}', '${HELPR}', 4000, now()), ('${J}', '${H2}', 4000, now()), ('${J}', '${H3}', 4000, NULL);
  SELECT public.poster_cancel_job('${J}');`);
const crew = async (u) => (await q(`select message from public.emails where user_id = '${u}'`)).map((x) => x.message);
let c = await crew(HELPR);
check("MSG-06: a confirmed crew member with an ID check outstanding gets one email, true, with \"Don't go.\"", c.length === 1
  && c[0] === `"Move" was cancelled by the person who posted it before your ID was verified, so there is no payment for it. Don't go.`, JSON.stringify(c));
c = await crew(H2);
check("MSG-06: a confirmed crew member who is paid gets one email with \"Don't go.\" and the pay", c.length === 1 && /Don't go\. You'll receive about \$/.test(c[0]), JSON.stringify(c));
c = await crew(H3);
check("MSG-06: a member who never confirmed is told so", c.length === 1 && /before you confirmed your spot/.test(c[0]), JSON.stringify(c));

// A cancel that does not announce itself (support) keeps the back-out email.
await reset();
await db.exec(`SELECT set_config('request.uid', '', false);
  INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, helper_confirmed_at, date_needed) VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'accepted', 'escrow', now(), current_date + 4);
  UPDATE public.jobs SET status = 'cancelled', cancelled_by = '${H3}' WHERE id = '${J}';`);
e = await q(`select via, message from public.emails where user_id = '${HELPR}'`);
check("MSG-06, MSG-09: a support cancel still emails once, from the back-out", e.length === 1 && e[0].via === "backout" && /Don't go\./.test(e[0].message), JSON.stringify(e));
n = await q(`select title from public.notifications where user_id = '${HELPR}'`);
check("MSG-09: and the database alone writes the one bell notice", n.length === 1 && n[0].title === "Job cancelled", JSON.stringify(n));

// MSG-04, MSG-05, MSG-13: one email per notice, on its own switch.
const EMAILED = [
  ["payment", "Payment failed", "payment"], ["warning", "Payment failed", "warning"], ["payment", "Your bank payment failed", "payment"],
  ["payment", "Bank payment failed, job cancelled", "payment"], ["payment", "A refund didn't go through", "payment"],
  ["warning", "Payout account needs attention", "warning"], ["warning", "Your payout didn't go through", "warning"],
  ["financial_alerts", "Your card hold didn't go through", "financial_alerts"], ["financial_alerts", "Confirm your card", "financial_alerts"],
  ["financial_alerts", "Confirm your card to keep your job listed", "financial_alerts"], ["job_updates", "We couldn't charge for your next visit", "job_updates"],
  ["job_updates", "Tap to pay for your next visit", "job_updates"], ["job_updates", "Job payment failed", "job_updates"],
  ["info", "Dispute decided", "job_updates"], ["warning", "Our team will decide this dispute", "job_updates"], ["payment", "Our team will decide this dispute", "payment"],
  ["info", "Dispute resolved", "job_updates"], ["payment", "Dispute resolved: payment released", "payment"], ["payment", "Dispute settled: your share was sent", "payment"],
  ["payment", "Settled as agreed: your gift is back", "payment"], ["payment", "Dispute settled", "payment"],
  ["warning", "Account suspended for 7 days", "warning"], ["system_alert", "Account suspended for 30 days", "system_alert"], ["warning", "⛔ Account restricted for 7 days", "warning"],
];
for (const [type, title, want] of EMAILED) {
  await db.exec("TRUNCATE public.notifications, public.emails");
  await db.query("INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ($1, $2, 'm', $3, '/profile')", [POSTER, title, type]);
  e = await q("select type from public.emails");
  check(`emailed: ${type} "${title}"`, e.length === 1 && e[0].type === want, JSON.stringify(e));
}
for (const [type, title, link] of [["financial_alerts", "We couldn't send your payout", "/profile"], ["financial_alerts", "Payout account required", "/profile"], ["admin_alert", "Dispute escalated", "/admin?view=disputes"],
  ["financial_alerts", "Your card is saved", "/jobs/1"], ["warning", "Final warning", "/profile"], ["system_alert", "Auto-restricted (7d): Pat", "/admin?view=people"]]) {
  await db.exec("TRUNCATE public.notifications, public.emails");
  await db.query("INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ($1, $2, 'm', $3, $4)", [POSTER, title, type, link]);
  check(`not emailed here: ${type} "${title}"`, (await q("select 1 from public.emails")).length === 0);
}

// MSG-05: a decision is emailed only when no settlement notice will say how it went. rpc_decide_dispute writes its rows
// without job_id (the link names the job); rpc_decide_crew_dispute writes job_id.
for (const [what, group, pay, withJob, want] of [
  ["one Helpr, payment held", false, "escrow", false, 0], ["one Helpr, payment on its way", false, "payout_pending", false, 0],
  ["one Helpr, no payment on the job", false, "unpaid", false, 2],
  ["one Helpr, already refunded", false, "refunded", false, 2], ["one Helpr, already paid out", false, "released", false, 2], ["one Helpr, charged back", false, "chargeback", false, 2], ["a crew", true, "payout_pending", true, 2],
]) {
  await reset();
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, is_group_job, date_needed)
    VALUES ('${J}', 'Mow the yard', '${POSTER}', ${group ? "NULL" : `'${HELPR}'`}, 'completed', '${pay}', ${group}, current_date);
    INSERT INTO public.notifications (user_id, type, title, message, link, job_id) VALUES
      ('${POSTER}', 'info', 'Dispute decided', 'A decision has been made.', '/posts?job=${J}', ${withJob ? `'${J}'` : "NULL"}),
      ('${HELPR}', 'info', 'Dispute decided', 'A decision has been made.', '/jobs?job=${J}', ${withJob ? `'${J}'` : "NULL"});`);
  e = await q("select user_id from public.emails");
  check(`MSG-05: "Dispute decided", ${what}: ${want} emails, and both bell notices stay`,
    e.length === want && (await q("select 1 from public.notifications")).length === 2, JSON.stringify(e));
}
// Decide and settle in one tap: one email to each person.
await reset();
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, date_needed) VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'completed', 'escrow', current_date);
  INSERT INTO public.notifications (user_id, type, title, message, link) VALUES ('${POSTER}', 'info', 'Dispute decided', 'm', '/posts?job=${J}'), ('${HELPR}', 'info', 'Dispute decided', 'm', '/jobs?job=${J}');
  INSERT INTO public.notifications (user_id, job_id, type, title, message, link) VALUES ('${POSTER}', '${J}', 'payment', 'Dispute settled', 'm', '/jobs/${J}?case=1'),
    ('${HELPR}', '${J}', 'payment', 'Dispute settled: your share was sent', 'm', '/jobs/${J}?case=1');`);
e = await q("select user_id, title from public.emails order by user_id");
check("MSG-05: decided and settled in one tap is one email each", e.length === 2 && e.every((x) => x.title.startsWith("Dispute settled")), JSON.stringify(e));

// MSG-05: a dispute that pays one Helpr is one email. The flip to released (the settling function's, or transfer.created's
// just before it) happens while the settlement holds its claim; then the settling function writes its own notice.
for (const [action, flip, title] of [
  ["release", "status = 'completed', payment_status = 'released', dispute_status = 'resolved'", "Dispute resolved: payment released"],
  ["release", "payment_status = 'released'", "Dispute resolved: payment released"],
  ["split", "payment_status = 'released'", "Dispute settled: your share was sent"],
  ["split", "payment_status = 'released'", "Settled as agreed: your share was sent"],
]) {
  await reset();
  await db.exec(`SELECT set_config('request.uid', '', false);
    INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, date_needed) VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', '${action === "split" ? "completed" : "disputed"}', 'escrow', current_date);
    INSERT INTO public.payout_transfers (job_id, helper_id, amount_cents, status) VALUES ('${J}', '${HELPR}', 3000, 'paid');
    INSERT INTO public.dispute_settlement_claims VALUES ('${J}', '${action}', now());
    UPDATE public.jobs SET ${flip} WHERE id = '${J}';
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link) VALUES ('${HELPR}', '${J}', '${title}', 'Your share, $30, is on its way.', 'payment', '/jobs/${J}');`);
  e = await q(`select title from public.emails where user_id = '${HELPR}'`);
  check(`MSG-05: "${title}" (${flip.length > 40 ? "own flip" : "payment flip"}) is the one email about that money`, e.length === 1 && e[0].title === title, JSON.stringify(e));
}
// An ordinary payout, and one queued by the 72-hour sweep, still say it: nothing else does.
for (const action of [null, "sweep"]) {
  await reset();
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, status, payment_status, date_needed) VALUES ('${J}', 'Mow the yard', '${POSTER}', '${HELPR}', 'completed', 'payout_pending', current_date);
    ${action ? `INSERT INTO public.dispute_settlement_claims VALUES ('${J}', '${action}', NULL);` : ""}
    UPDATE public.jobs SET payment_status = 'released' WHERE id = '${J}';`);
  e = await q(`select title from public.emails where user_id = '${HELPR}'`);
  check(`MSG-05: ${action ?? "no"} settlement claim: "Payout released" is still written and emailed`, e.length === 1 && e[0].title === "Payout released", JSON.stringify(e));
}

// MSG-10
for (const [type, title, want] of [["payment", "Payment failed", "payment_problem"], ["warning", "Payment failed", "payment_problem"], ["payment", "Your bank payment failed", "payment_problem"],
  ["warning", "Your payout didn't go through", "money_problem"], ["job_updates", "Job payment failed", "money_problem"], ["payment", "Job cancelled: you're paid for your time", "job_cancelled"]]) {
  const got = (await db.query("select public.sms_kind_for($1, $2, $3) k", [type, title, J])).rows[0].k;
  check(`MSG-10: ${type} "${title}" texts as ${want}`, got === want, String(got));
}
check("MSG-10: the new kind follows the Money texts switch", (await q("select public.sms_category_of('payment_problem') c"))[0].c === "money");

// MSG-07
await db.exec(`TRUNCATE public.notifications;
  INSERT INTO public.declutter_items VALUES ('${id(301)}', 'Lamp');
  INSERT INTO public.declutter_offers (id, buyer_id, seller_id, item_id, awaiting, amount_cents, status, respond_by) VALUES ('${id(302)}', '${POSTER}', '${HELPR}', '${id(301)}', 'seller', 1000, 'open', now() + interval '11 hours');
  INSERT INTO public.declutter_bundle_requests (id, buyer_id, seller_id, status, respond_by) VALUES ('${id(303)}', '${POSTER}', '${HELPR}', 'open', now() + interval '11 hours');
  INSERT INTO public.declutter_bundle_request_items VALUES ('${id(303)}', '${id(301)}');
  SELECT public.declutter_answer_reminders();`);
n = await q("select message from public.notifications");
check("MSG-07: the bundle is reminded here, the cash offer is not", n.length === 1 && /bundle request/.test(n[0].message), JSON.stringify(n));

// MON-05: three members. One was paid early and told, one's share was refunded, the last is paid by the run that flips the job.
await reset();
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, status, payment_status, is_group_job, date_needed) VALUES ('${J}', 'Move boxes', '${POSTER}', 'completed', 'payout_pending', true, current_date);
  INSERT INTO public.group_job_helpers (job_id, helper_id) VALUES ('${J}', '${HELPR}'), ('${J}', '${H2}'), ('${J}', '${H3}');
  INSERT INTO public.payout_transfers (job_id, helper_id, amount_cents, status) VALUES ('${J}', '${HELPR}', 3000, 'paid');
  INSERT INTO public.notifications (user_id, job_id, title, message, type) VALUES ('${HELPR}', '${J}', 'Payout sent', '$30 for "Move boxes" is on its way to your bank.', 'financial_alerts');
  INSERT INTO public.payout_transfers (job_id, helper_id, amount_cents, status) VALUES ('${J}', '${H3}', 3000, 'paid');
  UPDATE public.jobs SET payment_status = 'released' WHERE id = '${J}';`);
n = await q("select user_id, title from public.notifications order by created_at");
check("MON-05: the member paid early is told once", n.filter((x) => x.user_id === HELPR).length === 1, JSON.stringify(n));
check("MON-05: a member with no payout is not told pay is coming", !n.some((x) => x.user_id === H2), JSON.stringify(n));
check("MON-05: the last member paid hears it", n.filter((x) => x.user_id === H3 && x.title === "Payout released").length === 1, JSON.stringify(n));
check("MON-05: each paid member gets one email", (await q("select user_id from public.emails")).length === 2, JSON.stringify(await q("select user_id, title from public.emails")));

console.log(failures ? `${failures} FAILED, ${passes} passed` : `ALL PASS (${passes})`);
process.exit(failures ? 1 : 0);
