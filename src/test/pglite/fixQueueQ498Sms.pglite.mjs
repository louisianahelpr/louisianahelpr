#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-98: 20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql.
 *   DEC-456: the checkout reminders (filed as 'declutter_sales' by declutter_notice_type) reach the SMS trigger and are
 *            needs-you texts; other declutter_sales notices are never texted; a cart paid while the text waited is
 *            dropped as step_done.
 *   DEC-457: a Declutter needs-you text's claim carries '/declutter?tab=buying|selling', never the notice's own link text.
 *
 *   node src/test/pglite/fixQueueQ498Sms.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ498Sms.pglite.mjs  # RED
 *
 * World: fixQueueQ446Sms.pglite.mjs's (the SMS migration, stub Declutter tables, the reminder chain through Q4-46),
 * plus buyer_id/status/checkout_by on the stub cart and a stub job_reminder_kind. pglite from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const SMS = new URL("../../../supabase/migrations/20261021193738_sms_alerts.sql", import.meta.url).pathname;
const BASE = new URL("../../../supabase/migrations/20261102002011_needs_you_deadline_reminders.sql", import.meta.url).pathname;
const STEP_DONE = new URL("../../../supabase/migrations/20261102034632_sms_needs_you_step_done.sql", import.meta.url).pathname;
const M = (f) => new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname;
const CHAIN = ["20261112075428_shops_accept_reminders.sql", "20261206172242_shops_accept_reminder_texts.sql",
  "20261206193852_shops_order_reminders_before_quiet_hours.sql"].map(M);
CHAIN.push(M("20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql"));
const NEW = process.env.MIGRATION_PATH ?? M("20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const A = "11111111-1111-1111-1111-111111111111"; // seller, admin, opted in to texts
const B = "22222222-2222-2222-2222-222222222222"; // buyer, never opts in
const S = "33333333-3333-3333-3333-333333333333"; // seed admin
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true),'')::uuid $$;
CREATE SCHEMA net; CREATE TABLE net.calls (id serial, url text, body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer DEFAULT 5000) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls(url, body) VALUES (url, body) RETURNING id::bigint $$;
CREATE TYPE public.app_role AS ENUM ('admin','user');
CREATE TABLE public.user_roles (user_id uuid, role app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id=_user_id AND role=_role) $$;
CREATE TABLE public.test_accounts (user_id uuid, enrolled_at timestamptz, note text);
CREATE TABLE public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid, is_seed boolean default false, phone text,
  ban_status text default 'active', auto_suspended_until timestamptz);
CREATE TABLE public.banned_stub (user_id uuid primary key);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.banned_stub WHERE user_id = auth.uid()) $$;
CREATE TABLE public.feature_switches (key text primary key, audience text, description text, created_at timestamptz default now(), updated_at timestamptz default now());
CREATE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE((SELECT CASE s.audience WHEN 'everyone' THEN true WHEN 'testers' THEN COALESCE(public.has_role(p_user_id, 'admin'::app_role), false) OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p_user_id) ELSE false END FROM public.feature_switches s WHERE s.key = p_key AND p_user_id IS NOT NULL), false); $function$;
CREATE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $$ SELECT 'https://x.supabase.co' $$;
CREATE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $$ SELECT 'k' $$;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null, message text not null, type text not null, read boolean not null default false, link text, created_at timestamptz not null default now(), job_id uuid, declutter_ref uuid);
CREATE TABLE public.notification_preferences (id uuid default gen_random_uuid(), user_id uuid unique, messages boolean default true, job_matches boolean default true, work_status boolean default true, job_updates boolean default true, new_offers boolean default true, job_applications boolean default true, system_alerts boolean default true, payments boolean default true, financial_alerts boolean default true, declutter_offers boolean default true, declutter_refunds boolean default true, declutter_pickups boolean default true, declutter_sales boolean default true, quiet_start time, quiet_end time);
CREATE TABLE public.error_logs (id serial, severity text, message text, url text, tags jsonb, context jsonb);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text);
INSERT INTO notification_type_pref_map VALUES ('message','messages'),('job_match','job_matches'),('info','work_status'),('success','work_status'),('work_status','work_status'),('job_updates','job_updates'),('job_update','job_updates'),('expired','job_updates'),('new_offers','new_offers'),('application','job_applications'),('warning','system_alerts'),('payment','payments'),('financial_alerts','financial_alerts'),('declutter_offers','declutter_offers'),('declutter_refunds','declutter_refunds'),('declutter_pickups','declutter_pickups'),('declutter_sales','declutter_sales');
INSERT INTO auth.users VALUES ('${A}'),('${B}'),('${S}');
INSERT INTO user_roles VALUES ('${A}','admin'),('${S}','admin');
INSERT INTO profiles(user_id,is_seed) VALUES ('${A}',false),('${B}',false),('${S}',true);
INSERT INTO test_accounts(user_id) VALUES ('${S}');
`);

const q = async (s, p = []) => (await db.query(s, p)).rows;
const one = async (s, p = []) => Object.values((await q(s, p))[0] ?? {})[0];
const as = async (uid, s, p = []) => { await db.exec(`SET request.uid='${uid ?? ""}'`); try { return await q(s, p); } finally { await db.exec(`RESET request.uid`); } };
const results = [];
const check = (name, ok, detail) => { results.push([name, ok]); console.log(ok ? "PASS" : "FAIL", name, detail ?? ""); };

await db.exec(readFileSync(SMS, "utf8"));
await db.exec(`update feature_switches set audience='testers' where key='sms_alerts'`);
await as(A, `select set_sms_consent(true,'(225) 555-0123')`);
const cc = (await q(`select sms_claim_confirmation($1,true) r`, [A]))[0].r;
check("setup: A is opted in to texts", (await one(`select sms_inbound_keyword('+12255550123','start',$1)`, [cc.code])) === 1);

// Stub Declutter world: only the columns the sweep and the claim read.
await db.exec(`
CREATE TABLE public.cron_defects_seen (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text, p_ctx jsonb) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.cron_defects_seen VALUES (p_fn, p_ref, p_msg) $$;
CREATE TABLE public.declutter_items (id uuid primary key default gen_random_uuid(), title text);
CREATE TABLE public.declutter_offers (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
  status text, awaiting text, respond_by timestamptz, is_seed boolean default false);
CREATE TABLE public.declutter_orders (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, status text,
  handover text, is_seed boolean default false);
CREATE TABLE public.declutter_cart_items (id uuid primary key default gen_random_uuid(), order_id uuid, item_id uuid, created_at timestamptz default now(),
  buyer_id uuid, status text, checkout_by timestamptz);
-- 20261209214118's job reminder classifier: no Declutter title is a job reminder.
CREATE FUNCTION public.job_reminder_kind(p_type text, p_title text, p_message text)
RETURNS TABLE(kind text, always_on boolean, pref_column text) LANGUAGE sql STABLE AS $$ SELECT NULL::text, NULL::boolean, NULL::text WHERE false $$;
CREATE TABLE public.declutter_refund_requests (id uuid primary key default gen_random_uuid(), order_id uuid, status text,
  answer_by timestamptz, offer_answer_by timestamptz, is_seed boolean default false, return_way text, return_by timestamptz,
  return_day date, return_at timestamptz, return_address text, return_dropped_off_at timestamptz, returned_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid primary key, no_show_reported_at timestamptz, no_show_answer_by timestamptz);
CREATE TABLE public.declutter_problems (id uuid primary key default gen_random_uuid(), order_id uuid, status text);
CREATE FUNCTION public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (p_user, p_type, p_title, p_message, p_link);
END $$;
CREATE FUNCTION public.declutter_notice_ref(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notice_about(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_retire_ref_notices() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TABLE public.shops (id uuid primary key default gen_random_uuid(), name text);
CREATE TABLE public.shop_orders (id uuid primary key default gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text, accept_by timestamptz, is_seed boolean default false);
CREATE FUNCTION public.declutter_book_by_reminder_sweep(p_now timestamptz DEFAULT now()) RETURNS integer LANGUAGE sql AS $$ SELECT 7 $$;
`);
await db.exec(readFileSync(new URL("../../../supabase/migrations/20261030071818_declutter_returns.sql", import.meta.url).pathname, "utf8")
  .match(/CREATE OR REPLACE FUNCTION public\.declutter_return_backstop_at[\s\S]*?\n\$fn\$;/)[0]);
await db.exec(readFileSync(BASE, "utf8"));
await db.exec(readFileSync(STEP_DONE, "utf8"));
for (const f of CHAIN) await db.exec(readFileSync(f, "utf8"));
if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

const T = "2030-11-12T18:00:00Z"; // Louisiana noon
const at = (h) => new Date(new Date(T).getTime() + h * 3600e3).toISOString();
const notice = async (type, title, link) => (await q(`insert into notifications(user_id,type,title,message,link,created_at) values ($1,$2,$3,'m',$4,$5::timestamptz) returning id`, [A, type, title, link, at(0)]))[0].id;
const smsFor = async (nid) => q(`select kind, status, reason from sms_messages where notification_id=$1`, [nid]);
const claimed = [];
const claim = async () => {
  await q(`update sms_messages set due_at=$1::timestamptz where status='pending'`, [at(3 / 60)]);
  for (const r of await q(`select sms_claim_due(25, true, $1::timestamptz) j`, [at(4 / 60)])) claimed.push(r.j);
};
const line = async (status, h) => (await q(`insert into declutter_cart_items(buyer_id,status,checkout_by) values ($1,$2,$3::timestamptz) returning id`, [A, status, at(h)]))[0].id;

// sms_kind_for: the stored type of the checkout reminders.
check("DEC-456 kind: declutter_sales 'Check out within 24 hours' is a needs-you text", (await one(`select sms_kind_for('declutter_sales','Check out within 24 hours',null)`)) === "needs_you");
check("DEC-456 kind: declutter_sales '2 hours left to choose a pickup' is a needs-you text", (await one(`select sms_kind_for('declutter_sales','2 hours left to choose a pickup',null)`)) === "needs_you");
check("DEC-456 kind: any other declutter_sales title is never texted", (await one(`select sms_kind_for('declutter_sales','Buyer paid',null)`)) === null);

// C1: a live cart line and the 2-hour reminder: exactly one needs-you text, queued, opening Buying.
const L1 = await line("in_cart", 1.5);
const N1 = await notice("declutter_sales", "2 hours left to check out", "/declutter?tab=buying");
const s1 = await smsFor(N1);
check("DEC-456 C1: the opted-in buyer's 2-hour reminder gives exactly one needs_you text row", s1.length === 1 && s1[0].kind === "needs_you", JSON.stringify(s1));
await claim();
const s1b = await smsFor(N1);
check("DEC-456 C1: the text goes while the line still waits", s1b[0]?.status === "queued", JSON.stringify(s1b));
const c1 = claimed.find((j) => j.sms_id && s1.length && j.kind === "needs_you");
check("DEC-457 C1: the claim links the Buying tab, not Browse", c1?.link === "/declutter?tab=buying", JSON.stringify(c1));

// C2: 'Buyer paid' (a declutter_sales notice that is not a step): no text row.
const N2 = await notice("declutter_sales", "Buyer paid", "/declutter?tab=selling");
check("DEC-456 C2: 'Buyer paid' gives no text row", (await smsFor(N2)).length === 0);

// C3: the buyer pays before the claim runs: dropped as step_done.
await q(`update declutter_cart_items set status='paid' where id=$1`, [L1]);
const N3 = await notice("declutter_sales", "Check out within 24 hours", "/declutter?tab=buying");
await claim();
const s3 = await smsFor(N3);
check("DEC-456 C3: a cart paid before the claim: the text is skipped as step_done", s3.length === 1 && s3[0].status === "skipped" && s3[0].reason === "step_done", JSON.stringify(s3));

// C4: a seller's offer reminder whose notice opens the offer: the text opens Selling, never the id or Browse.
claimed.length = 0;
const N4 = await notice("declutter_offers", "Answer the offer", "/declutter?tab=selling&offer=44444444-4444-4444-4444-444444444444");
await claim();
const c4 = claimed.find((j) => j.kind === "needs_you");
check("DEC-457 C4: an offer reminder's claim links the Selling tab only", c4?.link === "/declutter?tab=selling", JSON.stringify(claimed));

// C5: a pickup reminder (older view=cart link) opens Buying.
claimed.length = 0;
await notice("declutter_pickups", "Pickup in 1 hour", "/declutter?view=cart");
await claim();
const c5 = claimed.find((j) => j.kind === "needs_you");
check("DEC-457 C5: a pickup reminder's claim links the Buying tab", c5?.link === "/declutter?tab=buying", JSON.stringify(claimed));

const acl = await one(`select coalesce(proacl::text,'') from pg_proc where proname='sms_claim_due'`);
check("sms_claim_due: service_role only", /service_role=X/.test(acl) && !/anon=|authenticated=|(^|[{,])=X/.test(acl), acl);
const acl2 = await one(`select coalesce(proacl::text,'') from pg_proc where proname='sms_kind_for'`);
check("sms_kind_for: service_role only", /service_role=X/.test(acl2) && !/anon=|authenticated=|(^|[{,])=X/.test(acl2), acl2);

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
