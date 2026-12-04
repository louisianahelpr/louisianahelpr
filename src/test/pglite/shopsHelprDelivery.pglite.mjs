#!/usr/bin/env node
/**
 * PGlite proof for 20261106194913_shops_helpr_delivery.sql, the MONEY part (Builder 5, 11-06): a Helpr delivery's
 * price follows Declutter's rules (declutter_close_paid_order, declutter_delivery_reserved_cents, row 40).
 *   - no Helpr took it ('unfilled'): one delivery refund (no_helpr), the order stays open as a pickup;
 *   - a refund of the order before the pickup gives the delivery back WITH the order (no second row);
 *   - a refund after a delivery refund, or after the Helpr picked it up, leaves the delivery out (reserved);
 *   - a late cancel or a no-show (nothing else refunded, the shop paid its items) gives the delivery back alone,
 *     unless the Helpr already picked it up: then the Helpr is paid (helpr_task_payouts) and nothing goes back;
 *   - the open task of a closed order is cancelled; the shop is never paid the Helpr's price;
 *   - the payout queues count the app's delivery refunds, so the charge still reads whole;
 *   - members cannot call any of the service functions.
 *   Parts 9-14 (20261203192728, the $5 rule, applied 3x over it): orders charged before it stay v1_per_mile and keep
 *   every old figure through accepted -> cancelled / refunded; a v2 order captures (newest shop_order_captured), its task
 *   takes no Helpr fee and pays the whole $5; unfilled and a late cancel give back the $5 (the delivery price only: the
 *   whole fee, its 25c on the delivery included, stays taxed like the items, lead 12-03), the cancel quote says the
 *   same, a later refund never gives it twice, and the order's refund reads tax on items + the whole fee.
 *   MIGRATION5_PATH=<planted copy> node src/test/pglite/shopsHelprDelivery.pglite.mjs   # RED on a broken copy
 *   Part 15 (20261203230657, applied 3x): the three notices sent with a delivery refund (unfilled, the close trigger's
 *   late cancel, an admin decision in shop_complete_handover) say the refund row's amount is coming back "for the
 *   delivery": $5.00 on v2, $12.00 on v1; never "the $X you paid for delivery".
 *   NOTICE_MIGRATION=skip node src/test/pglite/shopsHelprDelivery.pglite.mjs   # RED (part 15)
 *
 *   node src/test/pglite/shopsHelprDelivery.pglite.mjs                     # ALL PASS (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHelprDelivery.pglite.mjs  # RED
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shopsHelprDelivery.pglite.mjs
 *
 * Stub schema in the shape of shopsDelivery.pglite.mjs; check_function_bodies is off, so only what a test CALLS is
 * stubbed or cut. The functions whose behaviour is proved are cut verbatim from their newest CREATE.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const SLICE1 = readFileSync(url("20261106180902_shops_delivery.sql"), "utf8");
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261106194913_shops_helpr_delivery.sql"), "utf8");

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [BUYER, OWNER, HELPR, SHOP] = [1, 11, 21, 91].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.test_accounts WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501';
  END IF;
END $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT auth.uid() $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid)
RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message) VALUES (p_user, p_title, p_message) $$;
CREATE FUNCTION public.declutter_consume_fee_debt(p_seller uuid, p_ref text, p_max int) RETURNS int LANGUAGE sql AS $$ SELECT 0 $$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid UNIQUE, name text, daily_order_cap smallint,
  pin_lat numeric(8,5) NOT NULL, pin_lng numeric(8,5) NOT NULL, updated_at timestamptz);
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid NOT NULL, line1 text NOT NULL,
  line2 text, city text NOT NULL, postal_code text NOT NULL);
CREATE TABLE public.shop_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid,
  status text NOT NULL DEFAULT 'awaiting_hold', close_reason text, ready_date date NOT NULL DEFAULT '2026-12-01',
  items_cents int NOT NULL, premium_cents int NOT NULL, tax_cents int NOT NULL DEFAULT 0, total_cents int NOT NULL,
  card_fee_cents int, setup_fee_cents int NOT NULL DEFAULT 0, setup_fee_state text,
  stripe_checkout_session_id text UNIQUE, stripe_payment_intent_id text UNIQUE, payment_livemode boolean,
  is_seed boolean NOT NULL DEFAULT false, held_at timestamptz, accept_by timestamptz, accepted_at timestamptz,
  captured_at timestamptz, handed_over_at timestamptz, closed_at timestamptz,
  handover_mode text NOT NULL DEFAULT 'in_person',
  CONSTRAINT shop_orders_total CHECK (total_cents = items_cents + premium_cents + tax_cents));
CREATE FUNCTION public.shop_day_count(uuid, date, text[]) RETURNS int LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, confirmed_how text,
  problem_at timestamptz, problem_note text, ready_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE, items_cents int NOT NULL,
  debt_cents int NOT NULL, amount_cents int NOT NULL, status text NOT NULL, next_attempt_at timestamptz, attempts int NOT NULL DEFAULT 0,
  CONSTRAINT shop_payouts_amount CHECK (amount_cents = items_cents - debt_cents AND amount_cents >= 0));
CREATE TABLE public.shop_hand_refunds (order_id uuid, failed_at timestamptz, outcome text);
CREATE FUNCTION public.shop_order_free_cancel_until(uuid) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT now() - interval '1 hour' $$;
CREATE FUNCTION public.shop_lock_open_charged_order(p_order uuid, p_x boolean) RETURNS public.shop_orders LANGUAGE sql AS
  $$ SELECT * FROM public.shop_orders WHERE id = p_order $$;
CREATE FUNCTION public.shop_give_strike(uuid, text, text, uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
-- Declutter's Helpr task, in the columns these functions read (20261017055505:74-140 and later ALTERs).
CREATE TABLE public.helpr_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text NOT NULL CONSTRAINT helpr_tasks_source_kind_check
  CHECK (source_kind IN ('declutter_delivery')), source_id uuid NOT NULL, status text NOT NULL DEFAULT 'open',
  size text NOT NULL DEFAULT 'small', title text NOT NULL DEFAULT 'Order', pay_cents int NOT NULL, fee_cents int NOT NULL,
  raised_cents int NOT NULL DEFAULT 0, customer_id uuid, pickup_contact_id uuid, helpr_id uuid,
  pickup_slot_start timestamptz, picked_up_at timestamptz, latest_pickup_at timestamptz, open_until timestamptz,
  confirmed_at timestamptz, confirmed_by text, closed_at timestamptz, close_note text, updated_at timestamptz,
  stuck_stage text, seller_no_show_reported_at timestamptz, seller_no_show_answered_at timestamptz,
  seller_no_show_settled_at timestamptz, UNIQUE (source_kind, source_id));
CREATE TABLE public.helpr_task_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL UNIQUE, helpr_id uuid, pay_cents int NOT NULL,
  fee_cents int NOT NULL, debt_cents int NOT NULL, amount_cents int NOT NULL, status text NOT NULL,
  attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.task_log (task_id uuid, event text, note text);
-- The order's own refund row, in the columns shop_refund_executed and the recorded sum read (20261019071055).
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE,
  stripe_payment_intent_id text NOT NULL, reason text NOT NULL, refund_cents int NOT NULL, status text NOT NULL DEFAULT 'pending',
  stripe_refund_id text, attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(), last_error text,
  executed_at timestamptz);
-- What helpr_task_payouts_due joins for a Declutter task (empty here: only shop tasks are read).
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, stripe_payment_intent_id text);
CREATE TABLE public.declutter_delivery_raises (id uuid PRIMARY KEY, task_id uuid, status text, stripe_payment_intent_id text,
  raise_cents int, applied_at timestamptz);
CREATE TABLE public.helpr_task_tips (id uuid PRIMARY KEY, task_id uuid, held boolean, payment_status text, payout_transfer_id text,
  stripe_payment_intent_id text, tip_cents int, paid_at timestamptz);
CREATE FUNCTION public.declutter_order_refunds_recorded_cents(uuid) RETURNS int LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_order_gift_net_cents(uuid) RETURNS int LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.helpr_task_log(p_task uuid, p_event text, p_actor uuid, p_note text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.task_log VALUES (p_task, p_event, p_note) $$;
`;

const REAL = [
  cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_distance_m"),
  cutFn("20261101175628_declutter_delivery_price_6_plus_150.sql", "declutter_delivery_price_cents"),
  cutFn("20261018211820_shops_handover_payout.sql", "shop_money_rows_seed"),
  cutFn("20261021181118_helpr_delivery_payout_round_down.sql", "helpr_payout_round_down_cents"),
  cutFn("20261014224914_declutter_slice3b_payments.sql", "declutter_card_fee_estimate"),
  cutFn("20261102040952_declutter_card_fee_prorated.sql", "declutter_card_fee_left"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shop_refund_fee_policy"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shop_refund_tax_kept"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shop_refund_amounts"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shop_order_unaccounted_hand_refund"),
  cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shop_payouts_due"),
  cutFn("20261103111244_money_webhooks_not_found_is_404.sql", "shop_refund_executed"),
  cutFn("20261103091013_shops_promotions_team_message_not_found_is_404.sql", "shops_order_cancel_quote"),
  cutFn("20261031231150_helpr_delivery_cant_finish.sql", "helpr_task_confirm"),
  cutFn("20261031181404_declutter_notices_name_the_item_sweep_remind_task.sql", "helpr_task_close"),
  cutFn("20261103162420_q2390_handover_paid_refund_shop_cancel_photo_no_show_decline_not_found_is_404.sql", "shops_report_no_show"),
].join("\n");
const ROUTED = readFileSync(url("20261104105545_declutter_road_miles_routed.sql"), "utf8").split("-- Q807:")[0];

const db = new PGlite();
await db.exec("SET check_function_bodies = off;");
await db.exec(SCHEMA);
await db.exec(REAL);
await db.exec(ROUTED);
await db.exec(SLICE1);
const skip = process.env.NEW_MIGRATION === "skip";
if (!skip) for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, label) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
};
const svc = async (sql) => {
  try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message ?? e), code: e.code }; }
};
async function as(role, uid, sql) {
  try {
    await db.exec(`SET request.jwt.claim.sub = '${uid ?? ""}'; SET ROLE ${role};`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e), code: e.code };
  } finally {
    await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`);
  }
}
const one = (r) => (Array.isArray(r) && r[0] ? Object.values(r[0])[0] : undefined);
const refused = (r, re) => !Array.isArray(r) && re.test(r.error);

await db.exec(`
  INSERT INTO auth.users (id) VALUES ('${BUYER}'), ('${OWNER}'), ('${HELPR}');
  INSERT INTO public.test_accounts (user_id) VALUES ('${BUYER}'), ('${OWNER}');
  INSERT INTO public.profiles (user_id, stripe_account_id) VALUES ('${OWNER}', 'acct_1'), ('${HELPR}', 'acct_h');
  INSERT INTO public.shops (id, owner_id, name, pin_lat, pin_lng) VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes', 30.22, -92.02);
  INSERT INTO public.shop_pickup_addresses (shop_id, owner_id, line1, city, postal_code) VALUES ('${SHOP}', '${OWNER}', '12 Oak St', 'Lafayette', '70501');`);

// A charged Helpr order as shop-checkout + capture leave it: items $20, fee $1.70, delivery 4 mi = $6 + $6 = $12.
const DELIVERY = 1200;
let n = 0;
async function helprOrder(taskStatus) {
  n++;
  const o = one(await svc(`
    INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents, card_fee_cents)
    VALUES ('${BUYER}', '${OWNER}', '${SHOP}', 2000, 170, 2170, 93) RETURNING id`));
  // As shop_set_order_helpr_delivery leaves it (before the Stripe page: the delivery freezes after).
  const set = await svc(`UPDATE public.shop_orders SET fulfillment = 'helpr_delivers', delivery_cents = ${DELIVERY},
      delivery_miles = 4, total_cents = total_cents + ${DELIVERY} WHERE id = '${o}' RETURNING id`);
  const charged = await svc(`UPDATE public.shop_orders SET status = 'accepted', captured_at = now(), stripe_payment_intent_id = 'pi_${n}'
      WHERE id = '${o}' RETURNING id`);
  if (!Array.isArray(set) || !Array.isArray(charged)) console.log("  (helpr order not set:", set.error ?? charged.error, ")");
  let t = null;
  if (taskStatus) {
    t = one(await svc(`INSERT INTO public.helpr_tasks (source_kind, source_id, status, pay_cents, fee_cents, customer_id,
        pickup_contact_id, helpr_id) VALUES ('shop_delivery', '${o}', '${taskStatus}', ${DELIVERY}, 130, '${BUYER}', '${OWNER}',
        ${taskStatus === "open" ? "NULL" : `'${HELPR}'`}) RETURNING id`));
  }
  return { o, t };
}
const deliveryRefunds = async (o) => svc(`SELECT reason, refund_cents, status FROM public.shop_delivery_refunds WHERE order_id = '${o}'`);
const taskStatus = async (t) => one(await svc(`SELECT status FROM public.helpr_tasks WHERE id = '${t}'`));
const amounts = async (o, reason) => (await svc(`SELECT * FROM public.shop_refund_amounts('${o}', '${reason}')`))[0] ?? {};

// --- 1. no Helpr took it (Declutter row 40)
{
  const { o, t } = await helprOrder("open");
  const r = await svc(`SELECT public.shop_delivery_on_task_event('${o}', '${t}', 'unfilled', 'auto') AS r`);
  ok(Array.isArray(r), `the unfilled event runs (${JSON.stringify(r)})`);
  const rows = await deliveryRefunds(o);
  ok(Array.isArray(rows) && rows.length === 1 && rows[0].reason === "no_helpr" && rows[0].refund_cents === DELIVERY,
    `unfilled writes ONE delivery refund of the whole $12 (${JSON.stringify(rows)})`);
  await svc(`SELECT public.shop_delivery_on_task_event('${o}', '${t}', 'unfilled', 'auto')`);
  ok((await deliveryRefunds(o)).length === 1, "a second unfilled event writes no second refund");
  const st = (await svc(`SELECT status, helpr_unfilled_at IS NOT NULL AS u FROM public.shop_orders WHERE id = '${o}'`))[0];
  ok(st?.status === "accepted" && st?.u === true, "the order stays open as a pickup at the shop");
  const a = await amounts(o, "shop_cancelled");
  ok(a.paid_cents === 2170 && a.refund_cents === 2170, `a later full refund leaves the delivery out: refund ${a.refund_cents} of ${a.paid_cents} (not ${2170 + DELIVERY})`);
  ok(one(await svc(`SELECT public.shop_order_refunds_recorded_cents('${o}')`)) === 0, "a pending delivery refund is not yet recorded on the charge");
  const rid = one(await svc(`SELECT id FROM public.shop_delivery_refunds WHERE order_id = '${o}'`));
  ok(one(await svc(`SELECT public.shop_delivery_refund_executed('${rid}', 're_1', true, NULL)`)) === "succeeded", "the money step records the refund");
  ok(one(await svc(`SELECT public.shop_order_refunds_recorded_cents('${o}')`)) === DELIVERY, "a sent delivery refund counts as recorded on the charge");
  ok(refused(await svc(`SELECT public.shop_delivery_refund_executed('${rid}', 'nope', true, NULL)`), /invalid_refund/), "a success needs a Stripe refund id");
  // The shop's payout of this order reads the recorded refund, so declutter-money finds the charge whole.
  await svc(`UPDATE public.shop_orders SET status = 'handed_over' WHERE id = '${o}'`);
  await svc(`INSERT INTO public.shop_payouts (order_id, items_cents, debt_cents, amount_cents, status, next_attempt_at) VALUES ('${o}', 2000, 0, 2000, 'pending', now() - interval '1 minute')`);
  const due = await svc(`SELECT order_id, refunds_recorded_cents FROM public.shop_payouts_due(50) WHERE order_id = '${o}'`);
  ok(Array.isArray(due) && due[0]?.refunds_recorded_cents === DELIVERY, `shop_payouts_due carries the recorded delivery refund (${JSON.stringify(due)})`);
  // Stripe later fails that refund (charge.refund.updated): the row reopens for a new send and stops counting.
  ok(one(await svc(`SELECT public.shop_delivery_refund_reversed('${rid}', 're_other', 'failed')`)) === "unchanged", "another refund id reopens nothing");
  ok(one(await svc(`SELECT public.shop_delivery_refund_reversed('${rid}', 're_1', 'failed: lost')`)) === "reopened", "the recorded refund's failure reopens the row");
  const back = (await svc(`SELECT status, attempts, stripe_refund_id FROM public.shop_delivery_refunds WHERE id = '${rid}'`))[0];
  ok(back?.status === "failed" && back?.attempts === 1 && back?.stripe_refund_id === null, `due again under a new key (${JSON.stringify(back)})`);
  ok(one(await svc(`SELECT public.shop_order_refunds_recorded_cents('${o}')`)) === 0, "a failed refund is no longer counted on the charge");
  ok(Array.isArray(await svc(`SELECT 1 FROM public.shop_delivery_refunds_due(50) WHERE refund_id = '${rid}'`))
     && (await svc(`SELECT 1 FROM public.shop_delivery_refunds_due(50) WHERE refund_id = '${rid}'`)).length === 1, "declutter-money picks it up again");
}

// --- 2. a refund of the order before the pickup: the delivery goes back WITH the order
{
  const { o, t } = await helprOrder("accepted");
  const a = await amounts(o, "shop_cancelled");
  ok(a.paid_cents === 2170 + DELIVERY && a.refund_cents === 2170 + DELIVERY, `before the pickup a shop cancel refunds everything, delivery included (${a.refund_cents})`);
  await svc(`UPDATE public.shop_orders SET status = 'refunded', close_reason = 'shop_cancelled' WHERE id = '${o}'`);
  ok(await taskStatus(t) === "cancelled", "the booked task is cancelled (no Helpr drives to a closed order)");
  ok((await deliveryRefunds(o)).length === 0, "no separate delivery refund: it is inside the order's refund");
  ok(one(await svc(`SELECT count(*)::int FROM public.helpr_task_payouts WHERE task_id = '${t}'`)) === 0, "the Helpr who never picked up is not paid");
}

// --- 3. a refund after the Helpr picked it up: the Helpr is paid, the delivery is reserved
{
  const { o, t } = await helprOrder("picked_up");
  const a = await amounts(o, "problem_shop_fault");
  ok(a.paid_cents === 2170 && a.refund_cents === 2170, `after the pickup the refund leaves the Helpr's $12 out (${a.refund_cents})`);
  await svc(`UPDATE public.shop_orders SET status = 'refunded', close_reason = 'problem_shop_fault' WHERE id = '${o}'`);
  ok(await taskStatus(t) === "confirmed", "the Helpr's trip is confirmed by 'admin'");
  const p = (await svc(`SELECT amount_cents, status FROM public.helpr_task_payouts WHERE task_id = '${t}'`))[0];
  const take = one(await svc(`SELECT public.helpr_payout_round_down_cents(${DELIVERY - 130})`));
  ok(take > 0 && p?.amount_cents === take && p?.status === "pending",
    `the Helpr is owed the price less the Helpr fee, Declutter's round-down (${JSON.stringify(p)}, expected ${take})`);
  ok((await deliveryRefunds(o)).length === 0, "nothing of the delivery goes back");
  // Money review BLOCK on ab7172ee77: once Stripe confirms the order's refund, the Helpr's payout still reads the charge
  // whole (amount_refunded 2170 = recorded 2170), so the trip is paid from what is left of it.
  const rf = one(await svc(`INSERT INTO public.shop_refunds (order_id, stripe_payment_intent_id, reason, refund_cents)
      SELECT '${o}', stripe_payment_intent_id, 'problem_shop_fault', ${a.refund_cents} FROM public.shop_orders WHERE id = '${o}' RETURNING id`));
  const pend = await svc(`SELECT refunds_recorded_cents FROM public.helpr_task_payouts_due(50) WHERE task_id = '${t}'`);
  ok(Array.isArray(pend) && pend[0]?.refunds_recorded_cents === 0, `a pending order refund is not recorded yet (${JSON.stringify(pend)})`);
  ok(one(await svc(`SELECT public.shop_refund_executed('${rf}', 're_order_${n}', true, NULL)`)) === "succeeded", "Stripe confirms the order's refund");
  const due = await svc(`SELECT refunds_recorded_cents, transfer_group, payment_intent_id FROM public.helpr_task_payouts_due(50) WHERE task_id = '${t}'`);
  ok(Array.isArray(due) && due[0]?.refunds_recorded_cents === 2170 && due[0]?.transfer_group === `shop_order_${o}` && due[0]?.payment_intent_id === `pi_${n}`,
    `the Helpr's payout counts the order's refund as recorded, from the shop order's charge (${JSON.stringify(due)})`);
  ok(refused(await svc(`SELECT public.shop_delivery_refund('${o}', 'delivery_not_done')`), /delivery_made/), "a delivery refund is refused once the Helpr made the trip");
}

// --- 4. a late cancel before the pickup: the shop is paid its items, the delivery goes back alone
{
  const { o, t } = await helprOrder("accepted");
  const q = await as("authenticated", BUYER, `SELECT public.shops_order_cancel_quote('${o}') AS q`);
  const qq = Array.isArray(q) ? q[0].q : q;
  ok(qq?.free === false && qq?.refund_cents === DELIVERY && qq?.kept_cents === 2170, `the late-cancel quote shows the delivery coming back (${JSON.stringify(qq)})`);
  await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${o}'`);
  const owed = one(await svc(`SELECT public.shop_owe_shop('${o}')`));
  ok(owed === 2000, `the shop is owed its items only, never the Helpr's price (${owed})`);
  ok(await taskStatus(t) === "cancelled", "the booked task is cancelled");
  const rows = await deliveryRefunds(o);
  ok(Array.isArray(rows) && rows.length === 1 && rows[0].reason === "delivery_not_done" && rows[0].refund_cents === DELIVERY,
    `the delivery nobody made goes back (${JSON.stringify(rows)})`);
  const note = one(await svc(`SELECT message FROM public.notifications WHERE user_id = '${BUYER}' AND title = 'Delivery money coming back' ORDER BY id LIMIT 1`));
  ok(typeof note === "string" && note.includes("$12.00"), `the buyer is told the $12 comes back (${note})`);
}

// --- 5. a late cancel after the pickup: the Helpr is paid, nothing goes back
{
  const { o, t } = await helprOrder("delivered");
  await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${o}'`);
  ok(await taskStatus(t) === "confirmed", "the Helpr who delivered is confirmed");
  ok((await deliveryRefunds(o)).length === 0, "no delivery refund after the trip was made");
  ok(one(await svc(`SELECT public.shop_delivery_reserved_cents('${o}')`)) === DELIVERY, "the delivery is reserved");
}

// --- 6. a no-show reported by the shop: as a late cancel
{
  const { o, t } = await helprOrder("open");
  await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_no_show' WHERE id = '${o}'`);
  ok(await taskStatus(t) === "cancelled", "a no-show cancels the open task");
  ok((await deliveryRefunds(o))[0]?.reason === "delivery_not_done", "a no-show gives the delivery back");
}

// --- 7. what is NOT a Helpr delivery is untouched
{
  const o = one(await svc(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents, status,
      captured_at, stripe_payment_intent_id) VALUES ('${BUYER}', '${OWNER}', '${SHOP}', 2000, 170, 2170, 'accepted', now(), 'pi_pickup') RETURNING id`));
  ok(refused(await svc(`SELECT public.shop_delivery_refund('${o}', 'no_helpr')`), /no_delivery_fee/), "a pickup order has no delivery refund");
  await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${o}'`);
  ok((await deliveryRefunds(o)).length === 0, "a late cancel of a pickup order writes nothing");
  ok((await amounts(o, "shop_cancelled")).refund_cents === 2170, "a pickup order's refund is unchanged");
}

// --- 8. the service functions are not members'
for (const fn of ["shop_delivery_refund(uuid, text)", "shop_delivery_refund_executed(uuid, text, boolean, text)",
                  "shop_delivery_refunds_due(integer)", "shop_delivery_reserved_cents(uuid)", "shop_order_refunds_recorded_cents(uuid)"]) {
  const r = await svc(`SELECT has_function_privilege('authenticated', 'public.${fn}', 'EXECUTE') AS m,
                              has_function_privilege('anon', 'public.${fn}', 'EXECUTE') AS a`);
  ok(Array.isArray(r) && r[0].m === false && r[0].a === false, `members and anon cannot call ${fn}`);
}
const tbl = await svc(`SELECT has_table_privilege('authenticated', 'public.shop_delivery_refunds', 'SELECT') AS s`);
ok(Array.isArray(tbl) && tbl[0].s === false, "members cannot read shop_delivery_refunds");


// ============================================================================================================
// 9-14. 20261203192728_shops_helpr_delivery_5_flat.sql (owner 12-03, "5 per package delivery") over this one, applied
// 3x, with the newest shop_order_captured (20261112095500) and shop_refund_amounts (20261118060158). Every order made
// above exists when it runs, so it is 'v1_per_mile'; orders made after are 'v2' ($5 within 5 miles, the buyer fee on
// items + delivery, no Helpr fee). MIGRATION5_PATH=<planted copy> runs a broken copy (vacuity).
// ============================================================================================================
const MIGRATION5 = readFileSync(process.env.MIGRATION5_PATH ?? url("20261203192728_shops_helpr_delivery_5_flat.sql"), "utf8");
if (!skip) {
  // Three v1 Helpr orders charged before the $5 rule, each with a booked task (the "old rows").
  const old = [];
  for (const st of ["accepted", "accepted", "open"]) old.push(await helprOrder(st));
  // Three more for part 15 (the notice sites on a v1 order): unfilled, late cancel, admin decision.
  const old15 = [];
  for (const st of ["open", "accepted", "open"]) old15.push(await helprOrder(st));
  await db.exec(`
    ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS payment_plan text NOT NULL DEFAULT 'full',
      ADD COLUMN IF NOT EXISTS balance_cents int, ADD COLUMN IF NOT EXISTS deposit_cents int,
      ADD COLUMN IF NOT EXISTS balance_captured_at timestamptz, ADD COLUMN IF NOT EXISTS balance_payment_intent_id text,
      ADD COLUMN IF NOT EXISTS balance_card_fee_cents int, ADD COLUMN IF NOT EXISTS is_digital boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS capture_last_error text;
    ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS pickup_area text, ADD COLUMN IF NOT EXISTS pickup_address text,
      ADD COLUMN IF NOT EXISTS pickup_lat numeric, ADD COLUMN IF NOT EXISTS pickup_lng numeric,
      ADD COLUMN IF NOT EXISTS dropoff_area text, ADD COLUMN IF NOT EXISTS dropoff_address text,
      ADD COLUMN IF NOT EXISTS dropoff_lat numeric, ADD COLUMN IF NOT EXISTS dropoff_lng numeric,
      ADD COLUMN IF NOT EXISTS trip_miles int, ADD COLUMN IF NOT EXISTS dropoff_code text,
      ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false;
    CREATE TABLE public.shop_order_lines (order_id uuid, kind text, line_cents int);
    CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents int, is_seed boolean);
    CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
    CREATE TABLE IF NOT EXISTS public.declutter_route_health (id boolean PRIMARY KEY DEFAULT true, miss_until timestamptz);
    UPDATE public.shops SET helpr_delivery = true WHERE id = '${SHOP}';
    UPDATE public.shop_pickup_addresses SET lat = 30.22412, lng = -92.01987, point_at = now() WHERE shop_id = '${SHOP}';
    DROP FUNCTION IF EXISTS public.shop_refund_amounts(uuid, text);
  `);
  await db.exec([
    cutFn("20261106212437_shops_custom_deposit_split.sql", "shop_order_balance_open"),
    cutFn("20261107162454_shops_custom_two_charge_payout.sql", "shop_order_two_charges"),
    cutFn("20261118060158_shops_refund_tax_on_taxed_base.sql", "shop_refund_tax_kept_on_base"),
    cutFn("20261118060158_shops_refund_tax_on_taxed_base.sql", "shop_refund_amounts"),
    cutFn("20261112095500_shops_card_fee_without_setup_fee.sql", "shop_order_captured"),
    cutFn("20261020024605_shipping_s1_data_model.sql", "declutter_buyer_fee_cents_ship"),
    cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_fee_cents"),
  ].join("\n"));
  const m5 = [];
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION5); m5.push("ok"); } catch (e) { m5.push(String(e.message)); }
  }
  ok(m5.every((r) => r === "ok"), `the $5 migration applies 3x over the 11-06 one (${m5})`);

  // --- 9. the v1 rows keep every rule they were charged under
  {
    const rules = await svc(`SELECT DISTINCT delivery_price_rule AS r FROM public.shop_orders`);
    ok(Array.isArray(rules) && rules.length === 1 && rules[0].r === "v1_per_mile", `every order charged before it is v1_per_mile (${JSON.stringify(rules)})`);
    const [a, b, c] = old;
    // A: unfilled -> the delivery price alone, exactly as before.
    await svc(`SELECT public.shop_delivery_on_task_event('${c.o}', '${c.t}', 'unfilled', 'auto')`);
    const ra = await deliveryRefunds(c.o);
    ok(Array.isArray(ra) && ra[0]?.refund_cents === DELIVERY && ra[0]?.reason === "no_helpr", `v1 unfilled still refunds the $12 alone (${JSON.stringify(ra)})`);
    ok(one(await svc(`SELECT public.shop_delivery_reserved_cents('${c.o}')`)) === DELIVERY, "v1 reserved is still the delivery price");
    ok((await amounts(c.o, "shop_cancelled")).refund_cents === 2170, "v1 later full refund still leaves the $12 out (2170)");
    // B: the late-cancel quote, then the cancel: no CHECK fires, $12 back, the shop owed its items.
    const q = await as("authenticated", BUYER, `SELECT public.shops_order_cancel_quote('${b.o}') AS q`);
    const qq = Array.isArray(q) ? q[0].q : q;
    ok(qq?.refund_cents === DELIVERY && qq?.kept_cents === 2170, `v1 late-cancel quote unchanged: $12 back, 2170 kept (${JSON.stringify(qq)})`);
    const cx = await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${b.o}' RETURNING status`);
    ok(Array.isArray(cx) && cx[0]?.status === "cancelled", `a v1 order still moves accepted -> cancelled under the new CHECKs (${JSON.stringify(cx)})`);
    const rb = await deliveryRefunds(b.o);
    ok(Array.isArray(rb) && rb[0]?.refund_cents === DELIVERY && rb[0]?.reason === "delivery_not_done", `v1 late cancel still refunds $12 (${JSON.stringify(rb)})`);
    ok(one(await svc(`SELECT public.shop_owe_shop('${b.o}')`)) === 2000, "v1 late cancel: the shop is owed its items, as before");
    // A: accepted -> refunded (the shop's fault): the whole order back, delivery included, no CHECK fires.
    const aa = await amounts(a.o, "shop_cancelled");
    ok(aa.refund_cents === 2170 + DELIVERY, `v1 refund before pickup still gives everything back (${aa.refund_cents})`);
    const rf = await svc(`UPDATE public.shop_orders SET status = 'refunded', close_reason = 'shop_cancelled' WHERE id = '${a.o}' RETURNING status`);
    ok(Array.isArray(rf) && rf[0]?.status === "refunded", `a v1 order still moves accepted -> refunded (${JSON.stringify(rf)})`);
    ok(await taskStatus(a.t) === "cancelled", "and its booked task is cancelled");
    ok(one(await svc(`SELECT fee_cents FROM public.helpr_tasks WHERE id = '${a.t}'`)) === 130, "a v1 task keeps its Helpr fee");
  }

  // A v2 Helpr order as shop-checkout leaves it: frozen pickup, then shop_set_order_helpr_delivery's result
  // (3 mi, $5, fee on items + delivery), the drop-off row, accepted; then shop_order_captured.
  const V2_DELIVERY = 500;
  const v2fee = (items, d) => Math.round((items + d) * 0.05) + 70;
  // The 5% the v2 fee takes on the $5 delivery: it stays in the fee (taxed like the items) and never goes back with a
  // delivery refund (lead 12-03: no sales-tax change without the owner's OK).
  const SHARE = v2fee(2000, V2_DELIVERY) - (Math.round(2000 * 0.05) + 70);
  let v = 0;
  async function v2Order({ tax = 0 } = {}) {
    v++;
    const o = one(await svc(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, items_cents, premium_cents, tax_cents, total_cents)
      VALUES ('${BUYER}', '${OWNER}', '${SHOP}', 2000, 170, ${tax}, ${2170 + tax}) RETURNING id`));
    const fee = v2fee(2000, V2_DELIVERY);
    const set = await svc(`UPDATE public.shop_orders SET fulfillment = 'helpr_delivers', delivery_cents = ${V2_DELIVERY}, delivery_miles = 3,
        premium_cents = ${fee}, total_cents = ${2000 + fee + tax + V2_DELIVERY} WHERE id = '${o}' RETURNING delivery_price_rule`);
    await svc(`INSERT INTO public.shop_order_delivery_addresses (order_id, buyer_id, line1, city, postal_code, lat, lng)
        VALUES ('${o}', '${BUYER}', '100 Main St', 'Lafayette', '70501', 30.2400, -92.0300)`);
    await svc(`UPDATE public.shop_orders SET status = 'accepted', stripe_payment_intent_id = 'pi_v2_${v}' WHERE id = '${o}'`);
    const cap = await svc(`SELECT public.shop_order_captured('${o}', 100) AS r`);
    const t = one(await svc(`SELECT id FROM public.helpr_tasks WHERE source_kind = 'shop_delivery' AND source_id = '${o}'`));
    return { o, t, rule: Array.isArray(set) ? set[0]?.delivery_price_rule : set.error, cap: Array.isArray(cap) ? cap[0].r : cap };
  }

  // --- 10. capture opens the task with no Helpr fee; unfilled gives back the delivery price ($5) only
  {
    const { o, t, rule, cap } = await v2Order();
    ok(rule === "v2" && cap?.result === "captured", `a new Helpr order is v2 and captures (${rule}, ${JSON.stringify(cap)})`);
    const task = (await svc(`SELECT pay_cents, fee_cents FROM public.helpr_tasks WHERE id = '${t}'`))[0];
    ok(task?.pay_cents === V2_DELIVERY && task?.fee_cents === 0, `shop_delivery_open_task: pay $5, Helpr fee 0 (${JSON.stringify(task)})`);
    // The Helpr's pay screens show take_home_cents = helpr_payout_round_down_cents(pay_cents - fee_cents)
    // (helpr_tasks_open_near and the Helpr's own list): one figure, no fee row; on a v2 shop task it is the whole $5.
    ok(one(await svc(`SELECT public.helpr_payout_round_down_cents(pay_cents - fee_cents) FROM public.helpr_tasks WHERE id = '${t}'`)) === 500,
      "the take-home the Helpr sees on a v2 shop task is $5.00");
    ok(SHARE === 25, `fixture: the fee share on a $5 delivery is 25c (${SHARE})`);
    await svc(`SELECT public.shop_delivery_on_task_event('${o}', '${t}', 'unfilled', 'auto')`);
    const rows = await deliveryRefunds(o);
    ok(Array.isArray(rows) && rows.length === 1 && rows[0].reason === "no_helpr" && rows[0].refund_cents === V2_DELIVERY,
      `v2 unfilled refunds the $5 delivery price, not the fee's 25c on it: 500 (${JSON.stringify(rows)})`);
    ok(one(await svc(`SELECT public.shop_delivery_reserved_cents('${o}')`)) === V2_DELIVERY, "v2 reserved is the delivery price (500)");
    const paid = 2000 + v2fee(2000, V2_DELIVERY) + V2_DELIVERY;
    const a = await amounts(o, "shop_cancelled");
    ok(a.paid_cents === paid - V2_DELIVERY && a.refund_cents === paid - V2_DELIVERY,
      `a later full refund leaves the 500 out and gives the whole fee back: ${a.refund_cents} + 500 = ${paid} paid, never more`);
    const st = (await svc(`SELECT status, helpr_unfilled_at IS NOT NULL AS u FROM public.shop_orders WHERE id = '${o}'`))[0];
    ok(st?.status === "accepted" && st?.u === true, "the v2 order stays open as a pickup (no CHECK fires)");
  }

  // --- 11. a late cancel before the pickup: the quote and the refund both say the delivery price
  {
    const { o, t } = await v2Order();
    await svc(`UPDATE public.helpr_tasks SET status = 'accepted', helpr_id = '${HELPR}' WHERE id = '${t}'`);
    const q = await as("authenticated", BUYER, `SELECT public.shops_order_cancel_quote('${o}') AS q`);
    const qq = Array.isArray(q) ? q[0].q : q;
    const paid = 2000 + v2fee(2000, V2_DELIVERY) + V2_DELIVERY;
    ok(qq?.refund_cents === V2_DELIVERY && qq?.kept_cents === paid - V2_DELIVERY,
      `v2 late-cancel quote: 500 back, ${paid - 500} kept (${JSON.stringify(qq)})`);
    const cx = await svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${o}' RETURNING status`);
    ok(Array.isArray(cx) && cx[0]?.status === "cancelled", `a v2 order moves accepted -> cancelled (${JSON.stringify(cx)})`);
    const rows = await deliveryRefunds(o);
    ok(Array.isArray(rows) && rows[0]?.reason === "delivery_not_done" && rows[0]?.refund_cents === qq?.refund_cents,
      `the refund written is the quote (${JSON.stringify(rows)})`);
    ok(await taskStatus(t) === "cancelled", "the booked v2 task is cancelled");
    ok(one(await svc(`SELECT public.shop_owe_shop('${o}')`)) === 2000, "the shop is owed its items only");
  }

  // --- 12. the Helpr makes the trip: paid the whole $5; a later refund keeps the delivery out
  {
    const { o, t } = await v2Order();
    await svc(`UPDATE public.helpr_tasks SET status = 'picked_up', helpr_id = '${HELPR}' WHERE id = '${t}'`);
    await svc(`UPDATE public.shop_orders SET status = 'refunded', close_reason = 'problem_shop_fault' WHERE id = '${o}'`);
    ok(await taskStatus(t) === "confirmed", "the v2 Helpr's trip is confirmed by 'admin'");
    const p = (await svc(`SELECT pay_cents, fee_cents, amount_cents FROM public.helpr_task_payouts WHERE task_id = '${t}'`))[0];
    ok(p?.pay_cents === 500 && p?.fee_cents === 0 && p?.amount_cents === 500, `the Helpr is paid the whole $5 (${JSON.stringify(p)})`);
    ok(one(await svc(`SELECT public.shop_delivery_reserved_cents('${o}')`)) === V2_DELIVERY, "the made trip's delivery price is reserved");
    ok(refused(await svc(`SELECT public.shop_delivery_refund('${o}', 'delivery_not_done')`), /delivery_made/), "no delivery refund after the trip");
  }

  // --- 13. tax: a delivery refund is the untaxed delivery only (it reverses no Stripe Tax); the order's refund gives
  // the whole fee and all tax back, on ONE taxed base: items + the whole fee (memo Q5, 20261118060158 unchanged)
  {
    const { o, t } = await v2Order({ tax: 200 });
    await svc(`SELECT public.shop_delivery_on_task_event('${o}', '${t}', 'unfilled', 'auto')`);
    ok((await deliveryRefunds(o))[0]?.refund_cents === V2_DELIVERY, "with tax: the delivery refund is still 500 (no fee, no tax)");
    const paid = 2000 + v2fee(2000, V2_DELIVERY) + V2_DELIVERY + 200;
    const a = await amounts(o, "shop_cancelled");
    ok(a.refund_cents === paid - V2_DELIVERY && a.tax_cents === 200, `the order's own refund gives every cent of tax back (${a.refund_cents} + 500 = ${paid})`);
    const k = await amounts(o, "buyer_cancelled");
    ok(k.taxed_base_cents === 2000 + v2fee(2000, V2_DELIVERY),
      `the taxed base is items + the whole fee, its ${SHARE}c on the delivery included: ${k.taxed_base_cents} (${2000 + v2fee(2000, V2_DELIVERY)})`);
  }

  // --- 14. the new reader is service-only
  const g = await svc(`SELECT has_function_privilege('authenticated', 'public.shop_delivery_refund_cents(public.shop_orders)', 'EXECUTE') AS m,
                              has_function_privilege('anon', 'public.shop_delivery_refund_cents(public.shop_orders)', 'EXECUTE') AS a,
                              has_function_privilege('authenticated', 'public.shops_order_cancel_quote(uuid)', 'EXECUTE') AS q`);
  ok(Array.isArray(g) && g[0].m === false && g[0].a === false && g[0].q === true,
    `shop_delivery_refund_cents is service-only; members keep the cancel quote (${JSON.stringify(g)})`);

  // ==========================================================================================================
  // 15. 20261203230657_shops_helpr_delivery_notice_says_refund.sql (review of P1, 12-03), applied 3x: each notice sent
  // with a delivery refund says the amount the refund row holds is coming back "for the delivery". v2: $5.00; v1: the
  // delivery price ($12.00), as before; never "the $X you paid for delivery". The admin site is shop_complete_handover from
  // 20261203155644 (cut verbatim before the new migration replaces it). NOTICE_MIGRATION=skip or
  // MIGRATION6_PATH=<planted copy> runs without / with a broken copy (vacuity).
  // ==========================================================================================================
  await db.exec(`
    ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS onboarding_fee_paid boolean;
    CREATE OR REPLACE FUNCTION public.shop_order_is_service(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE OR REPLACE FUNCTION public.declutter_setup_fee_from_payout_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
    CREATE OR REPLACE FUNCTION public.setup_fee_other_payout_first(uuid, uuid, integer) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE OR REPLACE FUNCTION public.setup_fee_later_words(integer) RETURNS text LANGUAGE sql AS $$ SELECT '' $$;
  `);
  await db.exec(cutFn("20261203155644_shops_helpr_delivery_pays_the_helpr.sql", "shop_complete_handover"));
  const MIGRATION6 = readFileSync(process.env.MIGRATION6_PATH ?? url("20261203230657_shops_helpr_delivery_notice_says_refund.sql"), "utf8");
  if (process.env.NOTICE_MIGRATION !== "skip") {
    const m6 = [];
    for (let i = 0; i < 3; i++) {
      try { await db.exec(MIGRATION6); m6.push("ok"); } catch (e) { m6.push(String(e.message)); }
    }
    ok(m6.every((r) => r === "ok"), `the notice migration applies 3x (${m6})`);
  }
  const buyerNote = async (title) => {
    const r = await svc(`SELECT message FROM public.notifications WHERE user_id = '${BUYER}' AND title = '${title}'`);
    return Array.isArray(r) && r.length === 1 ? r[0].message : JSON.stringify(r);
  };
  const clearNotes = () => svc(`DELETE FROM public.notifications`);
  const sites = [
    { name: "unfilled", title: "No Helpr took your delivery", run: (x) => svc(`SELECT public.shop_delivery_on_task_event('${x.o}', '${x.t}', 'unfilled', 'auto')`) },
    { name: "late cancel (close trigger)", title: "Delivery money coming back",
      run: (x) => svc(`UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late' WHERE id = '${x.o}' RETURNING id`) },
    { name: "admin decision (shop_complete_handover)", title: "Delivery money coming back",
      run: (x) => svc(`SELECT public.shop_complete_handover('${x.o}', 'admin')`) },
  ];
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    // v2: the notice says $5.00 is coming back for the delivery, the refund row holds 500.
    await clearNotes();
    const x2 = await v2Order();
    const r2 = await site.run(x2);
    const rows2 = await deliveryRefunds(x2.o);
    const msg2 = await buyerNote(site.title);
    ok(Array.isArray(r2) && Array.isArray(rows2) && rows2[0]?.refund_cents === V2_DELIVERY
       && typeof msg2 === "string" && msg2.includes("$5.00 is coming back to your card for the delivery.")
       && !msg2.includes("you paid for delivery"),
      `v2 ${site.name}: the notice says $5.00 is coming back for the delivery, the refund is ${rows2?.[0]?.refund_cents} (${msg2}${Array.isArray(r2) ? "" : ` ${r2.error}`})`);
    // v1: the notice still says the delivery price, $12.00.
    await clearNotes();
    const x1 = old15[i];
    const r1 = await site.run(x1);
    const rows1 = await deliveryRefunds(x1.o);
    const msg1 = await buyerNote(site.title);
    ok(Array.isArray(r1) && Array.isArray(rows1) && rows1[0]?.refund_cents === DELIVERY
       && typeof msg1 === "string" && msg1.includes("$12.00 is coming back to your card for the delivery."),
      `v1 ${site.name}: the notice says $12.00 is coming back for the delivery (${msg1}${Array.isArray(r1) ? "" : ` ${r1.error}`})`);
  }
  // The notice migration restates no refund amount: the taxed base stays items + the whole fee (memo Q5), v1 and v2.
  {
    const x = await v2Order({ tax: 200 });
    const a = await amounts(x.o, "buyer_cancelled");
    ok(a.paid_cents === 2000 + v2fee(2000, V2_DELIVERY) + V2_DELIVERY + 200 && a.taxed_base_cents === 2000 + v2fee(2000, V2_DELIVERY),
      `v2 taxed base = items + the whole fee: ${a.taxed_base_cents} (${2000 + v2fee(2000, V2_DELIVERY)}) of ${a.paid_cents} paid`);
    const a1 = await amounts(old15[0].o, "buyer_cancelled");
    ok(a1.taxed_base_cents === 2170, `v1 taxed base unchanged: paid less the $12 delivery (${a1.taxed_base_cents})`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
