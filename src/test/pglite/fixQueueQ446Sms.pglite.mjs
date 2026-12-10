#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-46, DEC-242 (the TEXT half): 20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql
 * restates sms_kind_for and sms_claim_due so the new no-show answer and return reminders are texted as needs-you
 * reminders, and a text whose step was done while it waited is dropped at claim time as 'step_done'. The old offer
 * titles keep their rung (the rung is now read from "ends in soon").
 *
 *   node src/test/pglite/fixQueueQ446Sms.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ446Sms.pglite.mjs  # RED: no such reminders, nothing texted
 *
 * World: shopsAcceptRemindersSms.pglite.mjs's (the SMS migration, stub Declutter tables), then the chain
 * 20261102002011, 20261102034632, 20261112075428, 20261206172242, 20261206193852 once, then this migration 3x.
 * declutter_notify_strict, declutter_notice_ref/about and declutter_retire_ref_notices are stubs. pglite from ~/.lh-pglite.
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
const NEW = process.env.MIGRATION_PATH ?? M("20261209171447_q4_46_needs_you_return_and_no_show_reminders.sql");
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
CREATE TABLE public.declutter_cart_items (id uuid primary key default gen_random_uuid(), order_id uuid, item_id uuid, created_at timestamptz default now());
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

// Louisiana noon on a fixed day far from the real clock (CST = UTC-6 on 2030-11-12).
const T = "2030-11-12T18:00:00Z";
const at = (h) => new Date(new Date(T).getTime() + h * 3600e3).toISOString();
const sweepAt = async (h) => {
  const n = await one(`select sweep_needs_you_reminders($1::timestamptz)`, [at(h)]);
  await q(`update notifications set created_at=$1::timestamptz where abs(extract(epoch from created_at - now())) < 600`, [at(h)]);
  return n;
};
const claim = async (h) => {
  await q(`update sms_messages set due_at=$1::timestamptz where status='pending'`, [at(h + 3 / 60)]);
  await q(`select sms_claim_due(25, true, $1::timestamptz)`, [at(h + 4 / 60)]);
};
const texts = async (since) => q(`select n.title, n.type, s.status, s.reason from sms_messages s join notifications n on n.id=s.notification_id
  where s.user_id=$1 and s.kind='needs_you' and n.created_at >= $2::timestamptz order by n.title, s.status`, [A, at(since)]);
const order = async (buyer, seller, status = "handed_over") =>
  (await q(`insert into declutter_orders(buyer_id,seller_id,status,handover) values ($1,$2,$3,'pickup') returning id`, [buyer, seller, status]))[0].id;

// N1: A (seller) has a no-show report to answer: reminded, texted as needs-you, goes while still unanswered.
const N1 = await order(B, A, "paid");
await q(`insert into declutter_handovers values ($1, $2, $3)`, [N1, at(-14), at(10)]);
check("N1 setup: one no-show reminder", (await sweepAt(0)) === 1);
await claim(0);
const n1 = await texts(0);
check("N1: 'Answer the no-show report' is texted as a needs-you reminder and goes", n1.length === 1 && n1[0].title === "Answer the no-show report" && n1[0].status === "queued", JSON.stringify(n1));
await q(`update declutter_orders set status='refunded' where id=$1`, [N1]);

// N2: A answers (a problem opens) while the text waits: dropped as step_done.
const N2 = await order(B, A, "paid");
await q(`insert into declutter_handovers values ($1, $2, $3)`, [N2, at(-13.5), at(10.5)]);
check("N2 setup: one no-show reminder", (await sweepAt(0.5)) === 1);
await q(`insert into declutter_problems(order_id,status) values ($1,'open')`, [N2]);
await claim(0.5);
const n2 = await texts(0.5);
check("N2: a no-show answered while its text waited: dropped, step_done", n2.length === 1 && n2[0].status === "skipped" && n2[0].reason === "step_done", JSON.stringify(n2));

// R1: A (buyer) must bring an item back (drop-off, no photo): texted.
const R1o = await order(A, B);
await q(`insert into declutter_refund_requests(order_id,status,return_way,return_day,return_by) values ($1,'returning','drop_off','2030-11-10',$2)`, [R1o, at(11)]);
check("R1 setup: one return reminder", (await sweepAt(1)) === 1);
await claim(1);
const r1 = await texts(1);
check("R1: 'Bring the item back' is texted and goes", r1.length === 1 && r1[0].title === "Bring the item back" && r1[0].status === "queued", JSON.stringify(r1));
await q(`update declutter_refund_requests set status='agreed', returned_at=$2 where order_id=$1`, [R1o, at(1.1)]);

// R2: A takes the drop-off photo while the text waits: the step is the seller's now, so A's text is dropped.
const R2o = await order(A, B);
await q(`insert into declutter_refund_requests(order_id,status,return_way,return_day,return_by) values ($1,'returning','drop_off','2030-11-10',$2)`, [R2o, at(11.5)]);
check("R2 setup: one return reminder", (await sweepAt(1.5)) === 1);
await q(`update declutter_refund_requests set return_dropped_off_at=$2 where order_id=$1`, [R2o, at(1.52)]);
await claim(1.5);
const r2 = await texts(1.5);
check("R2: a return step done while its text waited: dropped, step_done", r2.length === 1 && r2[0].status === "skipped" && r2[0].reason === "step_done", JSON.stringify(r2));
await q(`update declutter_refund_requests set status='agreed', returned_at=$2 where order_id=$1`, [R2o, at(1.6)]);

// O1 / O2 (control, the rung rule's rewrite): an offer answered while its text waits is still dropped; rung 2 still goes.
const item = (await q(`insert into declutter_items(title) values ('Lamp') returning id`))[0].id;
const O1 = (await q(`insert into declutter_offers(item_id,buyer_id,seller_id,status,awaiting,respond_by) values ($1,$2,$3,'open','seller',$4) returning id`, [item, B, A, at(12)]))[0].id;
check("O1 setup: one offer reminder", (await sweepAt(2)) === 1);
await q(`update declutter_offers set status='accepted' where id=$1`, [O1]);
await claim(2);
const o1 = await texts(2);
check("O1 control: an offer answered while its text waited is still dropped", o1.length === 1 && o1[0].title === "Answer the offer" && o1[0].reason === "step_done", JSON.stringify(o1));
await q(`insert into declutter_offers(item_id,buyer_id,seller_id,status,awaiting,respond_by) values ($1,$2,$3,'open','seller',$4)`, [item, B, A, at(4)]);
check("O2 setup: one offer reminder", (await sweepAt(3)) === 1);
await claim(3);
const o2 = await texts(3);
check("O2 control: 'Offer closes soon' still waiting: the text goes", o2.length === 1 && o2[0].title === "Offer closes soon" && o2[0].status === "queued", JSON.stringify(o2));

check("classifier: every new title is a needs-you text",
  (await q(`select bool_and(sms_kind_for(t.ty, t.ti, null) = 'needs_you') ok from (values ('declutter_refunds','Bring the item back'),
    ('declutter_refunds','Send your return address'),('declutter_refunds','Pick up the return'),('declutter_refunds','Confirm the return'),
    ('declutter_refunds','Return closes soon'),('declutter_pickups','Answer the no-show report'),('declutter_pickups','No-show answer due soon')) t(ty, ti)`))[0].ok === true);
const acl = await one(`select coalesce(proacl::text,'') from pg_proc where proname='sms_claim_due'`);
check("sms_claim_due: service_role only", /service_role=X/.test(acl) && !/anon=|authenticated=|(^|[{,])=X/.test(acl), acl);
check("no cron defects", (await one(`select count(*)::int from cron_defects_seen`)) === 0);

const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `\n${failed.length} FAILED` : `\nALL PASS (${results.length})`);
process.exit(failed.length ? 1 : 0);
