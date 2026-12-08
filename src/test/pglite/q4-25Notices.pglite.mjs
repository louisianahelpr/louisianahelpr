#!/usr/bin/env node
/**
 * PGlite proof for 20261208010500_q4_25_notices_say_what_happened.sql (fix queue 1203, packet Q4-25).
 *
 *   node src/test/pglite/q4-25Notices.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q4-25Notices.pglite.mjs  # RED: the newest earlier bodies
 *
 * V-278: message_violation_ladder's first rung says what it looked like and counts itself, with no em dash; the
 *   second and third rungs still escalate (the REAL apply_consequence_ladder, newest definition, runs underneath).
 * FTU-0545: report_helper_no_show's warning says who reported it, what it means and how to answer it.
 * V-284: declutter_save_card's notice names the card, and the same card saved again (same pm_ id, or same brand and
 *   last 4 under a new pm_ id) sends no second notice.
 * pglite from ~/.lh-pglite (not a dependency, CLAUDE.md).
 */
import { PGlite, readMigration, newestFunctionSql } from "./seriesWorld.mjs";

const MIG = "20261208010500_q4_25_notices_say_what_happened.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const before = MIG.slice(0, 14);
const sql = skip
  ? ["message_violation_ladder", "report_helper_no_show", "declutter_save_card"].map((n) => newestFunctionSql(n, before).sql).join("\n")
  : readMigration(MIG);
if (skip) console.log("NEW_MIGRATION=skip: the newest earlier bodies (expect FAILs)");

let fail = 0;
const ok = (cond, label, detail = "") => {
  if (!cond) fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const P = "11111111-1111-1111-1111-111111111111"; // poster
const H = "22222222-2222-2222-2222-222222222222"; // Helpr
const B = "33333333-3333-3333-3333-333333333333"; // Declutter buyer
const J = "00000000-0000-4000-a000-000000000001";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
INSERT INTO auth.users VALUES ('${B}', 'b@x.test');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, ban_status text, auto_suspended_until timestamptz, full_name text, email text);
INSERT INTO public.profiles (user_id) VALUES ('${P}'), ('${H}');
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.user_bans (user_id uuid, ban_type text, reason text, banned_by uuid);
CREATE TABLE public.user_violations (id serial PRIMARY KEY, user_id uuid, violation_type text, description text, job_id uuid,
  action_taken text, reported_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid, read boolean);
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, payment_status text,
  date_needed date, start_time time, status text, parent_job_id uuid,
  helper_confirmed_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_completed_at timestamptz, helper_arrival_near_miss_at timestamptz,
  response_deadline timestamptz, helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz,
  dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz, no_show_reported_at timestamptz);
CREATE TABLE public.job_tracking (job_id uuid, helper_id uuid, status text);
CREATE TABLE public.job_continue_days (job_id uuid, status text);
CREATE TABLE public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE FUNCTION public.series_release_dates(a uuid, b uuid, c date[], d text, e text, f uuid) RETURNS date[] LANGUAGE sql AS $$ SELECT ARRAY[]::date[] $$;
CREATE TABLE public.declutter_buyer_cards (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL CHECK (stripe_customer_id ~ '^cus_'),
  payment_method_id text NOT NULL CHECK (payment_method_id ~ '^pm_'),
  brand text, last4 text, card_mode text, saved_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message) VALUES (p_user, p_title, p_body) $$;
`);
// The real chain under the functions under test (read from their newest migrations, not retyped).
await db.exec(readMigration("20261018090700_one_wallet_stripe_customers.sql"));
await db.exec(newestFunctionSql("apply_consequence_ladder").sql);
await db.exec(newestFunctionSql("job_work_started").sql);
const times = skip ? 1 : 3;
for (let i = 1; i <= times; i++) await db.exec(sql);
ok(true, `applied ${times}x`);

const asUser = async (uid, q) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
  try { return { ok: true, rows: (await db.query(q)).rows }; } catch (e) { return { ok: false, err: String(e.message ?? e) }; }
};
const notices = async (uid) => (await db.query(`SELECT title, message FROM public.notifications WHERE user_id = '${uid}' ORDER BY ctid`)).rows;

// ── V-278: the off-platform ladder (saved = hidden from the other person) ──
for (let i = 1; i <= 3; i++) await asUser(H, `SELECT public.message_violation_ladder('Off-platform contact attempt', 'call me ${i}', true)`);
const flagged = await notices(H);
ok(flagged.length === 3, "three flagged messages, three notices", JSON.stringify(flagged.map((n) => n.title)));
ok(flagged[0]?.title === "We hid your message", "V-278 the first notice says what happened", flagged[0]?.title);
ok(/^Your message was hidden from the other person because it looked like a phone number, email or a plan to pay outside Louisiana Helpr/.test(flagged[0]?.message ?? ""), "V-278 it says what it looked like", flagged[0]?.message);
ok(/This is your first warning\. A second one is your final warning\.$/.test(flagged[0]?.message ?? ""), "V-278 it counts the warning", flagged[0]?.message);
ok(!flagged.some((n) => /—/.test(n.title + n.message)), "V-278 no em dash in any rung", JSON.stringify(flagged));
ok(flagged[1]?.title === "Final warning" && flagged[2]?.title === "Account restricted for 7 days", "the ladder still escalates (rungs unchanged)", JSON.stringify(flagged.map((n) => n.title)));
ok((await db.query(`SELECT ban_status FROM public.profiles WHERE user_id = '${H}'`)).rows[0].ban_status === "temp_banned", "the third flag still restricts the account");
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.user_violations; UPDATE public.profiles SET ban_status = NULL, auto_suspended_until = NULL;`);
await asUser(H, `SELECT public.message_violation_ladder('Off-platform contact attempt', 'my number', false)`);
const blocked = (await notices(H))[0];
ok(blocked?.title === "Your message wasn't sent" && /^Your message was blocked because it looked like a phone number/.test(blocked?.message ?? ""),
  "V-278 a refused send says it wasn't sent, and why", JSON.stringify(blocked));
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.user_violations; UPDATE public.profiles SET ban_status = NULL;`);

// ── FTU-0545: the no-show warning ──
const { d, tm } = (await db.query(`SELECT to_char(now() AT TIME ZONE 'America/Chicago' - interval '1 hour', 'YYYY-MM-DD') AS d,
  to_char(now() AT TIME ZONE 'America/Chicago' - interval '1 hour', 'HH24:MI:SS') AS tm`)).rows[0];
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, payment_status, date_needed, start_time, status, helper_confirmed_at)
  VALUES ('${J}', 'Mow two lawns', '${P}', '${H}', 'escrow', '${d}', '${tm}', 'in_progress', now() - interval '1 day')`);
await db.exec(`INSERT INTO public.applications VALUES ('${J}', '${H}', 'accepted', NULL)`);
const r = await asUser(P, `SELECT public.report_helper_no_show('${J}')`);
ok(r.ok, "the poster's no-show report goes through", r.err);
const ns = (await notices(H))[0];
ok(ns?.message === 'The person who posted the job reported that you didn\'t show up for "Mow two lawns". This is a final warning on your account. A second no-show report from a different person who posted a job restricts your account for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.',
  "FTU-0545 the warning says who, what it means and how to answer", ns?.message);
ok(ns?.title === "⚠️ No-show warning", "the title is unchanged", ns?.title);
ok((await db.query(`SELECT status FROM public.jobs WHERE id = '${J}'`)).rows[0].status === "open", "unchanged: the job reopens");

// ── V-284: Card saved ──
await db.exec(`SET ROLE service_role`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1', 'visa', '4242', 'test')`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1', 'visa', '4242', 'test')`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1', 'visa', '4242', 'test')`);
await db.exec(`RESET ROLE`);
let cards = await notices(B);
ok(cards.length === 1, "V-284 the same card saved three times sends one notice", String(cards.length));
ok(cards[0]?.message === "We saved your Visa ending in 4242 so your next Declutter buy is quicker. It's only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.",
  "V-284 the notice names the card", cards[0]?.message);
// Stripe makes a new pm_ id each time the same card is typed into a new Checkout: same brand + last 4 is the same card.
await db.exec(`SET ROLE service_role`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1b', 'visa', '4242', 'test')`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1c', 'Visa', '4242', 'test')`);
await db.exec(`RESET ROLE`);
cards = await notices(B);
ok(cards.length === 1, "V-284 the same Visa 4242 under new pm_ ids sends no second notice", JSON.stringify(cards.map((c) => c.message.slice(0, 40))));
ok((await db.query(`SELECT payment_method_id FROM public.declutter_buyer_cards WHERE user_id = '${B}'`)).rows[0]?.payment_method_id === "pm_1c", "unchanged: the newest pm_ id is still stored");
await db.exec(`SET ROLE service_role`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_1d', 'mastercard', '4242', 'test')`);
await db.exec(`RESET ROLE`);
cards = await notices(B);
ok(cards.length === 2 && cards[1]?.message.startsWith("We saved your Mastercard ending in 4242 so"), "same last 4, different brand: a new notice", JSON.stringify(cards[1]));
await db.exec(`SET ROLE service_role`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_2', 'amex', '0005', 'test')`);
await db.query(`SELECT public.declutter_save_card('${B}', 'cus_TESTb1', 'pm_3', NULL, NULL, 'test')`);
await db.exec(`RESET ROLE`);
cards = await notices(B);
ok(cards.length === 4 && cards[2]?.message.startsWith("We saved your American Express ending in 0005 so"), "a different card is a new notice, named", JSON.stringify(cards[2]));
ok(cards[3]?.message.startsWith("We saved this card so your next Declutter buy is quicker."), "no last 4: the plain notice", cards[3]?.message);
ok((await db.query(`SELECT payment_method_id FROM public.declutter_buyer_cards WHERE user_id = '${B}'`)).rows[0]?.payment_method_id === "pm_3", "unchanged: the newest card is stored");
ok((await db.query(`SELECT stripe_customer_id FROM public.stripe_customers WHERE user_id = '${B}' AND wallet_mode = 'test'`)).rows[0]?.stripe_customer_id === "cus_TESTb1", "unchanged: the wallet claim");

console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
