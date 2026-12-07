#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-04, SHO-257: 20261206193851_shops_capture_falls_back_to_pickup.sql.
 *   - A Helpr-delivery order whose shop has no pickup point (cleared by an address edit) is captured: captured_at is
 *     written, the order becomes a pickup (helpr_unfilled_at), the delivery price goes back (shop_delivery_refunds,
 *     reason no_helpr, the delivery price), both sides are told, and log_cron_defect records why. No Helpr task.
 *   - A second call (captureShopHold's retry) answers already_captured and adds no second refund.
 *   - With the pickup point set, the task opens as before and nothing falls back.
 *   - A pickup order is untouched.
 *
 *   node src/test/pglite/fixQueueQ204Capture.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ204Capture.pglite.mjs  # RED: 20261204084657's body throws
 *
 * World: shop_delivery_open_task, shop_delivery_refund and shop_delivery_reserved_cents VERBATIM from
 * 20261106194913; the real declutter_card_fee_estimate (20261014224914); the real shop_delivery_refunds CHECKs.
 * Stubbed, and said so: tables cut to the columns read; declutter_notify and log_cron_defect record; helpr_task_create
 * inserts a helpr_tasks row. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261206193851_shops_capture_falls_back_to_pickup.sql";
const OLD = "20261204084657_shops_orders_tab_name_in_notices.sql";
const DELIVERY = "20261106194913_shops_helpr_delivery.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
/** The LAST definition of `head` in `file`, any dollar-quote tag. */
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP_NO_POINT = U(3), SHOP_OK = U(4);

const db = new PGlite();
const deliverySql = readFileSync(DIR + DELIVERY, "utf8");
const refundsTable = deliverySql.slice(deliverySql.indexOf("CREATE TABLE IF NOT EXISTS public.shop_delivery_refunds"),
  deliverySql.indexOf(");", deliverySql.indexOf("CREATE TABLE IF NOT EXISTS public.shop_delivery_refunds")) + 2);
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    captured_at timestamptz, capture_last_error text, card_fee_cents integer, total_cents integer, setup_fee_state text,
    setup_fee_cents integer, is_digital boolean DEFAULT false, payment_plan text NOT NULL DEFAULT 'full_hold',
    balance_cents integer, ready_date date DEFAULT current_date, fulfillment text DEFAULT 'pickup',
    delivery_cents integer NOT NULL DEFAULT 0, delivery_miles numeric, stripe_payment_intent_id text,
    helpr_unfilled_at timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.shop_order_lines (order_id uuid, kind text, line_cents integer);
  CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents integer, is_seed boolean);
  CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, line1 text, line2 text, city text, postal_code text,
    lat numeric, lng numeric);
  CREATE TABLE public.shop_order_delivery_addresses (order_id uuid PRIMARY KEY, line1 text, line2 text, city text,
    postal_code text, lat numeric, lng numeric);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text, source_id uuid, status text);
  -- Stub: seed marking only (the real one copies is_seed from the order).
  CREATE FUNCTION public.shop_money_rows_seed() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
  ${refundsTable}
  CREATE TABLE public.notes (who uuid, title text, body text);
  CREATE FUNCTION public.declutter_notify(p_to uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_to, p_title, p_body) $f$;
  CREATE TABLE public.defects (fn text, ref text, err text);
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb DEFAULT '{}'::jsonb) RETURNS void LANGUAGE sql AS
    $f$ INSERT INTO public.defects VALUES (a, b, c) $f$;
  CREATE FUNCTION public.helpr_task_create(k text, src uuid, sz text, title text, pc text, pa text, plat numeric, plng numeric,
    dc text, da text, dlat numeric, dlng numeric, miles integer, cents integer, buyer uuid, seller uuid, a timestamptz,
    b timestamptz, seed boolean) RETURNS uuid LANGUAGE sql AS
    $f$ INSERT INTO public.helpr_tasks (source_kind, source_id, status) VALUES (k, src, 'open') RETURNING id $f$;
  INSERT INTO public.shops VALUES ('${SHOP_NO_POINT}', 'Mimi''s Kitchen'), ('${SHOP_OK}', 'Bayou Bakes');
  -- The address edit cleared this shop's point (trg_shop_pickup_addresses_clear_point) and no geocode came back.
  INSERT INTO public.shop_pickup_addresses VALUES
    ('${SHOP_NO_POINT}', '12 Oak St', NULL, 'Lafayette', '70501', NULL, NULL),
    ('${SHOP_OK}', '9 Pine St', NULL, 'Lafayette', '70501', 30.2, -92.0);
`);
await db.exec(fnFrom("20261014224914_declutter_slice3b_payments.sql", "CREATE OR REPLACE FUNCTION public.declutter_card_fee_estimate("));
for (const f of ["shop_delivery_reserved_cents", "shop_delivery_refund", "shop_delivery_open_task"]) {
  await db.exec(fnFrom(DELIVERY, `CREATE OR REPLACE FUNCTION public.${f}(`));
}
if (skip) {
  await db.exec(fnFrom(OLD, "CREATE OR REPLACE FUNCTION public.shop_order_captured("));
} else {
  const sql = readFileSync(DIR + FIX, "utf8");
  let ok = true;
  for (let n = 0; n < 3; n++) {
    try { await db.exec(sql); } catch (e) { ok = false; console.log(String(e.message)); }
  }
  check(ok, `applied ${FIX} x3`);
}

const q = async (s, p) => (await db.query(s, p)).rows;
async function order(id, shop, fulfillment) {
  await q(`INSERT INTO public.shop_orders (id, shop_id, buyer_id, seller_id, status, total_cents, setup_fee_state, setup_fee_cents,
             fulfillment, delivery_cents, delivery_miles, stripe_payment_intent_id)
           VALUES ($1, $2, $3, $4, 'accepted', 3000, 'none', 200, $5, $6, 4, 'pi_test_${id.slice(-4)}')`,
    [id, shop, BUYER, SELLER, fulfillment, fulfillment === "helpr_delivers" ? 850 : 0]);
  if (fulfillment === "helpr_delivers") {
    await q(`INSERT INTO public.shop_order_delivery_addresses VALUES ($1, '4 Elm St', NULL, 'Lafayette', '70503', 30.1, -92.1)`, [id]);
  }
}
const capture = async (id) => {
  try { return { ok: true, out: (await q(`SELECT public.shop_order_captured($1, 117) AS r`, [id]))[0].r }; }
  catch (e) { return { ok: false, err: e.message }; }
};

const BROKEN = U(10), FINE = U(11), PICKUP = U(12);
await order(BROKEN, SHOP_NO_POINT, "helpr_delivers");
const first = await capture(BROKEN);
check(first.ok, "SHO-257: capturing a Helpr-delivery order with no pickup point does not throw", first.err);
const row = (await q(`SELECT captured_at, helpr_unfilled_at FROM public.shop_orders WHERE id = $1`, [BROKEN]))[0];
check(row.captured_at !== null, "SHO-257: captured_at is written (the order is no longer stuck at 'charging the card')", row);
check(row.helpr_unfilled_at !== null, "SHO-257: the order falls back to a pickup at the shop (helpr_unfilled_at set)", row);
const refunds = await q(`SELECT reason, refund_cents, status FROM public.shop_delivery_refunds WHERE order_id = $1`, [BROKEN]);
check(refunds.length === 1 && refunds[0].reason === "no_helpr" && refunds[0].refund_cents === 850 && refunds[0].status === "pending",
  "SHO-257: the delivery price ($8.50) is queued back to the buyer's card (no_helpr)", refunds);
const notes = await q(`SELECT who, title, body FROM public.notes WHERE body LIKE '%Helpr delivery couldn''t be set up%'`);
check(notes.some((n) => n.who === BUYER && n.title === "Pick up your order at the shop" && n.body.includes("$8.50")),
  "SHO-257: the buyer is told to pick it up and that the $8.50 delivery price is coming back", notes);
check(notes.some((n) => n.who === SELLER && n.title === "The buyer will pick it up"), "SHO-257: the shop is told the buyer picks it up", notes);
const defects = await q(`SELECT * FROM public.defects`);
check(defects.length === 1 && defects[0].fn === "shop_order_captured" && /helpr_delivery_addresses_missing/.test(defects[0].err),
  "SHO-257: ops gets a defect row naming why the task could not open", defects);
check((await q(`SELECT 1 FROM public.helpr_tasks WHERE source_id = $1`, [BROKEN])).length === 0, "SHO-257: no Helpr task is posted");
const again = await capture(BROKEN);
check(again.ok && again.out?.result === "already_captured", "SHO-257: a retry answers already_captured", again);
check((await q(`SELECT 1 FROM public.shop_delivery_refunds WHERE order_id = $1`, [BROKEN])).length === 1, "SHO-257: a retry adds no second refund");

await order(FINE, SHOP_OK, "helpr_delivers");
const fine = await capture(FINE);
check(fine.ok && fine.out?.result === "captured" && fine.out?.delivery === undefined, "with a pickup point the capture is as before", fine);
check((await q(`SELECT 1 FROM public.helpr_tasks WHERE source_id = $1`, [FINE])).length === 1, "with a pickup point the Helpr task opens");
check((await q(`SELECT helpr_unfilled_at FROM public.shop_orders WHERE id = $1`, [FINE]))[0].helpr_unfilled_at === null
  && (await q(`SELECT 1 FROM public.shop_delivery_refunds WHERE order_id = $1`, [FINE])).length === 0,
  "with a pickup point nothing falls back and nothing is refunded");

await order(PICKUP, SHOP_NO_POINT, "pickup");
const pick = await capture(PICKUP);
check(pick.ok && pick.out?.result === "captured" && (await q(`SELECT 1 FROM public.defects WHERE ref = $1`, [PICKUP])).length === 0,
  "a pickup order is untouched by the missing point", pick);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
