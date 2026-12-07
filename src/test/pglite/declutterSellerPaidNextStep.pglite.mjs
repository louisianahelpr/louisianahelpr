#!/usr/bin/env node
/**
 * Fix queue 1203 Q4-10 DEC-135: 20261208002317_declutter_seller_paid_next_step.sql, run VERBATIM 3x over the definition
 * it replaces (the newest declutter_mark_order_paid before it, 20261207234000).
 *
 *   BEFORE  the seller's "Buyer paid" has no next step for a delivery, a seller delivery or a pickup with no time,
 *           and a porch pickup never says the set-out photo is what gets them paid.
 *   AFTER   one plain next step per handover; the body is the previous one plus that one assignment.
 *
 *   node src/test/pglite/declutterSellerPaidNextStep.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSellerPaidNextStep.pglite.mjs   # RED: the previous definition
 *
 * World and stubs: the same as src/test/pglite/q338PaidNotice24Hours.pglite.mjs (declutter_notify writes a row,
 * declutter_price_text "$30", declutter_order_items_named '"Lamp"', declutter_pickup_time_words a fixed sentence).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const NEW_FILE = "20261208002317_declutter_seller_paid_next_step.sql";
const RED = process.env.NEW_MIGRATION === "skip";
if (RED) console.log("NEW_MIGRATION=skip: the AFTER checks run on the previous definition (expect FAILs)");

/** The newest CREATE [OR REPLACE] FUNCTION public.<name>( in migrations sorting before `before` (any dollar tag). */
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
      found = { file: f, sql: `${sql.slice(m.index, end + t[1].length)};` };
    }
  }
  if (!found) throw new Error(`no definition of ${name} before ${before}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `13500000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.notices (user_id uuid, kind text, title text, message text, link text, other uuid);
  create table public.declutter_items (id uuid primary key, status text not null, updated_at timestamptz);
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text not null, close_reason text,
    handover text, items_cents integer, total_cents integer, gift_cents integer not null default 0, gift_card_id uuid,
    setup_fee_cents integer not null default 0, setup_fee_state text, stripe_payment_intent_id text, paid_at timestamptz,
    stripe_paid_at timestamptz, card_fee_cents integer, closed_at timestamptz, pickup_slot_start timestamptz);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, status text,
    checkout_by timestamptz, closed_at timestamptz);
  create table public.declutter_refunds (id uuid primary key default gen_random_uuid(), stripe_payment_intent_id text);
  create table public.gift_cards (id uuid primary key, declutter_order_id uuid, status text);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.declutter_strikes (id uuid, cart_line_id uuid, reason text, removed_at timestamptz);
  create table public.declutter_bookings (order_id uuid primary key, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz);
  create table public.declutter_handovers (order_id uuid primary key, code text);
  create function public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_other uuid) returns void
    language sql as $f$ insert into public.notices values (p_user, p_kind, p_title, p_message, p_link, p_other) $f$;
  create function public.declutter_price_text(p_cents integer) returns text language sql immutable as $f$ select '$' || (p_cents / 100) $f$;
  create function public.declutter_order_items_named(p_order uuid) returns text language sql stable as $f$ select '"Lamp"' $f$;
  create function public.declutter_paid_next_step(p_order uuid) returns text language sql stable as $f$ select 'Next: see Buying.' $f$;
  create function public.declutter_pickup_time_words(p_order uuid) returns text language sql stable as $f$ select 'Pickup: Sat, Dec 12 at 9:00 AM.' $f$;
  create function public.declutter_new_handover_code() returns text language sql as $f$ select '1234' $f$;
  create function public.declutter_claim_setup_fee(p_order uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_card_fee_estimate(p_cents integer) returns integer language sql immutable as $f$ select 0 $f$;
  create function public.declutter_seller_out(p_user uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_seller_out_fee_notice(p_refund uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_record_refund(p_order uuid, p_pi text, p_reason text, p_amount integer, p_fee integer) returns uuid language sql as
    $f$ insert into public.declutter_refunds (stripe_payment_intent_id) values (p_pi) returning id $f$;
  create function public.declutter_refund_answer(p_refund uuid) returns jsonb language sql as $f$ select jsonb_build_object('result', 'refunded') $f$;
`);

const prev = newestBefore("declutter_mark_order_paid", NEW_FILE);
check(prev.file === "20261207234000_declutter_paid_notice_24_hours.sql", `the previous definition is the one the migration restates (${prev.file})`);
await db.exec(prev.sql);
await db.exec(`REVOKE ALL ON FUNCTION public.declutter_mark_order_paid(uuid, text, integer, timestamptz, integer) FROM PUBLIC, anon, authenticated;`);
const body = async () => (await db.query(`select prosrc from pg_proc where proname = 'declutter_mark_order_paid'`)).rows[0].prosrc;
const prevBody = await body();

let n = 0;
/** One paid order (normal path); the seller's "Buyer paid" message. */
async function sellerNotice(withSlot, handover = "porch") {
  n++;
  const item = U(100 + n), order = U(200 + n);
  await db.query(`insert into public.declutter_items (id, status) values ($1, 'reserved')`, [item]);
  await db.query(`insert into public.declutter_orders (id, buyer_id, seller_id, status, handover, items_cents, total_cents, pickup_slot_start)
    values ($1, $2, $3, 'awaiting_payment', $5, 3000, 3000, $4)`, [order, BUYER, SELLER, withSlot ? new Date(Date.now() + 2 * 864e5).toISOString() : null, handover]);
  await db.query(`insert into public.declutter_cart_items (item_id, order_id, status, checkout_by) values ($1, $2, 'in_cart', now() + interval '1 day')`, [item, order]);
  const r = (await db.query(`select public.declutter_mark_order_paid($1, $2, 3000, now(), 0) r`, [order, `pi_dec135_${n}`])).rows[0].r;
  const m = (await db.query(`select message from public.notices where user_id = $1 and title = 'Buyer paid' order by ctid desc limit 1`, [SELLER])).rows[0]?.message;
  return { r, m };
}

const OLD = 'The buyer paid $30 for "Lamp". You\'re paid 24 hours after the handover.';
const OLD_SLOT = 'The buyer paid $30 for "Lamp". Pickup: Sat, Dec 12 at 9:00 AM. You\'re paid 24 hours after the handover.';
const WANT = {
  porchSlot: 'The buyer paid $30 for "Lamp". Pickup: Sat, Dec 12 at 9:00 AM. Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.',
  porch: 'The buyer paid $30 for "Lamp". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.',
  pickup_home: 'The buyer paid $30 for "Lamp". They pick a pickup time next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.',
  pickup_homeSlot: 'The buyer paid $30 for "Lamp". Pickup: Sat, Dec 12 at 9:00 AM. You\'re paid 24 hours after the handover.',
  meetup: 'The buyer paid $30 for "Lamp". They pick a time to meet next, and we\'ll tell you when they do. You\'re paid 24 hours after the handover.',
  delivery: 'The buyer paid $30 for "Lamp". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.',
  seller_delivery: 'The buyer paid $30 for "Lamp". You deliver it. Open Selling to see the day and time. You\'re paid 24 hours after the handover.',
  ship: 'The buyer paid $30 for "Lamp". Ship it as shown in Selling. You\'re paid 24 hours after the handover.',
};

// ── BEFORE: the previous definition ──
const b = await sellerNotice(false, "delivery");
check(b.r?.result === "paid" && b.m === OLD, `[before] a delivery seller reads no next step: "${b.m}"`);
const bs = await sellerNotice(true, "porch");
check(bs.r?.result === "paid" && bs.m === OLD_SLOT, `[before] a porch seller is not told about the photo: "${bs.m}"`);

// ── AFTER: the migration, three times ──
const mig = readFileSync(MIG_DIR + NEW_FILE, "utf8");
for (let i = 0; i < (RED ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
for (const [key, want] of Object.entries(WANT)) {
  const slot = key.endsWith("Slot");
  const got = await sellerNotice(slot, key.replace(/Slot$/, ""));
  check(got.r?.result === "paid" && got.m === want, `DEC-135 [after] ${key}: "${got.m}"`);
}
const newBody = await body();
check(newBody.startsWith(prevBody.slice(0, prevBody.indexOf("  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Payment received',")))
  && newBody.endsWith(prevBody.slice(prevBody.indexOf("  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Payment received',")))
  && newBody.length > prevBody.length && newBody.includes("CHANGED (DEC-135)"),
  "[after] the body is the previous one with one block added before the notices, nothing else");
const g = (await db.query(`select has_function_privilege('anon', p, 'execute') a, has_function_privilege('authenticated', p, 'execute') b,
  has_function_privilege('service_role', p, 'execute') s
  from (select to_regprocedure('public.declutter_mark_order_paid(uuid, text, integer, timestamptz, integer)')::oid p) x`)).rows[0];
check(!g.a && !g.b && g.s, `[grants] anon ${g.a}, authenticated ${g.b}, service_role ${g.s}`);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
