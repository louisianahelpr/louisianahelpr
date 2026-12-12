#!/usr/bin/env node
/**
 * PGlite proof for 20261211212901_declutter_shipping_live_labels (OWN-10 live, 2026-12-11).
 * Before it, the database held a LIVE label back: the refund/close paths paged ops ("void it by hand") instead of
 * sending it to the label worker's void pass, and return labels were test only (CHECK label_mode = 'test' and
 * return_label_test_only). The setup loads the PREVIOUS definitions straight from their migrations (newest before this
 * one), then applies the new migration 3 times (replay-safe) unless NEW_MIGRATION=skip.
 *
 *   node src/test/pglite/shippingLiveLabels.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/shippingLiveLabels.pglite.mjs  # RED: the live cases fail
 *
 * Behaviour is driven on the no-fault refund trigger (declutter_ship_no_fault_label) and the admin return-label
 * request (declutter_admin_request_return_label). declutter_close_paid_order and declutter_ship_sweep need most of the
 * Declutter schema to run, so for those two the proof reads the stored definition (pg_get_functiondef) and checks the
 * one changed condition and the unknown-mode page; the edge side of the void is driven in src/test/shipLabelVoid.test.ts.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const migPath = (f) => fileURLToPath(new URL(`../../../supabase/migrations/${f}`, import.meta.url));
const MIG = process.env.MIGRATION_PATH ?? migPath("20261211212901_declutter_shipping_live_labels.sql");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const db = new PGlite();

/** The newest CREATE OR REPLACE FUNCTION public.<fn>( in a migration file, through its closing dollar tag. */
function newestDef(file, fn) {
  const s = readFileSync(migPath(file), "utf8");
  const start = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  if (start < 0) throw new Error(`${fn} not in ${file}`);
  const tag = /AS (\$[A-Za-z_]*\$)/.exec(s.slice(start))[1];
  const bodyAt = s.indexOf(tag, start) + tag.length;
  const end = s.indexOf(tag, bodyAt) + tag.length;
  return `${s.slice(start, end)};`;
}

await db.exec(`
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE TABLE public.cur_user (id uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM public.cur_user LIMIT 1 $$;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.has_role(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(p_fn text, p_ref text, p_msg text) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.defects VALUES (p_fn, p_ref, p_msg) $$;
CREATE TABLE public.notices (user_id uuid, title text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title) $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, seller_id uuid, buyer_id uuid, handover text, status text,
  is_seed boolean DEFAULT false);
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
  AS $$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, item_id uuid, order_id uuid);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text);
CREATE TABLE public.declutter_seller_fee_debts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid,
  source_kind text, source_ref uuid, amount_cents int, remaining_cents int, UNIQUE (source_kind, source_ref));
CREATE TABLE public.shipments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), declutter_order_id uuid,
  label_mode text NOT NULL CHECK (label_mode IN ('test', 'live')), label_state text, accepted_at timestamptz,
  delivered_at timestamptz, label_cost_cents int, tracking_status text, last_error text, next_attempt_at timestamptz,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.shipping_return_labels (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE,
  shipment_id uuid, label_mode text NOT NULL, note text, is_seed boolean, state text DEFAULT 'requested',
  CONSTRAINT shipping_return_labels_label_mode_check CHECK ((label_mode = 'test'::text)));
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
-- Stubs so the two big functions' CREATE OR REPLACE compiles; their bodies are only read, never run here.
CREATE FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.declutter_ship_sweep() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
`);
/**
 * Runs SQL; a row type the big functions DECLARE but this proof never runs (e.g. public.helpr_tasks) is created as an
 * empty table and the statement retried. Only "type ... does not exist" is handled; any other error is thrown.
 */
async function execStubbingTypes(sql) {
  for (let i = 0; i < 20; i++) {
    try { await db.exec(sql); return; }
    catch (e) {
      const m = /type "public\.([a-z_]+)" does not exist/.exec(e.message);
      if (!m) throw e;
      await db.exec(`CREATE TABLE public.${m[1]} (id uuid)`);
    }
  }
  throw new Error("too many missing types");
}
// The definitions this migration replaces, as the migrations before it left them.
await db.exec(newestDef("20261103211330_shipping_seller_fault_label_debt.sql", "declutter_ship_no_fault_label"));
await db.exec(newestDef("20261103212046_shipping_return_label.sql", "declutter_admin_request_return_label"));
await execStubbingTypes(newestDef("20261210231722_q4_95_no_show_and_handover.sql", "declutter_close_paid_order"));
await execStubbingTypes(newestDef("20261109224952_notices_card_fee_and_our_team.sql", "declutter_ship_sweep"));
await db.exec(`CREATE TRIGGER trg_no_fault AFTER INSERT ON public.declutter_refunds
  FOR EACH ROW EXECUTE FUNCTION public.declutter_ship_no_fault_label();`);

if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(MIG, "utf8");
  for (let i = 0; i < 3; i++) await execStubbingTypes(sql);
}

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const SELLER = "00000000-0000-4000-8000-0000000000a1";
const BUYER = "00000000-0000-4000-8000-0000000000b1";
const ADMIN = "00000000-0000-4000-8000-0000000000c1";
await db.exec(`INSERT INTO auth.users VALUES ('${SELLER}'), ('${BUYER}'), ('${ADMIN}'); INSERT INTO public.cur_user VALUES ('${ADMIN}');`);

/** A shipped order with a bought, not yet scanned label in the given mode; returns its ids. */
async function shippedOrder(mode, n) {
  const order = `00000000-0000-4000-8000-00000000${String(n).padStart(4, "0")}`;
  await db.query(`INSERT INTO public.declutter_orders (id, seller_id, buyer_id, handover, status) VALUES ($1, $2, $3, 'ship', 'paid')`,
    [order, SELLER, BUYER]);
  const s = await one(`INSERT INTO public.shipments (declutter_order_id, label_mode, label_state, label_cost_cents, tracking_status)
    VALUES ($1, $2, 'bought', 733, 'pre_transit') RETURNING id`, [order, mode]);
  return { order, shipment: s.id };
}

// 1. No-fault refund of a shipped order whose label was never used: the label goes to the void pass, in either mode.
for (const [mode, n] of [["test", 1], ["live", 2]]) {
  const { order, shipment } = await shippedOrder(mode, n);
  await db.query(`INSERT INTO public.declutter_refunds (order_id, reason) VALUES ($1, 'admin_no_fault')`, [order]);
  const s = await one(`SELECT label_state FROM public.shipments WHERE id = $1`, [shipment]);
  ok(s.label_state === "void_requested", `no-fault refund, ${mode} label: sent to the void pass (got ${s.label_state})`);
  const d = await one(`SELECT count(*)::int AS n FROM public.defects WHERE ref = $1`, [order]);
  ok(d.n === 0, `no-fault refund, ${mode} label: nobody paged to void it by hand (defects ${d.n})`);
  const told = await one(`SELECT count(*)::int AS n FROM public.notices WHERE user_id = $1 AND title = 'Don''t ship it'`, [SELLER]);
  ok(told.n >= n, `no-fault refund, ${mode} label: the seller is told not to ship it`);
}
// A scanned live label is never voided (the carrier has it): it stays bought.
{
  const { order, shipment } = await shippedOrder("live", 3);
  await db.query(`UPDATE public.shipments SET accepted_at = now() WHERE id = $1`, [shipment]);
  await db.query(`INSERT INTO public.declutter_refunds (order_id, reason) VALUES ($1, 'admin_no_fault')`, [order]);
  const s = await one(`SELECT label_state FROM public.shipments WHERE id = $1`, [shipment]);
  ok(s.label_state === "bought", "no-fault refund, live label already scanned: never voided");
}

// 2. Return labels: a live delivered outbound label gets a LIVE return row (was return_label_test_only).
async function deliveredRefunded(mode, n) {
  const { order, shipment } = await shippedOrder(mode, n);
  await db.query(`UPDATE public.declutter_orders SET status = 'refunded' WHERE id = $1`, [order]);
  await db.query(`UPDATE public.shipments SET delivered_at = now() WHERE id = $1`, [shipment]);
  // Inserted with the trigger off: this refund row is only the "refunded as not as described" fact the RPC reads.
  await db.exec(`ALTER TABLE public.declutter_refunds DISABLE TRIGGER trg_no_fault`);
  await db.query(`INSERT INTO public.declutter_refunds (order_id, reason) VALUES ($1, 'not_as_described')`, [order]);
  await db.exec(`ALTER TABLE public.declutter_refunds ENABLE TRIGGER trg_no_fault`);
  return { order, shipment };
}
for (const [mode, n] of [["test", 11], ["live", 12]]) {
  const { order } = await deliveredRefunded(mode, n);
  let res = null;
  let err = null;
  try { res = await one(`SELECT public.declutter_admin_request_return_label($1, 'came back broken') AS r`, [order]); }
  catch (e) { err = e.message; }
  ok(res?.r?.result === "requested", `return label request, ${mode} outbound: requested (${err ?? res?.r?.result})`);
  const row = await one(`SELECT label_mode FROM public.shipping_return_labels WHERE order_id = $1`, [order]);
  ok(row?.label_mode === mode, `return label row keeps the outbound's mode (${row?.label_mode ?? "no row"})`);
}
{
  let refused = false;
  try { await db.query(`INSERT INTO public.shipping_return_labels (order_id, shipment_id, label_mode, note) VALUES (gen_random_uuid(), gen_random_uuid(), 'production', 'x')`); }
  catch { refused = true; }
  ok(refused, "return label CHECK still refuses a mode that is neither test nor live");
}

// 3. The two big paths: the stored definition voids test AND live, and pages only an unknown mode.
for (const fn of ["declutter_close_paid_order", "declutter_ship_sweep"]) {
  const def = (await one(`SELECT pg_get_functiondef('public.${fn}'::regproc) AS d`)).d;
  ok(/IF (v_label\.label_mode|v_mode) IN \('test', 'live'\) THEN/.test(def), `${fn}: a live label is sent to the void pass too`);
  ok(def.includes(`'${fn}-unknown-mode-void'`) && !def.includes(`'${fn}-live-void'`), `${fn}: only an unknown mode is paged`);
}

// 4. Grants unchanged: the internal functions stay closed to members.
for (const sig of ["declutter_close_paid_order(uuid, text, text, text, text)", "declutter_ship_sweep()", "declutter_ship_no_fault_label()"]) {
  const r = await one(`SELECT has_function_privilege('authenticated', 'public.${sig}', 'EXECUTE') AS a,
                              has_function_privilege('anon', 'public.${sig}', 'EXECUTE') AS b`);
  ok(!r.a && !r.b, `${sig}: not executable by authenticated or anon`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
