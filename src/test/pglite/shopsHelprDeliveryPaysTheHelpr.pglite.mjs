#!/usr/bin/env node
/**
 * PGlite proof for 20261203155644_shops_helpr_delivery_pays_the_helpr.sql (fix queue 12-03, Q1-04: SHO-251).
 *
 * A shop order a Helpr delivered: the sweep's auto-confirm, the buyer's task confirm, the buyer's "I got it"
 * (shops_confirm_pickup) and the admin's "Pay the shop" each give exactly one helpr_task_payouts row and leave the task
 * 'confirmed'; BUY-36's collecting path still finishes (task failed, Helpr unpaid, delivery price back); "I got it"
 * before the pickup is refused, and on the road too (BUY-39); an admin decision on a delivery nobody made cancels the
 * task and gives the delivery price back; a plain pickup is unchanged; the backfill pays a Helpr whose order already
 * finished, once.
 * Review (SHO-251): shop_handover_sweep never finishes a porch Helpr delivery off the shop's ready photo (Helpr still
 * holding it, or dropped off 2 h ago: order still open, no Helpr or shop payout, task unchanged, no cron defect), while a
 * porch pickup and an unfilled delivery still finish; an 'auto' finish before 24 h after the drop-off is refused.
 *
 *   node src/test/pglite/shopsHelprDeliveryPaysTheHelpr.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHelprDeliveryPaysTheHelpr.pglite.mjs # RED (the shipped bodies)
 *   MIGRATION_PATH=<planted copy> node ...                                            # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. Every function on the path is cut VERBATIM from its newest CREATE (cutFn):
 * helpr_task_confirm, helpr_task_customer_confirm, helpr_task_source_event, shop_delivery_on_task_event,
 * helpr_task_source_held, helpr_task_lock, helpr_task_close, shop_delivery_refund, shop_delivery_reserved_cents,
 * shops_admin_pay_shop, helpr_payout_round_down_cents, and the three bodies this file replaces. The sweep's step is
 * helpr_task_sweep's own call, helpr_task_source_event(t, 'confirmed', 'auto') (20261110205345). Stubs: the notice
 * writer, the fee-debt and setup-fee helpers (0 / none), is_caller_banned, has_role (ADMIN), is_server_context,
 * shop_local_today, shop_order_is_service, shop_lock_open_charged_order (the row, locked).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203155644_shops_helpr_delivery_pays_the_helpr.sql`, "utf8");

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), BUYER = U(2), OWNER = U(3), HELPR = U(4), SHOP = U(10);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NULL $$;
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
  CREATE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_consume_fee_debt(uuid, text, integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.declutter_setup_fee_from_payout_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.setup_fee_other_payout_first(uuid, uuid, integer) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.setup_fee_later_words(integer) RETURNS text LANGUAGE sql AS $$ SELECT '' $$;
  CREATE FUNCTION public.is_test_subject(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
  CREATE TABLE public.user_roles (user_id uuid, role text);
  CREATE TABLE public.cron_defects (job text, ref text, msg text);
  CREATE FUNCTION public.log_cron_defect(p_job text, p_ref text, p_msg text) RETURNS void LANGUAGE sql AS
    $$ INSERT INTO public.cron_defects VALUES (p_job, p_ref, p_msg) $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, onboarding_fee_paid boolean, is_seed boolean DEFAULT false);
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message) VALUES (p_user, p_title, p_message) $$;
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text NOT NULL,
    close_reason text, ready_date date NOT NULL DEFAULT (current_date - 1), items_cents int NOT NULL DEFAULT 2000,
    delivery_cents int NOT NULL DEFAULT 900, fulfillment text NOT NULL DEFAULT 'helpr_delivers', helpr_unfilled_at timestamptz,
    is_digital boolean NOT NULL DEFAULT false, captured_at timestamptz DEFAULT now(), stripe_payment_intent_id text DEFAULT 'pi_x',
    handed_over_at timestamptz, closed_at timestamptz, handover_mode text NOT NULL DEFAULT 'in_person', is_seed boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.shop_lock_open_charged_order(p_order uuid, p_x boolean) RETURNS public.shop_orders LANGUAGE sql AS
    $$ SELECT * FROM public.shop_orders WHERE id = p_order FOR UPDATE $$;
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, confirmed_how text, problem_at timestamptz,
    problem_note text, ready_at timestamptz, shop_confirmed_at timestamptz, is_seed boolean NOT NULL DEFAULT false,
    ready_photo_path text, held_nudged_at timestamptz, held_admin_at timestamptz);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE, items_cents int NOT NULL,
    debt_cents int NOT NULL, amount_cents int NOT NULL, status text NOT NULL, next_attempt_at timestamptz);
  CREATE TABLE public.shop_delivery_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE,
    stripe_payment_intent_id text NOT NULL, reason text NOT NULL, refund_cents int NOT NULL);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text NOT NULL, source_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'open', title text NOT NULL DEFAULT 'Order from Ruth''s Bakery', pay_cents int NOT NULL DEFAULT 900,
    fee_cents int NOT NULL DEFAULT 0, raised_cents int NOT NULL DEFAULT 0, customer_id uuid, pickup_contact_id uuid, helpr_id uuid,
    picked_up_at timestamptz, delivered_at timestamptz, confirmed_at timestamptz, confirmed_by text, closed_at timestamptz, close_note text, updated_at timestamptz,
    stuck_stage text, seller_no_show_reported_at timestamptz, seller_no_show_answered_at timestamptz, seller_no_show_settled_at timestamptz,
    pickup_slot_start timestamptz, UNIQUE (source_kind, source_id));
  CREATE TABLE public.helpr_task_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL UNIQUE, helpr_id uuid,
    pay_cents int NOT NULL, fee_cents int NOT NULL, debt_cents int NOT NULL, amount_cents int NOT NULL, status text NOT NULL);
  CREATE TABLE public.task_log (task_id uuid, event text, note text);
  CREATE FUNCTION public.helpr_task_log(p_task uuid, p_event text, p_actor uuid, p_note text) RETURNS void LANGUAGE sql AS
    $$ INSERT INTO public.task_log VALUES (p_task, p_event, p_note) $$;
  INSERT INTO public.profiles (user_id) VALUES ('${ADMIN}'), ('${BUYER}'), ('${OWNER}'), ('${HELPR}');
`);
await db.exec([
  cutFn("20261021181118_helpr_delivery_payout_round_down.sql", "helpr_payout_round_down_cents"),
  cutFn("20261109224952_notices_card_fee_and_our_team.sql", "helpr_task_confirm"),
  cutFn("20261109224952_notices_card_fee_and_our_team.sql", "helpr_task_customer_confirm"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "helpr_task_source_event"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "shop_delivery_on_task_event"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "helpr_task_source_held"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "helpr_task_lock"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "shop_delivery_refund"),
  cutFn("20261106194913_shops_helpr_delivery.sql", "shop_delivery_reserved_cents"),
  cutFn("20261031181404_declutter_notices_name_the_item_sweep_remind_task.sql", "helpr_task_close"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shops_admin_pay_shop"),
  // The bodies this migration replaces, as they ship before it.
  cutFn("20261120203904_shops_no_id_check.sql", "shop_complete_handover"),
  cutFn("20261112073633_shops_audit_highs.sql", "shops_confirm_pickup"),
  cutFn("20261112073633_shops_audit_highs.sql", "shop_handover_sweep"),
].join("\n"));

let n = 100;
/** A fresh accepted order with its Helpr task in the given state. */
async function world({ status = "delivered", fulfillment = "helpr_delivers", stuck = null, pickedAgo = "1 hour", deliveredAgo = "25 hours",
  orderStatus = "accepted", task = true, porchPhotoAgo = null, unfilled = false } = {}) {
  const o = U(++n), t = U(++n);
  await db.query(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, fulfillment, handover_mode, ready_date, helpr_unfilled_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, current_date - $8::int, CASE WHEN $9 THEN now() - interval '3 days' END)`,
    [o, BUYER, OWNER, SHOP, orderStatus, fulfillment, porchPhotoAgo ? "porch" : "in_person", porchPhotoAgo ? 5 : 1, unfilled]);
  // The shop's ready photo (porch): the shop sweep's (a) clock starts here.
  if (porchPhotoAgo) {
    await db.query(`INSERT INTO public.shop_handovers (order_id, ready_at, ready_photo_path) VALUES ($1, now() - $2::interval, 'shop/ready.jpg')`, [o, porchPhotoAgo]);
  }
  if (task) {
    await db.query(`INSERT INTO public.helpr_tasks (id, source_kind, source_id, status, customer_id, pickup_contact_id, helpr_id, stuck_stage, picked_up_at, delivered_at)
      VALUES ($1, 'shop_delivery', $2, $3, $4, $5, $6, $7, CASE WHEN $3 IN ('picked_up', 'delivered') THEN now() - $8::interval END,
              CASE WHEN $3 = 'delivered' THEN now() - $9::interval END)`,
      [t, o, status, BUYER, OWNER, status === "open" ? null : HELPR, stuck, pickedAgo, deliveredAgo]);
  }
  return { o, t };
}
const as = async (uid, sql, params = []) => {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql, params)).rows, err: null }; } catch (e) { return { rows: [], err: e.message }; }
  finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
};
const state = async ({ o, t }) => (await db.query(`SELECT o.status AS order, t.status AS task,
    (SELECT count(*)::int FROM public.helpr_task_payouts p WHERE p.task_id = t.id) AS helpr_payouts,
    (SELECT count(*)::int FROM public.shop_payouts p WHERE p.order_id = o.id) AS shop_payouts,
    (SELECT count(*)::int FROM public.shop_delivery_refunds d WHERE d.order_id = o.id) AS delivery_refunds
  FROM public.shop_orders o LEFT JOIN public.helpr_tasks t ON t.source_id = o.id WHERE o.id = $1`, [o])).rows[0];

// The backfill's row: an order that already finished with its Helpr's task stuck at 'delivered' (the old bug).
const stuck = await world({ orderStatus: "handed_over" });

if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`OK   ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const paid = (s) => s?.order === "handed_over" && s?.task === "confirmed" && s?.helpr_payouts === 1 && s?.shop_payouts === 1;

// 1. The sweep's auto-confirm, 24 h after the drop-off.
const a = await world();
const ra = await as(null, `SELECT public.helpr_task_source_event($1, 'confirmed', 'auto') AS r`, [a.t]);
const sa = await state(a);
ok("SHO-251 the sweep: order finished, task confirmed, exactly one Helpr payout", !ra.err && paid(sa), ra.err ?? JSON.stringify(sa));
const ra2 = await as(null, `SELECT public.helpr_task_source_event($1, 'confirmed', 'auto') AS r`, [a.t]);
const sa2 = await state(a);
ok("SHO-251 a second sweep run changes nothing (still one payout)", !ra2.err && paid(sa2), ra2.err ?? JSON.stringify(sa2));
// 2. The buyer's task confirm.
const b = await world();
const rb = await as(BUYER, `SELECT public.helpr_task_customer_confirm($1) AS r`, [b.t]);
const sb = await state(b);
ok("SHO-251 the buyer's task confirm: the Helpr is paid once and the task confirmed", !rb.err && paid(sb), rb.err ?? JSON.stringify(sb));
// 3. The buyer's "I got it" on the shop card.
const c = await world();
const rc = await as(BUYER, `SELECT public.shops_confirm_pickup($1) AS r`, [c.o]);
const sc = await state(c);
ok("SHO-251 the buyer's 'I got it' (shops_confirm_pickup): the Helpr is paid once and the task confirmed", !rc.err && paid(sc), rc.err ?? JSON.stringify(sc));
// 4. The admin's "Pay the shop" on a reported problem.
const d = await world();
await db.query(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ($1, now(), 'Not at my door')`, [d.o]);
const rd = await as(ADMIN, `SELECT public.shops_admin_pay_shop($1, 'Photo shows it at the door') AS r`, [d.o]);
const sd = await state(d);
ok("SHO-251 admin 'Pay the shop' with a problem open: the Helpr is paid once and the task confirmed", !rd.err && paid(sd), rd.err ?? JSON.stringify(sd));
// 5. BUY-36: the buyer collected it from a Helpr who couldn't finish.
const e = await world({ status: "picked_up", stuck: "collecting" });
const re = await as(BUYER, `SELECT public.helpr_task_customer_confirm($1) AS r`, [e.t]);
const se = await state(e);
ok("SHO-251 the collecting path still finishes: order done, task failed, Helpr unpaid, delivery price back",
  !re.err && se?.order === "handed_over" && se?.task === "failed" && se?.helpr_payouts === 0 && se?.delivery_refunds === 1, re.err ?? JSON.stringify(se));
// 6. "I got it" before the pickup, and on the road.
const f = await world({ status: "accepted" });
const rf = await as(BUYER, `SELECT public.shops_confirm_pickup($1) AS r`, [f.o]);
const sf = await state(f);
ok("SHO-251 'I got it' before the Helpr picked it up is refused, nothing moves",
  /delivery_not_done/.test(rf.err ?? "") && sf?.order === "accepted" && sf?.task === "accepted" && sf?.shop_payouts === 0, rf.err ?? JSON.stringify(sf));
const g = await world({ status: "picked_up", pickedAgo: "1 hour" });
const rg = await as(BUYER, `SELECT public.shops_confirm_pickup($1) AS r`, [g.o]);
const sg = await state(g);
ok("SHO-251 'I got it' while the Helpr is on the road is refused (BUY-39)",
  /delivery_on_the_way/.test(rg.err ?? "") && sg?.order === "accepted" && sg?.shop_payouts === 0, rg.err ?? JSON.stringify(sg));
// 7. The sweep never pays the shop while the Helpr has not picked it up.
const h = await world({ status: "accepted" });
const rh = await as(null, `SELECT public.shop_complete_handover($1, 'auto') AS r`, [h.o]);
const sh = await state(h);
ok("SHO-251 an auto finish with the Helpr not there yet is refused (no shop payout)",
  /delivery_not_done/.test(rh.err ?? "") && sh?.order === "accepted" && sh?.shop_payouts === 0, rh.err ?? JSON.stringify(sh));
// 8. Admin decides a delivery nobody made.
const k = await world({ status: "accepted" });
await db.query(`INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES ($1, now(), 'Never came')`, [k.o]);
const rk = await as(ADMIN, `SELECT public.shops_admin_pay_shop($1, 'Buyer picked it up at the shop') AS r`, [k.o]);
const sk = await state(k);
ok("SHO-251 admin pay on a delivery nobody made: task cancelled, delivery price back, no Helpr pay",
  !rk.err && sk?.order === "handed_over" && sk?.task === "cancelled" && sk?.helpr_payouts === 0 && sk?.delivery_refunds === 1, rk.err ?? JSON.stringify(sk));
// 9. A plain pickup is unchanged.
const p = await world({ fulfillment: "pickup", task: false });
const rp = await as(BUYER, `SELECT public.shops_confirm_pickup($1) AS r`, [p.o]);
const sp = await state(p);
ok("SHO-251 a pickup order's 'I got it' finishes it as before", !rp.err && sp?.order === "handed_over" && sp?.shop_payouts === 1, rp.err ?? JSON.stringify(sp));
// 10. Review: the shop sweep's ready-photo clock never finishes a porch Helpr delivery.
const pa = await world({ status: "picked_up", pickedAgo: "40 hours", porchPhotoAgo: "49 hours" });
const pb = await world({ status: "delivered", pickedAgo: "3 hours", deliveredAgo: "2 hours", porchPhotoAgo: "49 hours" });
// Controls in the same run: a porch pickup and a delivery that went unfilled (now a pickup at the shop) still finish.
const pc = await world({ fulfillment: "pickup", task: false, porchPhotoAgo: "49 hours" });
const pd = await world({ status: "open", unfilled: true, porchPhotoAgo: "49 hours" });
const before = Number((await db.query(`SELECT count(*)::int AS c FROM public.cron_defects`)).rows[0].c);
const rs = await as(null, `SELECT public.shop_handover_sweep() AS r`);
const defects = Number((await db.query(`SELECT count(*)::int AS c FROM public.cron_defects`)).rows[0].c) - before;
const spa = await state(pa), spb = await state(pb), spc = await state(pc), spd = await state(pd);
const untouched = (s, task) => s?.order === "accepted" && s?.task === task && s?.helpr_payouts === 0 && s?.shop_payouts === 0;
ok("SHO-251 shop sweep, porch Helpr delivery 49 h after the ready photo, Helpr still holding it: nothing moves",
  !rs.err && untouched(spa, "picked_up"), rs.err ?? JSON.stringify(spa));
ok("SHO-251 shop sweep, porch Helpr delivery dropped off 2 h ago: nothing moves, the buyer keeps the 24 hours",
  !rs.err && untouched(spb, "delivered"), rs.err ?? JSON.stringify(spb));
ok("SHO-251 shop sweep logs no cron defect for an open Helpr delivery", defects === 0, `defects=${defects}`);
ok("SHO-251 control: the shop sweep still finishes a porch pickup and an unfilled delivery (2 auto)",
  !rs.err && spc?.order === "handed_over" && spc?.shop_payouts === 1 && spd?.order === "handed_over" && spd?.helpr_payouts === 0
    && rs.rows[0]?.r?.auto_handed_over === 2, rs.err ?? JSON.stringify({ r: rs.rows[0]?.r, spc, spd }));
// 11. An 'auto' finish before the 24 hours after the drop-off, or before the drop-off, is refused (the backstop).
const rpb = await as(null, `SELECT public.shop_complete_handover($1, 'auto') AS r`, [pb.o]);
const spb2 = await state(pb);
ok("SHO-251 auto finish 2 h after the drop-off is refused (too_soon), nothing moves",
  /too_soon/.test(rpb.err ?? "") && untouched(spb2, "delivered"), rpb.err ?? JSON.stringify(spb2));
const rpa = await as(null, `SELECT public.shop_complete_handover($1, 'auto') AS r`, [pa.o]);
const spa2 = await state(pa);
ok("SHO-251 auto finish with the Helpr still holding it is refused (delivery_not_done), nothing moves",
  /delivery_not_done/.test(rpa.err ?? "") && untouched(spa2, "picked_up"), rpa.err ?? JSON.stringify(spa2));
// The buyer's own "I got it" 2 h after the drop-off still works: the 24 hours only bind the clock.
const rpb3 = await as(BUYER, `SELECT public.shops_confirm_pickup($1) AS r`, [pb.o]);
ok("SHO-251 the buyer's 'I got it' 2 h after the drop-off still pays the Helpr once", !rpb3.err && paid(await state(pb)), rpb3.err ?? "");

// 12. The backfill.
const ss = await state(stuck);
ok("SHO-251 the backfill confirms and pays a Helpr whose shop order already finished, once (3 runs)",
  ss?.task === "confirmed" && ss?.helpr_payouts === 1, JSON.stringify(ss));

console.log(failed ? `\n${failed} FAILED` : "\nALL OK");
process.exit(failed ? 1 : 0);
