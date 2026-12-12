#!/usr/bin/env node
/**
 * PGlite proof for 20261212015807_ftud_declutter_chats_messages_switch_fewer_pings_delivery_link.sql (FTUD-147, FTUD-149):
 * a Declutter chat message reminds once (no 2-hour rung, no new reminder for a second message in a row, none after the
 * handover), in softer words; a Declutter chat alert's push follows the "New messages" switch.
 *
 *   node src/test/pglite/ftudDeclutterChatAlerts.pglite.mjs                    # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/ftudDeclutterChatAlerts.pglite.mjs # RED: 20261211190100's behaviour
 *   MIGRATION_PATH=<planted copy> node ...                                     # RED on a planted defect
 *   TYPE_MAP_MIGRATION_PATH=<planted copy of 20261212072719> node ...           # RED on a planted defect
 *
 * World: q499TalkAlertsNameItem.pglite.mjs's (copied), plus stubs for the push gate (net.http_post records the pushes).
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";
import { setupStatements, liveItemSql, CARDS_SQL, USERS, FEE_F1_FILE, SLICE4_FILE, NO_QR_FILE } from "../../../scripts/declutter/slice3Harness.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261030004216_declutter_order_talk.sql";
const HANDOVER_TALK_FILE = "20261028235249_declutter_handover_talk.sql";
const JOB_CHAT_FILE = "20261101183017_unread_message_reminders.sql";
const REMIND_FILE = "20261101200929_declutter_talk_unread_reminders.sql";
const NAMES_FILE = "20261021131322_member_names_first_and_initial.sql";
const BUNDLE_FILE = "20261027211754_declutter_bundle_discount.sql";
const CHAIN_AFTER = [
  "20261021181118_helpr_delivery_payout_round_down.sql",
  "20261021185418_declutter_delivery_raise_pay.sql",
  "20261021204947_declutter_sales_outlive_a_deleted_party.sql",
];
const SETUP_FEE_FILE = "20261026154738_declutter_setup_fee_once.sql";
const REFUND_141D_FILE = "20261026155251_declutter_refund_requests.sql";
const SELLER_DELIVERY_FILE = "20261027153244_declutter_seller_delivery.sql";
const REMINDERS_FILE = "20261027205028_declutter_pickup_reminders.sql";
const BEFORE = [
  "20261017055500_declutter_refund_hand_settle.sql",
  "20261017055502_declutter_handover_private_bucket.sql",
  "20261017055504_declutter_porch_default.sql",
  "20261017055505_declutter_helpr_delivery.sql",
  NO_QR_FILE,
  "20261018184535_declutter_delivery_no_dropoff_code.sql",
  "20261017060455_declutter_seller_out_pays_fee.sql",
  "20261020024605_shipping_s1_data_model.sql",
  "20261020064354_declutter_manage_listing.sql",
];
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const { SELLER, SELLER2, SELLER3, BUYER, BUYER2, BUYER3 } = USERS;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

const db = new PGlite();
await db.exec(`CREATE SCHEMA IF NOT EXISTS storage;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[]);
  INSERT INTO storage.buckets (id, name, public) VALUES ('job-photos', 'job-photos', true);`);
const extra = [{ file: FEE_F1_FILE, times: 1 }, { file: SLICE4_FILE, times: 1 },
  ...[...BEFORE, ...CHAIN_AFTER, SETUP_FEE_FILE, REFUND_141D_FILE].map((file) => ({ file, times: 1 }))];
const stmts = setupStatements({ times: 1, times3b: 1, extra });
// The stubs declutterSellerDelivery.pglite.mjs uses (strike ladder, cron defect log, setup fee world).
stmts.splice(1, 0, `
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text;
  CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
    violation_type text NOT NULL, description text, job_id uuid, action_taken text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.cron_defects_seen (fn text, ref text, msg text);
  CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text) RETURNS void LANGUAGE sql
    AS $$ INSERT INTO public.cron_defects_seen VALUES (p_fn, p_ref, p_msg) $$;
  CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text, p_ctx jsonb) RETURNS void LANGUAGE sql
    AS $$ INSERT INTO public.cron_defects_seen VALUES (p_fn, p_ref, p_msg) $$;`);
stmts.splice(2, 0, `
  CREATE OR REPLACE FUNCTION public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text,
    p_job_id uuid, p_prior_count int, p_rungs text[], p_effects text[], p_copy jsonb, p_permanent_requires_review boolean,
    p_suspension_days int, p_clamp_to_worse_status boolean, p_admin_message_format text, p_ban_reason text)
  RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
  BEGIN
    INSERT INTO public.user_violations (user_id, violation_type, description, job_id, action_taken)
    VALUES (p_user, p_violation_type, p_description, p_job_id, p_rungs[least(p_prior_count, array_length(p_rungs, 1) - 1) + 1]);
    RETURN jsonb_build_object('action', p_rungs[least(p_prior_count, array_length(p_rungs, 1) - 1) + 1]);
  END $$;`);
const feeAt = stmts.indexOf(readFileSync(`${MIG_DIR}${SETUP_FEE_FILE}`, "utf8"));
if (feeAt < 0) throw new Error("setup-fee migration not in the chain");
stmts.splice(feeAt, 0, `
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarding_fee_paid boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS onboarding_fee_charged_at timestamptz;
  CREATE TABLE IF NOT EXISTS public.platform_settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    onboarding_fee_cents integer NOT NULL DEFAULT 200);
  INSERT INTO public.platform_settings (onboarding_fee_cents) VALUES (200);
  CREATE OR REPLACE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
  CREATE TABLE IF NOT EXISTS public.payout_send_marks (payout_kind text NOT NULL CHECK (payout_kind IN ('declutter', 'helpr_task', 'shop')),
    payout_id uuid NOT NULL, marked_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (payout_kind, payout_id));`);
for (const sql of stmts) await db.exec(sql);
await db.exec(`UPDATE public.profiles SET onboarding_fee_paid = true`);
await db.exec(CARDS_SQL);
await db.exec(readFileSync(`${MIG_DIR}${SELLER_DELIVERY_FILE}`, "utf8"));

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const svc = async (sql) => { try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message ?? e), code: e.code }; } };
const run = async (sql) => { try { await db.exec(sql); return null; } catch (e) { return { error: String(e.message ?? e), code: e.code }; } };
const one = (r) => (Array.isArray(r) && r[0] ? Object.values(r[0])[0] : undefined);
async function me(uid, sql) {
  try {
    await db.exec(`SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated;`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e), code: e.code };
  } finally {
    await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`);
  }
}

await db.exec(`ALTER TABLE public.declutter_orders ADD COLUMN IF NOT EXISTS bundle_discount_cents integer NOT NULL DEFAULT 0`);
{
  const names = readFileSync(`${MIG_DIR}${NAMES_FILE}`, "utf8");
  const m = /CREATE OR REPLACE FUNCTION public\.member_display_name\([\s\S]*?\$fn\$;/.exec(names) ?? /CREATE OR REPLACE FUNCTION public\.member_display_name\([\s\S]*?\$\$;/.exec(names);
  if (!m) throw new Error("member_display_name not found in " + NAMES_FILE);
  await db.exec(m[0]);
}
// Bases: the order chat, the handover chat, and the job-chat reminders' quiet-hours rule.
// The handover chat's own function reads declutter_items.handovers (20261028235247, whose chain this world lacks).
await db.exec(`ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS handovers text[]`);
for (const f of [NEW_FILE, HANDOVER_TALK_FILE]) {
  const r = await run(readFileSync(`${MIG_DIR}${f}`, "utf8"));
  ok(!r?.error, `base ${f} applies${r?.error ? `: ${r.error}` : ""}`);
}
{
  const jobChat = readFileSync(`${MIG_DIR}${JOB_CHAT_FILE}`, "utf8");
  const m = /CREATE OR REPLACE FUNCTION public\.unread_reminder_quiet\([\s\S]*?\$fn\$;/.exec(jobChat);
  if (!m) throw new Error("unread_reminder_quiet not found in " + JOB_CHAT_FILE);
  await db.exec(m[0]);
}
{
  const take = (file, name) => {
    const t = readFileSync(`${MIG_DIR}${file}`, "utf8");
    const i = t.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (i < 0) throw new Error(name + " not found in " + file);
    return t.slice(i, t.indexOf("$fn$;", t.indexOf("AS $fn$", i)) + 5);
  };
  await db.exec(readFileSync(`${MIG_DIR}${REMIND_FILE}`, "utf8"));
  await db.exec(`CREATE TABLE IF NOT EXISTS public.user_blocks (blocker_id uuid NOT NULL, blocked_id uuid NOT NULL, created_at timestamptz DEFAULT now(), PRIMARY KEY (blocker_id, blocked_id));
    ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ban_status text; ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS auto_suspended_until timestamptz;`);
  await db.exec(take("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_names_hidden"));
  await db.exec(take("20261028210552_declutter_sale_notices_name_inline.sql", "declutter_order_items_named"));
  await db.exec(readFileSync(`${MIG_DIR}20261211190100_q4_99_chat_alerts_name_the_item_and_person.sql`, "utf8"));
}
// helpr_task_send_message's world (helpr_tasks) is not in this chain: the new migration's restated copy is created against
// stubs only so the file applies whole; its link is proved by src/test/ftudDeclutterChatAlerts.test.ts.
await db.exec(`DO $$ BEGIN IF to_regclass('public.helpr_tasks') IS NULL THEN
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text, source_id uuid, helpr_id uuid, customer_id uuid,
    pickup_contact_id uuid, status text, accepted_at timestamptz, title text);
  CREATE TABLE public.helpr_task_talk_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid, sender_id uuid,
    sender_side text, body text, created_at timestamptz DEFAULT now());
END IF; END $$;
DO $$ BEGIN
  IF to_regprocedure('public.is_caller_banned()') IS NULL THEN
    CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false'; END IF;
  IF to_regprocedure('public.helpr_task_lock(uuid)') IS NULL THEN
    CREATE FUNCTION public.helpr_task_lock(p_task uuid) RETURNS public.helpr_tasks LANGUAGE sql AS 'SELECT * FROM public.helpr_tasks WHERE id = p_task'; END IF;
  IF to_regprocedure('public.helpr_task_source_require_feature(text)') IS NULL THEN
    CREATE FUNCTION public.helpr_task_source_require_feature(p_kind text) RETURNS void LANGUAGE sql AS 'SELECT'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.notification_preferences (user_id uuid PRIMARY KEY, push_enabled boolean DEFAULT true,
  messages boolean DEFAULT true, declutter_sales boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS public.notification_type_pref_map (type text PRIMARY KEY, pref_column text);
CREATE OR REPLACE FUNCTION public.job_reminder_kind(p_type text, p_title text, p_message text)
  RETURNS TABLE (kind text, always_on boolean, pref_column text) LANGUAGE sql AS 'SELECT NULL::text, NULL::boolean, NULL::text WHERE false';
CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql AS $q$SELECT 'http://x'$q$;
CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql AS $q$SELECT 'k'$q$;
CREATE SCHEMA IF NOT EXISTS net;
CREATE TABLE IF NOT EXISTS public.pushes_sent (user_id uuid, title text);
CREATE OR REPLACE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql
  AS $q$ INSERT INTO public.pushes_sent VALUES ((body->>'user_id')::uuid, body->>'title'); SELECT 1::bigint $q$;`);
{
  // The old push gate (20261209214121) is the world the new one replaces.
  const t = readFileSync(`${MIG_DIR}20261209214121_q4_61_test_push_checks_the_device.sql`, "utf8");
  const i = t.indexOf("CREATE OR REPLACE FUNCTION public.fan_out_push_on_notification(");
  await db.exec(t.slice(i, t.indexOf("$function$;", t.indexOf("AS $function$", i)) + 11));
}
if (!skip) {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261212015807_ftud_declutter_chats_messages_switch_fewer_pings_delivery_link.sql`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `the migration applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
}

const I = (n) => `66666666-0000-0000-0000-${String(n).padStart(12, "0")}`;
const refused = (r, re) => !Array.isArray(r) && typeof r?.error === "string" && re.test(r.error);
async function paidOrder(tag, buyer, seller, n, title, handover = "pickup_home") {
  await db.exec(liveItemSql({ id: I(n), seller, title, price: 2000, floor: 100 }));
  await me(buyer, `SELECT public.declutter_buy_now('${I(n)}', 2000)`);
  const o = (await me(buyer, `SELECT * FROM public.declutter_start_checkout('${seller}', '${handover}')`))[0];
  await svc(`SELECT public.declutter_mark_order_paid('${o?.order_id}', 'pi_ot_${tag}', ${o?.total_cents}, now(), 150)`);
  return o?.order_id;
}
const view = (uid, order) => me(uid, `SELECT public.declutter_order_talk_view('${order}') AS v`).then((r) => (Array.isArray(r) ? r[0]?.v : r));
const send = (uid, order, body) => me(uid, `SELECT public.declutter_send_order_message('${order}', '${body.replace(/'/g, "''")}') AS id`);
const until = async (order) => one(await svc(`SELECT public.declutter_order_talk_until('${order}')::text AS u`));
const notes = async (uid) => Number(one(await svc(`SELECT count(*) FROM public.notifications WHERE user_id = '${uid}' AND title = 'New message about your order'`)));
const hoursFromNow = async (ts) => Number(one(await svc(`SELECT round(extract(epoch FROM ('${ts}'::timestamptz - now())) / 3600) AS h`)));


await db.exec(`UPDATE public.profiles SET full_name = 'Ann Smith' WHERE user_id IN ('${BUYER}', '${BUYER2}')`);
await db.exec(`UPDATE public.profiles SET full_name = 'Bo Jones' WHERE user_id = '${SELLER}'`);
const A = await paidOrder("a", BUYER, SELLER, 1, "Brass lamp");
const B = await paidOrder("b", BUYER2, SELLER2, 2, "Blue rug");
ok(!!A && !!B, "setup: two paid orders");
// Noon tomorrow in Louisiana: never in the quiet hours, whatever the clock says when this runs.
const NOW = one(await svc(`SELECT (((now() AT TIME ZONE 'America/Chicago')::date + 1 + time '12:00') AT TIME ZONE 'America/Chicago')::text AS t`));
const at = (mins) => `('${NOW}'::timestamptz + interval '${mins} minutes')`;
const sweep = async (mins = 0) => Number(one(await svc(`SELECT public.sweep_declutter_talk_reminders(${at(mins)}) AS n`)));
const talkOf = async (order) => {
  await svc(`INSERT INTO public.declutter_order_talks (order_id) VALUES ('${order}') ON CONFLICT (order_id) DO NOTHING`);
  return one(await svc(`SELECT id FROM public.declutter_order_talks WHERE order_id = '${order}'`));
};
const say = async (talk, uid, side, mins) => one(await svc(`INSERT INTO public.declutter_order_talk_messages (talk_id, sender_id, sender_side, body, created_at)
  VALUES ('${talk}', '${uid}', '${side}', 'Is Saturday ok?', ${at(mins)}) RETURNING id`));
const reminders = async (uid) => (await svc(`SELECT message, link FROM public.notifications WHERE user_id = '${uid}' AND title = 'Unread message' ORDER BY created_at`)) ?? [];

// 1. FTUD-149: one message unread 20 minutes is one reminder, in softer words that name the person and the item.
const tA = await talkOf(A);
await say(tA, BUYER, "buyer", -20);
ok(await sweep() === 1, "a message unread 20 minutes: one reminder");
let rs = await reminders(SELLER);
const who = one(await svc(`SELECT public.member_display_name(full_name, NULL) FROM public.profiles WHERE user_id = '${BUYER}'`));
ok(!!who && who !== "The buyer", "the buyer has a name in this world");
ok(rs.length === 1 && rs[0].message === `${who} wrote to you about "Brass lamp". Reply when you get a chance.`
  && rs[0].link === `/declutter?tab=selling&order_talk=${A}`, `FTUD-149 softer words (${JSON.stringify(rs)})`);
// 2. FTUD-149: no second reminder at 2 hours.
ok(await sweep(120) === 0 && (await reminders(SELLER)).length === 1, "FTUD-149 still unread at 2 hours: no second reminder");
// 3. FTUD-149: a second message in a row brings no new reminder.
await say(tA, BUYER, "buyer", 5);
ok(await sweep(30) === 0 && (await reminders(SELLER)).length === 1, "FTUD-149 a second message in a row: no new reminder");
// 4. FTUD-149: nothing after the handover.
await db.exec(`UPDATE public.profiles SET full_name = 'Cy Moss' WHERE user_id = '${BUYER3}'`);
const C = await paidOrder("c", BUYER3, SELLER3, 3, "Oak stool");
ok(!!C, "setup: a third paid order");
const tC = await talkOf(C);
await say(tC, BUYER3, "buyer", -20);
await svc(`UPDATE public.declutter_orders SET status = 'handed_over', handed_over_at = now() WHERE id = '${C}'`);
ok(await sweep() === 0 && (await reminders(SELLER3)).length === 0, "FTUD-149 a handed-over order's chat: no reminder");
// 5. FTUD-149: a handover chat with nothing left in the cart is over; one with a held item reminds once.
const H = one(await svc(`INSERT INTO public.declutter_handover_talks (buyer_id, seller_id, opened_by, expires_at)
  VALUES ('${BUYER2}', '${SELLER}', '${SELLER}', ${at(60 * 24)}) RETURNING id`));
await svc(`INSERT INTO public.declutter_handover_talk_messages (talk_id, sender_id, body, created_at) VALUES ('${H}', '${SELLER}', 'Porch ok?', ${at(-20)})`);
ok(await sweep(0) === 0 && (await reminders(BUYER2)).length === 0, "FTUD-149 a handover chat with nothing held: no reminder");
await db.exec(liveItemSql({ id: I(9), seller: SELLER, title: "Green vase", price: 1500, floor: 100 }));
await me(BUYER2, `SELECT public.declutter_buy_now('${I(9)}', 1500)`);
await sweep(1);
rs = await reminders(BUYER2);
const sw = one(await svc(`SELECT public.member_display_name(full_name, NULL) FROM public.profiles WHERE user_id = '${SELLER}'`));
ok(rs.length === 1 && rs[0].link === `/declutter?tab=buying&talk=${H}` && rs[0].message === `${sw} wrote to you about "Green vase". Reply when you get a chance.`,
  `FTUD-149 a handover chat with a held item: one reminder (${JSON.stringify(rs)})`);

// 6. FTUD-147: a Declutter chat alert's push follows "New messages", not "Buying & selling"; other sales notices do not move.
await db.exec(`INSERT INTO public.notification_type_pref_map VALUES ('declutter_sales', 'declutter_sales') ON CONFLICT DO NOTHING;
  CREATE OR REPLACE TRIGGER trg_fan_out_push_test AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.fan_out_push_on_notification();`);
// 20261212072719 moves the chat-title rule out of the gate into the type map (title_pref_columns); applied 3x on top.
if (!skip) {
  // The real chain: main's 20261212055843 (the daily cap, type map daily_max_columns) runs before 20261212072719,
  // which restates its fan-out with the cap kept (the newest body reads daily_max_columns).
  const capFile = readdirSync(MIG_DIR).find((f) => f.endsWith("_notice_daily_max_for_alerts.sql"));
  if (capFile) {
    const r = await run(readFileSync(`${MIG_DIR}${capFile}`, "utf8"));
    ok(!r?.error, `${capFile} applies first${r?.error ? `: ${r.error}` : ""}`);
  }
  const sql = readFileSync(process.env.TYPE_MAP_MIGRATION_PATH ?? `${MIG_DIR}20261212072719_declutter_chat_push_switch_in_type_map.sql`, "utf8");
  for (let i = 0; i < 3; i++) {
    const r = await run(sql);
    ok(!r?.error, `20261212072719 applies (run ${i + 1} of 3)${r?.error ? `: ${r.error}` : ""}`);
  }
  const gate = one(await svc(`SELECT pg_get_functiondef('public.fan_out_push_on_notification()'::regprocedure) AS d`));
  ok(!/declutter/i.test(String(gate)), "20261212072719 the push gate names no Declutter type");
}
const U = "77777777-0000-0000-0000-000000000001";
const push = async (title, messages, sales) => {
  await db.exec(`DELETE FROM public.pushes_sent; INSERT INTO public.notification_preferences (user_id, push_enabled, messages, declutter_sales)
    VALUES ('${U}', true, ${messages}, ${sales}) ON CONFLICT (user_id) DO UPDATE SET messages = ${messages}, declutter_sales = ${sales}`);
  await svc(`SELECT public.declutter_notify('${U}', 'declutter_sales', '${title}', 'x ${title} ${messages} ${sales}', '/declutter', NULL)`);
  return Number(one(await svc(`SELECT count(*) FROM public.pushes_sent WHERE user_id = '${U}'`)));
};
for (const title of ["New message about your order", "New message about a handover", "New message about a delivery", "Unread message"]) {
  ok(await push(title, false, true) === 0, `FTUD-147 "${title}" with New messages off: no push`);
  ok(await push(title, true, false) === 1, `FTUD-147 "${title}" with New messages on and Buying & selling off: pushed`);
}
ok(await push("Buyer paid", true, false) === 0, "FTUD-147 a sale notice still follows Buying & selling");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
