#!/usr/bin/env node
/**
 * PGlite proof for 20261205150000_declutter_delivery_fell_through_names_amounts.sql (FTU-1164, fix queue Q4-02): when no
 * Helpr takes a delivery with under 48 h left of the 7 days, the buyer's "Your delivery fell through" notice names the
 * delivery refund and the item refund (the amount the close records), with "(less the card cost)" only when the card
 * cost is kept. Every other notice is unchanged.
 *
 *   node src/test/pglite/declutterDeliveryFellThroughNamesAmounts.pglite.mjs                  # BEFORE then AFTER (3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterDeliveryFellThroughNamesAmounts.pglite.mjs # RED: the old words
 *   MUTANT=<name> node src/test/pglite/declutterDeliveryFellThroughNamesAmounts.pglite.mjs    # a planted defect: must FAIL
 *
 * World and stubs: as declutterNoHelprNoticeOffersRefund.pglite.mjs (its world, copied). declutter_close_paid_order is
 * a stub that answers like declutter_refund_answer: refund_cents = total - delivery - card cost under keep_card_fee, or
 * total - delivery under seller_out (the orders row's seller_out flag). BEFORE is the newest body before this migration.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261205150000_declutter_delivery_fell_through_names_amounts.sql";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The card-cost words show under every policy.
  always: ["CASE WHEN v_out->>'fee_policy' = 'keep_card_fee' THEN ' (less the card cost)' ELSE '' END", "' (less the card cost)'"],
  // The notice is sent before the close, so the item amount is unknown.
  order: ["        v_out := public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);\n        PERFORM", "        PERFORM"],
};
const skip = process.env.NEW_MIGRATION === "skip";
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replaceAll(m[0], m[1]);
}

/** The newest CREATE FUNCTION text for `name` in migrations strictly before `before` (any dollar tag). */
function newestBefore(name, before) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
    let m;
    while ((m = re.exec(sql))) {
      const as = /\bAS\s+(\$\w*\$)/g;
      as.lastIndex = m.index;
      const t = as.exec(sql);
      const end = sql.indexOf(t[1], t.index + t[0].length);
      found = `${sql.slice(m.index, end + t[1].length)};`;
    }
  }
  if (!found) throw new Error(`no definition of ${name}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), HELPR = U(3), HELPR2 = U(4);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.profiles (user_id uuid primary key, stripe_account_id text);
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create table public.declutter_items (id uuid primary key, title text not null);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz default now());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, handover text,
    delivery_cents integer default 1800, total_cents integer default 6800, card_fee_cents integer default 227,
    seller_out boolean default false, paid_at timestamptz default now(), is_seed boolean default false);
  create table public.helpr_tasks (id uuid primary key, status text not null, helpr_id uuid, customer_id uuid, title text,
    source_kind text default 'declutter_delivery', source_id uuid, pickup_slot_start timestamptz, pay_cents integer default 1800,
    fee_cents integer default 160, confirmed_at timestamptz, confirmed_by text, closed_at timestamptz, updated_at timestamptz);
  create table public.helpr_task_payouts (id uuid primary key default gen_random_uuid(), task_id uuid unique, helpr_id uuid,
    pay_cents integer, fee_cents integer, amount_cents integer, status text);
  create table public.declutter_problems (id uuid primary key default gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text,
    reason text, note text, photo_paths text[], is_seed boolean default false);
  create table public.closes (order_id uuid, at timestamptz default clock_timestamp());
  create function public.helpr_task_log(p_task uuid, p_event text, p_actor uuid, p_note text) returns void language sql as $f$ select $f$;
  create function public.helpr_task_source_held(p_kind text, p_id uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_complete_handover(p_order uuid, p_by text) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
  create function public.declutter_delivery_refund(p_order uuid, p_reason text) returns uuid language sql as $f$ select null::uuid $f$;
  create function public.declutter_close_paid_order(p_order uuid, p_reason text, a text, b text, c text) returns jsonb language plpgsql as $f$
  DECLARE o public.declutter_orders;
  BEGIN
    SELECT * INTO o FROM public.declutter_orders WHERE id = p_order;
    INSERT INTO public.closes (order_id) VALUES (p_order);
    UPDATE public.declutter_orders SET status = 'refunded' WHERE id = p_order;
    RETURN jsonb_build_object('result', 'refund', 'fee_policy', CASE WHEN o.seller_out THEN 'full_seller_pays_fee' ELSE 'keep_card_fee' END,
      'refund_cents', o.total_cents - o.delivery_cents - CASE WHEN o.seller_out THEN 0 ELSE o.card_fee_cents END);
  END $f$;
`);
for (const fn of ["declutter_order_items_named", "declutter_delivery_on_task_event"]) {
  await db.exec(newestBefore(fn, THIS));
}

const O1 = "22222222-0000-0000-0000-000000000001", O2 = "22222222-0000-0000-0000-000000000002", O3 = "22222222-0000-0000-0000-000000000003";
const T1 = "33333333-0000-0000-0000-000000000001", T2 = "33333333-0000-0000-0000-000000000002", T3 = "33333333-0000-0000-0000-000000000003";
async function reset() {
  await db.exec(`
    truncate public.notes, public.declutter_items, public.declutter_cart_items, public.declutter_orders, public.helpr_tasks,
      public.helpr_task_payouts, public.declutter_problems, public.profiles, public.closes;
    insert into public.profiles values ('${HELPR}', 'acct_1'), ('${HELPR2}', null);
    insert into public.declutter_items values ('44444444-0000-0000-0000-000000000001', 'Blue mug'), ('44444444-0000-0000-0000-000000000002', 'Brass lamp'),
      ('44444444-0000-0000-0000-000000000003', 'Oak chair');
    insert into public.declutter_orders (id, buyer_id, seller_id, status, handover, seller_out) values
      ('${O1}', '${BUYER}', '${SELLER}', 'paid', 'delivery', false), ('${O2}', '${BUYER}', '${SELLER}', 'paid', 'delivery', false),
      ('${O3}', '${BUYER}', '${SELLER}', 'paid', 'delivery', true);
    insert into public.declutter_cart_items (item_id, order_id) values ('44444444-0000-0000-0000-000000000001', '${O1}'),
      ('44444444-0000-0000-0000-000000000002', '${O2}'), ('44444444-0000-0000-0000-000000000003', '${O3}');
    insert into public.helpr_tasks (id, status, helpr_id, customer_id, title, source_id, pickup_slot_start) values
      ('${T1}', 'delivered', '${HELPR}', '${BUYER}', 'Blue mug', '${O1}', '2026-10-31T15:00:00Z'),
      ('${T2}', 'delivered', '${HELPR2}', '${BUYER}', 'Brass lamp', '${O2}', '2026-10-31T16:00:00Z'),
      ('${T3}', 'open', null, '${BUYER}', 'Oak chair', '${O3}', '2026-10-31T17:00:00Z');`);
}
const ev = (o, t, e, by = "helpr") => db.query(`select public.declutter_delivery_on_task_event($1, $2, $3, $4)`, [o, t, e, by]);

/** Every notice each step sends: the mug's early no-Helpr (a pickup), the lamp's and chair's late one (fell through). */
async function scenarios() {
  await reset();
  for (const e of ["accepted", "released", "picked_up", "delivered"]) { await ev(O1, T1, e); await ev(O2, T2, e); }
  await ev(O1, T1, "pickup_no_show", "40|p.jpg");
  await ev(O1, T1, "unfilled");
  await db.query(`update public.declutter_orders set paid_at = now() - interval '6 days', handover = 'delivery' where id in ($1, $2)`, [O2, O3]);
  await ev(O2, T2, "unfilled");
  await ev(O3, T3, "unfilled");
  const rows = (await db.query(`select user_id, title, message, link from public.notes order by at`)).rows;
  return rows.map((r) => ({ who: r.user_id === BUYER ? "buyer" : r.user_id === SELLER ? "seller" : "helpr", ...r }));
}

const fell = (rows) => rows.filter((n) => n.title === "Your delivery fell through");
const before = await scenarios();
check(fell(before).length === 2 && fell(before).every((n) => /most of the rest of your payment/.test(n.message) && !/\$/.test(n.message)),
  `[before] the fell-through notice names no amount: ${JSON.stringify(fell(before).map((n) => n.message))}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const after = await scenarios();
const [lamp, chair] = [fell(after).find((n) => /Brass lamp/.test(n.message)), fell(after).find((n) => /Oak chair/.test(n.message))];
check(lamp?.message === `No Helpr could deliver "Brass lamp" in time, so this sale is cancelled. $18.00 for delivery comes back in full, and $47.73 for the item (less the card cost).`
  && lamp?.link === "/declutter?tab=buying",
  `[buyer] both amounts named, card cost kept back: ${JSON.stringify(lamp)}`);
check(chair?.message === `No Helpr could deliver "Oak chair" in time, so this sale is cancelled. $18.00 for delivery comes back in full, and $50.00 for the item.`,
  `[buyer] a seller who can no longer sell pays the card cost, so no card-cost words: ${JSON.stringify(chair)}`);
check(fell(after).every((n) => !/\bfees?\b|card network/i.test(n.message)), "[words] no 'fee' or 'card network'");
const strip = (rows) => rows.filter((n) => !fell([n]).length);
check(before.length > 15 && after.length === before.length && JSON.stringify(strip(after)) === JSON.stringify(strip(before)),
  `[same] every other notice is unchanged (${before.length})`);
const closes = (await db.query(`select order_id from public.closes order by at`)).rows.map((r) => r.order_id);
check(JSON.stringify(closes) === JSON.stringify([O2, O3]), `[state] only the late orders are closed, once each: ${JSON.stringify(closes)}`);
const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_delivery_on_task_event'`)).rows[0]?.a ?? "";
check(skip || (!/(^|[{,])(anon|authenticated)?=X/.test(acl) && /service_role=X/.test(acl)), `[grants] service_role only: ${acl}`);
console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nALL PASS${MUTANT ? ` (mutant ${MUTANT} was NOT caught)` : ""}`);
process.exit(failures ? 1 : 0);
