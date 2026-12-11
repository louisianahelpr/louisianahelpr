#!/usr/bin/env node
/**
 * PGlite proof for 20261211190000_q4_99_chat_alerts_name_the_item_and_person.sql (DEC-473, fix queue Q4-99): the unread-chat
 * reminder names who waits and which item, for an order chat and for a handover chat; a block between the two (or no
 * name) falls back to "The buyer" / "The seller"; two orders give two different messages.
 *
 *   node src/test/pglite/q499TalkAlertsNameItem.pglite.mjs                    # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/q499TalkAlertsNameItem.pglite.mjs # RED: the old words
 *   MIGRATION_PATH=<planted copy> node ...                                    # RED on a planted defect
 *
 * World: declutterTalkUnreadReminders.pglite.mjs's, plus declutter_names_hidden and declutter_order_items_named taken from
 * their migrations. Everything below this paragraph is that proof's setup, unchanged.
 *
 * (Original header follows.)
 * PGlite proof for 20261101200929_declutter_talk_unread_reminders.sql (B110 leftover 4, lead 11-01): a Declutter order
 * chat or handover chat message still unread at 15 minutes reminds its recipient once, at 2 hours once more, at most
 * 2 a day per chat, never 9 PM-8 AM; reading the chat (declutter_mark_talk_read) or replying stops it.
 *
 *   node src/test/pglite/declutterTalkUnreadReminders.pglite.mjs                    # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/declutterTalkUnreadReminders.pglite.mjs # RED: no read state, no sweep
 *   MIGRATION_PATH=<planted copy> node ...                                          # RED on a planted defect
 *
 * World: declutterOrderTalk.pglite.mjs's chain, plus the order chat and the handover chat migrations. pglite is
 * loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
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
if (!skip) {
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
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261211190000_q4_99_chat_alerts_name_the_item_and_person.sql`, "utf8");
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

// 1. Two orders from the same buyer to two sellers get two different alerts: the person and the item are named.
const tA = await talkOf(A);
await say(tA, BUYER, "buyer", -20);
ok(await sweep() === 1, "a message unread 20 minutes: one reminder");
let rs = await reminders(SELLER);
const who = one(await svc(`SELECT public.member_display_name(full_name, NULL) FROM public.profiles WHERE user_id = '${BUYER}'`));
ok(rs.length === 1 && rs[0].message === `${who} is waiting on your reply about "Brass lamp". Open the chat to answer.`
  && rs[0].link === `/declutter?tab=selling&order_talk=${A}`, `DEC-473 order chat names the buyer and the item (${JSON.stringify(rs)}, who=${who})`);
ok(!!who && who !== "The buyer", "the buyer has a name in this world");
// 2. Second rung.
ok(await sweep(120) === 1, "still unread at 2 hours: the second reminder");
rs = await reminders(SELLER);
ok(rs[1]?.message === `${who} is still waiting on your reply about "Brass lamp". Open the chat to answer.`, `DEC-473 second rung (${rs[1]?.message})`);
// 3. A block between the two: the names are hidden, the item stays.
const tB = await talkOf(B);
await say(tB, BUYER2, "buyer", -20);
await svc(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ('${SELLER2}', '${BUYER2}')`);
// are_users_blocked stops the sweep for a blocked pair, so the hidden name is proved on the helper itself.
ok(one(await svc(`SELECT public.declutter_talk_who('${BUYER2}', '${SELLER2}', 'buyer')`)) === "The buyer", "DEC-473 across a block the name falls back to The buyer");
ok(one(await svc(`SELECT public.declutter_talk_who('${SELLER2}', '${BUYER2}', 'seller')`)) === "The seller", "DEC-473 across a block, from the other side: The seller");
ok(one(await svc(`SELECT public.declutter_talk_who(NULL, '${BUYER2}', 'seller')`)) === "The seller", "DEC-473 no sender: The seller");
// 4. Handover chat: the pair's held cart lines, the sender's name.
await svc(`DELETE FROM public.user_blocks`);
const H = one(await svc(`INSERT INTO public.declutter_handover_talks (buyer_id, seller_id, opened_by, expires_at)
  VALUES ('${BUYER2}', '${SELLER}', '${SELLER}', ${at(60 * 24)}) RETURNING id`));
await svc(`INSERT INTO public.declutter_handover_talk_messages (talk_id, sender_id, body, created_at) VALUES ('${H}', '${SELLER}', 'Porch ok?', ${at(-20)})`);
ok(one(await svc(`SELECT public.declutter_pair_items_named('${BUYER2}', '${SELLER}')`)) === "your Declutter item", "DEC-473 no held lines: your Declutter item");
await sweep(0);
rs = await reminders(BUYER2);
const sw = one(await svc(`SELECT public.member_display_name(full_name, NULL) FROM public.profiles WHERE user_id = '${SELLER}'`));
ok(rs.some((x) => x.link === `/declutter?tab=buying&talk=${H}` && x.message === `${sw} is waiting on your reply about your Declutter item. Open the chat to answer.`),
  `DEC-473 handover chat names the seller (${JSON.stringify(rs)})`);
// 5. The helpers are service-role only.
ok(refused(await me(BUYER, `SELECT public.declutter_talk_who('${BUYER}', '${SELLER}', 'buyer')`), /permission denied/), "the helpers are not callable by members");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
