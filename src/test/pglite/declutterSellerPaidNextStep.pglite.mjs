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
 * Part 2, the DEC-135 review (20261208003100_declutter_seller_paid_names_buyer_bank_first.sql, run 3x over 20261208002317):
 *   BEFORE  "The buyer paid ..." always, and a seller with no payouts set up is never told to add a bank.
 *   AFTER   the buyer is named (member_display_name) unless declutter_names_hidden; a seller whose
 *           profiles.stripe_payouts_enabled is not true reads the add-your-bank line and the bell opens /profile?tab=payment.
 *   NEW_MIGRATION=skip2 node src/test/pglite/declutterSellerPaidNextStep.pglite.mjs  # RED for part 2 alone
 *
 * Part 3, the DEC-135 second review (20261208003200_declutter_seller_paid_bank_line_no_promise.sql, run 3x over 20261208003100):
 *   BEFORE  the bank line says "so your money goes out right after the handover." right after "You're paid 24 hours after
 *           the handover." (and a first payout to a new bank can take 7 to 14 days, DEC-295).
 *   AFTER   "Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout."; the body is otherwise
 *           20261208003100's byte for byte.
 *   NEW_MIGRATION=skip3 node src/test/pglite/declutterSellerPaidNextStep.pglite.mjs  # RED for part 3 alone
 *   member_display_name and declutter_names_hidden are the real newest definitions, read from the migrations.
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
const NEW_FILE2 = "20261208003100_declutter_seller_paid_names_buyer_bank_first.sql";
const RED = process.env.NEW_MIGRATION === "skip";
// NEW_MIGRATION=skip2: only part 2's migration is left out (its AFTER checks run on 20261208002317; expect FAILs).
const RED2 = RED || process.env.NEW_MIGRATION === "skip2";
const NEW_FILE3 = "20261208003200_declutter_seller_paid_bank_line_no_promise.sql";
// NEW_MIGRATION=skip3: only part 3's migration is left out (its AFTER checks run on 20261208003100; expect FAILs).
const RED3 = RED2 || process.env.NEW_MIGRATION === "skip3";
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
  create table public.profiles (user_id uuid primary key, full_name text, stripe_payouts_enabled boolean, ban_status text,
    auto_suspended_until timestamptz);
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

// Part 2's two readers, the real newest definitions (the old definitions never call them).
for (const fn of ["member_display_name", "declutter_names_hidden"]) await db.exec(newestBefore(fn, NEW_FILE2).sql);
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
  const row = (await db.query(`select message, link from public.notices where user_id = $1 and title = 'Buyer paid' order by ctid desc limit 1`, [SELLER])).rows[0];
  return { r, m: row?.message, link: row?.link };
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
// ── Part 2: the DEC-135 review, over 20261208002317 ──
// The 20261208003100 wording, checked here as that migration wrote it; part 3 below replaces it.
const BANK = " Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.";
const DELIVERY = 'paid $30 for "Lamp". A Helpr picks it up from you and brings it to them. Open Selling to see when. You\'re paid 24 hours after the handover.';
const b2 = await sellerNotice(false, "delivery");
check(b2.m === `The buyer ${DELIVERY}` && b2.link === "/declutter?view=selling",
  `[before, part 2] a seller with no payouts reads no bank line, the buyer is not named: "${b2.m}" -> ${b2.link}`);
const prevBody2 = await body();
const mig2 = readFileSync(MIG_DIR + NEW_FILE2, "utf8");
for (let i = 0; i < (RED2 ? 0 : 3); i++) {
  try { await db.exec(mig2); check(true, `part 2: the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `part 2: the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
// No profile rows: no name to show, payouts not on.
let a = await sellerNotice(false, "delivery");
check(a.r?.result === "paid" && a.m === `The buyer ${DELIVERY}${BANK}` && a.link === "/profile?tab=payment",
  `DEC-135 review [after] no payouts set up: the bank line and the payment tab: "${a.m}" -> ${a.link}`);
await db.query(`insert into public.profiles (user_id, full_name, stripe_payouts_enabled) values ($1, 'Nikki Broussard', null), ($2, 'Sam Seller', false)`, [BUYER, SELLER]);
a = await sellerNotice(false, "delivery");
check(a.m === `Nikki B. ${DELIVERY}${BANK}` && a.link === "/profile?tab=payment",
  `DEC-135 review [after] payouts false: named buyer and the bank line: "${a.m}" -> ${a.link}`);
await db.query(`update public.profiles set stripe_payouts_enabled = true where user_id = $1`, [SELLER]);
a = await sellerNotice(true, "porch");
check(a.m === 'Nikki B. paid $30 for "Lamp". Pickup: Sat, Dec 12 at 9:00 AM. Once it\'s out, post a photo of it from Selling. That photo is how you get paid. You\'re paid 24 hours after the handover.'
  && a.link === "/declutter?view=selling", `DEC-135 review [after] payouts on: the buyer named, no bank line, Selling: "${a.m}" -> ${a.link}`);
await db.query(`update public.profiles set ban_status = 'banned' where user_id = $1`, [BUYER]);
a = await sellerNotice(false, "delivery");
check(a.m === `The buyer ${DELIVERY}`, `DEC-135 review [after] a banned buyer is not named (declutter_names_hidden): "${a.m}"`);
await db.query(`update public.profiles set ban_status = null, full_name = '   ' where user_id = $1`, [BUYER]);
a = await sellerNotice(false, "delivery");
check(a.m === `The buyer ${DELIVERY}`, `DEC-135 review [after] a buyer with a blank name stays "The buyer": "${a.m}"`);
const buyerMsg = (await db.query(`select message from public.notices where user_id = $1 and title = 'Payment received' order by ctid desc limit 1`, [BUYER])).rows[0]?.message;
check(buyerMsg === 'You paid $30 for "Lamp". Next: see Buying.', `[after, part 2] the buyer's notice is unchanged: "${buyerMsg}"`);
// The body is 20261208002317's with only the two marked changes.
const newBody2 = await body();
const DECL_ADD = "  -- CHANGED (DEC-135 review): who the seller's \"Buyer paid\" names, and whether their payouts are on.\n  v_buyer_name text;\n  v_payouts_on boolean;\n";
const sellerAt = (b) => b.indexOf("  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Buyer paid',");
const oldSeller = prevBody2.slice(sellerAt(prevBody2), prevBody2.indexOf("  PERFORM public.declutter_claim_setup_fee", sellerAt(prevBody2)));
const newStart = newBody2.indexOf("  -- CHANGED (DEC-135 review): name the buyer");
const newEnd = newBody2.indexOf("  PERFORM public.declutter_claim_setup_fee", newStart);
const rebuilt = newStart < 0 ? "" : (newBody2.slice(0, newStart) + oldSeller + newBody2.slice(newEnd)).replace(DECL_ADD, "");
check(!RED2 && rebuilt === prevBody2, "[after, part 2] the body is 20261208002317's with only the declarations and the seller's notice changed");

// ── Part 3: the DEC-135 second review, over 20261208003100 ──
const BANK3 = " Add your bank with Stripe now (about 5 minutes) so nothing holds up your payout.";
await db.query(`update public.profiles set full_name = 'Nikki Broussard' where user_id = $1`, [BUYER]);
await db.query(`update public.profiles set stripe_payouts_enabled = false where user_id = $1`, [SELLER]);
const prevBody3 = await body();
const mig3 = readFileSync(MIG_DIR + NEW_FILE3, "utf8");
for (let i = 0; i < (RED3 ? 0 : 3); i++) {
  try { await db.exec(mig3); check(true, `part 3: the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `part 3: the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
a = await sellerNotice(false, "delivery");
check(a.r?.result === "paid" && a.m === `Nikki B. ${DELIVERY}${BANK3}` && a.link === "/profile?tab=payment",
  `DEC-135 second review [after] the bank line makes no timing promise: "${a.m}" -> ${a.link}`);
check(!(a.m ?? "").includes("right after the handover"), `DEC-135 second review [after] no "right after the handover": "${a.m}"`);
a = await sellerNotice(true, "porch");
check(a.m === `Nikki B. paid $30 for "Lamp". Pickup: Sat, Dec 12 at 9:00 AM. Once it's out, post a photo of it from Selling. That photo is how you get paid. You're paid 24 hours after the handover.${BANK3}`,
  `DEC-135 second review [after] a porch seller with no bank: "${a.m}"`);
await db.query(`update public.profiles set stripe_payouts_enabled = true where user_id = $1`, [SELLER]);
a = await sellerNotice(false, "delivery");
check(a.m === `Nikki B. ${DELIVERY}` && a.link === "/declutter?view=selling", `DEC-135 second review [after] payouts on: no bank line: "${a.m}" -> ${a.link}`);
const newBody3 = await body();
check(!RED3 && newBody3 === prevBody3.replace(BANK, BANK3) && newBody3 !== prevBody3,
  "[after, part 3] the body is 20261208003100's with only the bank sentence changed");

const g = (await db.query(`select has_function_privilege('anon', p, 'execute') a, has_function_privilege('authenticated', p, 'execute') b,
  has_function_privilege('service_role', p, 'execute') s
  from (select to_regprocedure('public.declutter_mark_order_paid(uuid, text, integer, timestamptz, integer)')::oid p) x`)).rows[0];
check(!g.a && !g.b && g.s, `[grants] anon ${g.a}, authenticated ${g.b}, service_role ${g.s}`);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
