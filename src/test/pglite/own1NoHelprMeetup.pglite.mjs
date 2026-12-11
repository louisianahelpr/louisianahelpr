#!/usr/bin/env node
/**
 * PGlite proof for 20261211170000_declutter_no_helpr_becomes_a_meetup.sql (DEC-195 part 2, owner 2026-12-11): no Helpr
 * took the delivery and the seller only offers meetups, so the order becomes a meetup: the delivery fee back in full,
 * the order still paid, both sides told, the seller's address never readable by the buyer, and the meetup can be booked,
 * finished and paid out. A listing that allows porch or door pickup falls back exactly as before.
 *
 *   node src/test/pglite/own1NoHelprMeetup.pglite.mjs                    # applies the migration 3x: ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/own1NoHelprMeetup.pglite.mjs # RED: the bodies before it
 *   MUTANT=<name> node src/test/pglite/own1NoHelprMeetup.pglite.mjs      # a planted defect: must FAIL
 *
 * World: the columns these functions read. Every function that decides anything here is the REAL newest body before the
 * migration (REAL below), under a role with RLS-free tables. Stubbed, and said so: declutter_notify / _strict /
 * declutter_pickup_remind (record the notice), declutter_notice_about, require_feature, is_caller_banned,
 * declutter_consume_fee_debt and declutter_manager_share_cents (0), declutter_refund_gift_split (0),
 * declutter_close_paid_order (records its reason and refunds the order), declutter_delivery_tip_open, auth.uid().
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261211170000_declutter_no_helpr_becomes_a_meetup.sql";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The seller's notice loses its pickup kind, so it files under sales.
  kind: ["(o.seller_id, 'declutter_pickups', 'Set up a meetup", "(o.seller_id, 'payment', 'Set up a meetup"],
  // Back to a pickup at the seller's home whatever the listing says.
  home: ["      IF NOT v_home THEN", "      IF false THEN"],
  // Every fallback becomes a meetup, a porch or door listing too.
  always: ["      IF NOT v_home THEN", "      IF true THEN"],
  // The freeze still refuses a meetup.
  freeze: ["NEW.handover IN ('pickup_home', 'meetup')", "NEW.handover = 'pickup_home'"],
  // The buyer can't cancel from the meetup.
  cancel: ["NOT IN ('pickup_home', 'meetup')", "NOT IN ('pickup_home')"],
  // The agreed time is refused when the seller has no pickup times.
  slot: ["    RETURN v_local::time BETWEEN time '08:00' AND time '19:30';", "    NULL;"],
  // The frozen place's address is handed to a delivery or meetup buyer again.
  place: ["COALESCE(o.handover, '') IN ('porch', 'pickup_home'));", "true);"],
};
const skip = process.env.NEW_MIGRATION === "skip";
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replaceAll(m[0], m[1]);
}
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
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), STRANGER = U(3);
const HOME = "12 Private Ln, Houma, LA 70360", PLACE = "9 Side Porch Rd, Houma, LA 70360";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
  create table storage.objects (bucket_id text, name text, created_at timestamptz default now());
  create function public.require_feature(k text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select false $f$;
  create function public.is_test_subject(u uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_in_agreed_sale(i uuid, u uuid) returns boolean language sql stable as $f$ select false $f$;
  create table public.profiles (user_id uuid primary key, stripe_account_id text);
  create table public.user_roles (user_id uuid, role text);
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid default null)
    returns void language sql as $f$ insert into public.notes values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create function public.declutter_pickup_remind(p_user uuid, p_title text, p_message text, p_link text, p_other uuid)
    returns void language sql as $f$ insert into public.notes values (p_user, 'remind', p_title, p_message, p_link, p_other) $f$;
  create function public.declutter_notice_about(p uuid) returns void language sql as $f$ select $f$;
  create function public.declutter_notice_ref(p uuid) returns void language sql as $f$ select $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text not null, handovers text[], porch_ok boolean default false, status text default 'sold', updated_at timestamptz);
  create table public.declutter_item_private (item_id uuid primary key, pickup_address text, pickup_lat numeric, pickup_lng numeric);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, buyer_id uuid, seller_id uuid,
    status text default 'paid', price_cents integer default 4000, created_at timestamptz default now());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, handover text, paid_with text default 'card',
    stripe_payment_intent_id text, gift_cents integer default 0, items_cents integer default 4000, premium_cents integer default 270, tax_cents integer default 0,
    delivery_cents integer default 1800, shipping_cents integer default 0, setup_fee_cents integer default 0, total_cents integer default 6070,
    card_fee_cents integer default 206, fee_rule text, paid_at timestamptz default now(), book_by timestamptz, book_by_reminded_24_at timestamptz,
    book_by_reminded_2_at timestamptz, pickup_slot_start timestamptz, pickup_slot_end timestamptz, close_reason text, closed_at timestamptz,
    handed_over_at timestamptz, is_seed boolean default false);
  create table public.declutter_order_porch_places (order_id uuid primary key, seller_id uuid, place_id uuid, label text, address text, area text,
    lat numeric, lng numeric, weekdays smallint[], windows jsonb);
  create table public.declutter_meetup_spots (id uuid primary key, seller_id uuid, windows jsonb);
  create table public.declutter_order_meetups (order_id uuid primary key, spot_id uuid, spot_name text, spot_lat numeric, spot_lng numeric);
  create table public.declutter_pickup_windows (seller_id uuid, weekday smallint, starts_local time, ends_local time, created_at timestamptz default now());
  create table public.declutter_bookings (order_id uuid primary key, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz,
    pickup_day date, porch_mode text, porch_until timestamptz, buyer_reschedules integer default 0, seller_reschedules integer default 0,
    buyer_rebooked boolean default false, buyer_missed_at timestamptz, reminded_slot_start timestamptz, updated_at timestamptz);
  create table public.declutter_handovers (order_id uuid primary key, code text, seller_confirmed_at timestamptz, picked_up_at timestamptz,
    picked_up_photo_path text, picked_up_distance_m integer, confirmed_at timestamptz, confirmed_by text, set_out_at timestamptz, set_out_photo_path text,
    no_show_reported_at timestamptz, no_show_answer_by timestamptz, porch_quiet_alerted_at timestamptz);
  create table public.declutter_problems (id uuid primary key default gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text, reason text,
    note text, photo_paths text[], status text default 'open', withdrawn_at timestamptz, created_at timestamptz default now(), is_seed boolean);
  create table public.declutter_payouts (id uuid primary key default gen_random_uuid(), order_id uuid unique, seller_id uuid, items_cents integer,
    delivery_cents integer, manager_share_cents integer, debt_cents integer, amount_cents integer, status text);
  create table public.declutter_order_manager_shares (order_id uuid, manager_id uuid, grant_id uuid, share_type text, share_pct integer);
  create table public.declutter_seller_deliveries (order_id uuid, status text, delivered_at timestamptz, slot_start timestamptz);
  create table public.shipments (declutter_order_id uuid, tracking_status text, delivered_at timestamptz);
  create table public.declutter_delivery_refunds (id uuid primary key default gen_random_uuid(), order_id uuid unique, stripe_payment_intent_id text,
    reason text, refund_cents integer, gift_refund_cents integer);
  create table public.declutter_refunds (order_id uuid, reason text);
  create table public.helpr_tasks (id uuid primary key, status text, helpr_id uuid, source_kind text, source_id uuid, pickup_slot_start timestamptz);
  create table public.declutter_order_deliveries (order_id uuid, task_id uuid);
  create function public.declutter_new_handover_code() returns text language sql as $f$ select '1234' $f$;
  create function public.declutter_refund_gift_split(o uuid, c integer) returns integer language sql as $f$ select 0 $f$;
  create function public.declutter_manager_share_cents(o uuid) returns integer language sql as $f$ select 0 $f$;
  create function public.declutter_consume_fee_debt(s uuid, r text, c integer) returns integer language sql as $f$ select 0 $f$;
  create function public.declutter_delivery_tip_open(o uuid) returns boolean language sql as $f$ select false $f$;
  create function public.helpr_task_distance_m(a numeric, b numeric, c numeric, d numeric) returns integer language sql as $f$ select 0 $f$;
  create function public.handover_photo_is_fresh(b text, p text) returns boolean language sql as $f$ select true $f$;
  create table public.closes (order_id uuid, reason text, strike_side text);
  create function public.declutter_close_paid_order(p_order uuid, p_reason text, p_side text, p_why text, p_words text) returns jsonb language plpgsql as $f$
    begin insert into public.closes values (p_order, p_reason, p_side);
      insert into public.declutter_refunds values (p_order, p_reason);
      update public.declutter_orders set status = 'refunded' where id = p_order;
      return jsonb_build_object('result', 'refunding', 'refund_cents', 4064, 'fee_policy', 'keep_card_fee'); end $f$;
`);
const REAL = ["declutter_order_items_named", "declutter_lock_order", "declutter_order_side", "declutter_pickup_anchor", "declutter_card_fee_estimate",
  "declutter_delivery_reserved_cents", "declutter_meetup_rules", "declutter_held_address_closed", "declutter_address_access", "declutter_item_address",
  "declutter_order_is_porch_day", "declutter_slot_in_windows", "declutter_door_place_line", "declutter_pickup_when",
  "declutter_delivery_refund", "declutter_orders_fee_rule_frozen", "declutter_orders_set_book_by", "declutter_delivery_on_task_event",
  "declutter_no_helpr_refusal", "declutter_no_helpr_choice", "declutter_cancel_after_no_helpr", "declutter_order_slot_in_windows",
  "declutter_order_pickup_windows", "declutter_order_had_open_slot", "declutter_checkout_pickup_end", "declutter_order_place", "declutter_book_pickup",
  "declutter_complete_handover", "declutter_confirm_handover", "declutter_seller_picked_up", "declutter_pickup_reminder_sweep", "declutter_book_by_reminder_sweep"];
await db.exec("set check_function_bodies = off;");
for (const fn of REAL) await db.exec(newestBefore(fn, THIS));
await db.exec(`
  create trigger t_freeze before update on public.declutter_orders for each row execute function public.declutter_orders_fee_rule_frozen();
  create trigger t_bookby before insert or update of status on public.declutter_orders for each row execute function public.declutter_orders_set_book_by();`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3)`, e.message); }
}

let n = 0;
const O = (k) => `22222222-0000-0000-0000-${String(k).padStart(12, "0")}`;
const I = (k) => `44444444-0000-0000-0000-${String(k).padStart(12, "0")}`;
/** A paid Helpr delivery of one item per entry of `ways` (null = an older listing with no ticks). `place`: a frozen place. */
async function delivery(ways, { place = false, paidAgo = "49 hours" } = {}) {
  const o = O(++n);
  await db.query(`insert into public.declutter_orders (id, buyer_id, seller_id, status, handover, stripe_payment_intent_id, paid_at)
    values ($1, $2, $3, 'paid', 'delivery', 'pi_' || $4::text, now() - $5::interval)`, [o, BUYER, SELLER, String(n), paidAgo]);
  for (const [k, w] of ways.entries()) {
    const i = I(n * 10 + k);
    await db.query(`insert into public.declutter_items (id, seller_id, title, handovers) values ($1, $2, 'Blue mug', $3)`, [i, SELLER, w]);
    await db.query(`insert into public.declutter_item_private values ($1, $2, 29.6, -90.7)`, [i, HOME]);
    await db.query(`insert into public.declutter_cart_items (item_id, order_id, buyer_id, seller_id) values ($1, $2, $3, $4)`, [i, o, BUYER, SELLER]);
  }
  if (place) await db.query(`insert into public.declutter_order_porch_places values ($1, $2, null, 'Porch', $3, 'Houma', 29.6, -90.7, '{1}', '[{"weekday":1,"starts":"09:00","ends":"10:00"}]')`, [o, SELLER, PLACE]);
  return { o, item: I(n * 10) };
}
const row = async (o) => (await db.query(`select * from public.declutter_orders where id = $1`, [o])).rows[0];
const as = async (uid, sql, p = []) => {
  await db.query(`select set_config('test.uid', $1, false)`, [uid]);
  try { return { rows: (await db.query(sql, p)).rows }; } catch (e) { return { error: e.message }; } finally { await db.query(`select set_config('test.uid', '', false)`); }
};
const unfilled = async (o) => {
  await db.exec(`truncate public.notes;`);
  try { return { out: (await db.query(`select public.declutter_delivery_on_task_event($1, null, 'unfilled', 'sweep') r`, [o])).rows[0].r }; } catch (e) { return { error: e.message }; }
};
const notes = async () => (await db.query(`select * from public.notes order by at`)).rows;
/** Every read a buyer has that could carry the seller's address. */
const buyerSees = async ({ o, item }) => JSON.stringify([await as(BUYER, `select * from public.declutter_item_address($1)`, [item]), await as(BUYER, `select * from public.declutter_order_place($1)`, [o])]);

// 1. While the Helpr delivery runs, the buyer reads no address, with or without a frozen place.
const live = await delivery([["delivery", "meetup"]], { place: true });
const s1 = await buyerSees(live);
check(!s1.includes(HOME) && !s1.includes(PLACE), "[private] a Helpr-delivery buyer reads neither the home nor the frozen pickup place", s1);
check(JSON.stringify(await as(SELLER, `select * from public.declutter_order_place($1)`, [live.o])).includes(PLACE), "[private] the seller still reads their own place");

// 2. Meetup-only listings become a meetup: money, words, privacy.
for (const [name, ways, opts] of [["meetup only", [["meetup"]], {}], ["meetup + Helpr delivery", [["delivery", "meetup"]], {}],
  ["meetup with a place frozen for the Helpr", [["delivery", "meetup"]], { place: true }], ["a bundle where one item is meetup only", [["porch", "meetup"], ["meetup"]], {}]]) {
  const d = await delivery(ways, opts);
  const before = await row(d.o);
  const r = await unfilled(d.o);
  const a = await row(d.o);
  check(!r.error && a.handover === "meetup" && a.status === "paid", `[${name}] the order is a paid meetup`, r.error ?? a.handover);
  const rf = (await db.query(`select reason, refund_cents from public.declutter_delivery_refunds where order_id = $1`, [d.o])).rows;
  check(rf.length === 1 && rf[0].reason === "no_helpr" && rf[0].refund_cents === before.delivery_cents, `[${name}] the whole delivery fee comes back, once`, rf);
  check(a.total_cents === before.total_cents && a.delivery_cents === before.delivery_cents && a.items_cents === before.items_cents, `[${name}] no amount on the order moves`);
  check(a.book_by && +a.book_by === +a.paid_at + 7 * 864e5, `[${name}] book by is the 7-day mark`, a.book_by);
  const ns = await notes();
  const b = ns.find((x) => x.user_id === BUYER), s = ns.find((x) => x.user_id === SELLER);
  check(ns.length === 2 && b?.title === "No Helpr took your delivery" && /\$18\.00 you paid for delivery is coming back to you\./.test(b.message) && /public place and a time/.test(b.message) && /cancel the sale for a refund/.test(b.message), `[${name}] the buyer is told: money back, meet up, or cancel`, b);
  check(s?.kind === "declutter_pickups" && s.title === "Set up a meetup with the buyer" && /public place and a time/.test(s.message) && /We don't show them your home address/.test(s.message), `[${name}] the seller is told the same`, s);
  check(!ns.some((x) => /pick up at the seller's home|pickup at your home/.test(x.message)), `[${name}] nobody is told to go to the seller's home`, ns);
  const seen = await buyerSees(d);
  check(!seen.includes(HOME) && !seen.includes(PLACE), `[${name}] the buyer reads no address`, seen);
}

// 3. Listings that allow a pickup at the seller's fall back as before.
for (const [name, ways] of [["porch", [["porch", "meetup"]]], ["door", [["pickup_home"]]], ["older, no ticks", [null]], ["a porch item and an older one", [["porch"], null]]]) {
  const d = await delivery(ways);
  const r = await unfilled(d.o);
  const a = await row(d.o);
  const ns = await notes();
  check(!r.error && a.handover === "pickup_home", `[${name}] still a pickup at the seller's`, r.error ?? a.handover);
  check(ns.length === 2 && /Book a time to pick up at the seller's home/.test(ns.find((x) => x.user_id === BUYER)?.message) && ns.some((x) => x.title === "The buyer will pick it up"), `[${name}] today's words`, ns);
  check((await buyerSees(d)).includes(HOME), `[${name}] the buyer can read where to come`);
}
const late = await delivery([["meetup"]], { paidAgo: "6 days" });
await unfilled(late.o);
check((await row(late.o)).status === "refunded" && (await db.query(`select reason from public.closes where order_id = $1`, [late.o])).rows[0]?.reason === "admin_no_fault", "[under 48 hours left] closed as nobody's fault, as before");

// 4. The freeze: only a paid delivery, only to those two.
const fz = await delivery([["meetup"]]);
for (const to of ["porch", "seller_delivery", "ship"]) {
  const r = await as("", `update public.declutter_orders set handover = '${to}' where id = $1`, [fz.o]);
  check(/order_handover_frozen/.test(r.error ?? ""), `[freeze] a paid delivery can't become ${to}`, r);
}

// 5. From the meetup: cancel, or book, finish and pay out. The seller has no pickup times at all.
const c = await delivery([["meetup"]]);
await unfilled(c.o);
const choice = (await as(BUYER, `select public.declutter_no_helpr_choice($1) c`, [c.o])).rows?.[0]?.c;
check(choice?.refund_cents === 6070 - 1800 - 206 && choice?.delivery_refunded_cents === 1800, "[cancel] the buyer sees what comes back (the same sums as today's pickup fallback)", choice);
const can = await as(BUYER, `select public.declutter_cancel_after_no_helpr($1) c`, [c.o]);
check(!can.error && (await db.query(`select reason, strike_side from public.closes where order_id = $1`, [c.o])).rows[0]?.reason === "buyer_cancelled", "[cancel] and can cancel, no strike", can);

const at = async (days, hhmm) => (await db.query(`select (((now() at time zone 'America/Chicago')::date + $1::int + $2::time) at time zone 'America/Chicago')::text t`, [days, hhmm])).rows[0].t;
for (const who of ["buyer", "seller"]) {
  const m = await delivery([["delivery", "meetup"]], { place: who === "seller" });
  await unfilled(m.o);
  const w = (await as(BUYER, `select * from public.declutter_order_pickup_windows($1)`, [m.o])).rows;
  check(w?.length === 7 && w.every((x) => x.starts === "08:00:00" && x.ends === "20:00:00"), `[${who} finishes] the card offers every day, 8 AM to 8 PM`, w);
  check(/invalid_slot/.test((await as(BUYER, `select public.declutter_book_pickup($1, $2::timestamptz)`, [m.o, await at(1, "03:00")])).error ?? ""), `[${who} finishes] 3 AM is refused`);
  check(/item_not_found/.test((await as(STRANGER, `select public.declutter_book_pickup($1, $2::timestamptz)`, [m.o, await at(1, "15:00")])).error ?? ""), `[${who} finishes] a stranger can't book`);
  const bk = await as(BUYER, `select public.declutter_book_pickup($1, $2::timestamptz) r`, [m.o, await at(1, "15:00")]);
  check(bk.rows?.[0]?.r?.result === "booked", `[${who} finishes] the agreed time books`, bk);
  check((await as(BUYER, `select public.declutter_no_helpr_choice($1) c`, [m.o])).rows?.[0]?.c == null, `[${who} finishes] booked: the cancel is gone, the sale goes ahead`);
  await db.exec(`truncate public.notes; update public.declutter_bookings set slot_start = now() + interval '55 minutes' where order_id = '${m.o}';`);
  await db.query(`select public.declutter_pickup_reminder_sweep()`);
  const rem = await notes();
  check(rem.length === 2 && rem.every((x) => /at the place you agreed on in chat\./.test(x.message) && !/safe spot|I'm here/.test(x.message)), `[${who} finishes] the reminder says the place they agreed on`, rem);
  await db.query(`update public.declutter_bookings set slot_start = now() - interval '5 minutes' where order_id = $1`, [m.o]);
  if (who === "seller") {
    const sp = await as(SELLER, `select public.declutter_seller_picked_up($1, null) r`, [m.o]);
    check(sp.rows?.[0]?.r?.result === "seller_confirmed", `[seller finishes] "Handed over" is taken`, sp);
  }
  const got = await as(BUYER, `select public.declutter_confirm_handover($1, 'buyer', null) r`, [m.o]);
  const p = (await db.query(`select amount_cents, delivery_cents, status from public.declutter_payouts where order_id = $1`, [m.o])).rows;
  check(got.rows?.[0]?.r?.result === "handed_over" && p.length === 1 && p[0].amount_cents === 4000 && p[0].delivery_cents === 0 && p[0].status === "pending",
    `[${who} finishes] "I got it" ends it and the seller is owed the item price`, { got, p });
  check(!(await buyerSees(m)).includes(PLACE), `[${who} finishes] still no address after the handover`);
}

// 6. A meetup chosen at checkout (a spot on the order) keeps the seller's own times.
const spot = await delivery([["meetup"]]);
await db.exec(`alter table public.declutter_orders disable trigger t_freeze; update public.declutter_orders set handover = 'meetup' where id = '${spot.o}'; alter table public.declutter_orders enable trigger t_freeze;
  insert into public.declutter_order_meetups values ('${spot.o}', null, 'Police station lot', 29.6, -90.7);`);
check((await as(BUYER, `select * from public.declutter_order_pickup_windows($1)`, [spot.o])).rows?.length === 0, "[chosen meetup] no made-up times: the seller's own (none here)");
check(/invalid_slot/.test((await as(BUYER, `select public.declutter_book_pickup($1, $2::timestamptz)`, [spot.o, await at(1, "15:00")])).error ?? ""), "[chosen meetup] and a time outside them is refused");

// 7. The book-by reminder reaches the meetup too.
const bb = await delivery([["meetup"]]);
await unfilled(bb.o);
await db.exec(`truncate public.notes; update public.declutter_orders set status = 'handed_over' where id <> '${bb.o}';
  update public.declutter_orders set book_by = '2026-12-12T18:00:00Z' where id = '${bb.o}';`);
await db.query(`select public.declutter_book_by_reminder_sweep('2026-12-12T15:00:00Z')`);
const bbn = await notes();
check(bbn.length === 1 && /^Book a time to meet/.test(bbn[0].message), "[book by] the buyer is reminded to book a time to meet", bbn);

const acl = (await db.query(`select proname, has_function_privilege('anon', oid, 'execute') a, has_function_privilege('authenticated', oid, 'execute') u from pg_proc
  where proname in ('declutter_delivery_on_task_event', 'declutter_no_helpr_refusal', 'declutter_order_slot_in_windows', 'declutter_order_pickup_windows', 'declutter_order_place', 'declutter_pickup_reminder_sweep')`)).rows;
const CLIENT = new Set(["declutter_order_pickup_windows", "declutter_order_place"]);
check(skip || (acl.length === 6 && acl.every((r) => !r.a && r.u === CLIENT.has(r.proname))), "[grants] as they were", acl);
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
