#!/usr/bin/env node
/**
 * PGlite proof for *_free_pick_books_the_time_beside_a_pending_checkout (FTU-1761): when the picked asker also has a
 * checkout with the same giver waiting on its payment page, the pick still books the asked time as its own $0 free
 * order (made already paid, so declutter_orders_one_awaiting is never hit), and the free line is never put in that
 * pending checkout. Before: the pick fell back to the 48-hour cart path.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/freePickBesidePendingCheckout.pglite.mjs
 *   MUTANT=awaiting|insertawaiting|nopaidat node src/test/pglite/freePickBesidePendingCheckout.pglite.mjs   # each must FAIL
 *
 * World: the same tables and stubs as freePickConfirmsTheTime.pglite.mjs; the NEWEST definitions before this
 * migration, read from the migrations, never retyped. The migration then runs verbatim 3x (or once mutated).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_free_pick_books_the_time_beside_a_pending_checkout.sql"));
if (!FILE) throw new Error("migration *_free_pick_books_the_time_beside_a_pending_checkout.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // The old condition back: a pending checkout with the giver throws the asked time away.
  awaiting: ["     AND NOT EXISTS (SELECT 1 FROM public.declutter_items i\n",
    "     AND NOT EXISTS (SELECT 1 FROM public.declutter_orders o WHERE o.buyer_id = v_req.requester_id AND o.seller_id = v_uid AND o.status = 'awaiting_payment')\n     AND NOT EXISTS (SELECT 1 FROM public.declutter_items i\n"],
  // The free order made as awaiting_payment again (it then meets declutter_orders_one_awaiting).
  insertawaiting: ["'free', 'paid', 0)", "'free', 'awaiting_payment', 0)"],
  // paid_at never set (the admin bell's "Order paid" never fires).
  nopaidat: ["      UPDATE public.declutter_orders SET paid_at = now() WHERE id = v_order AND paid_at IS NULL;\n", ""],
};
const MUTANT = process.env.MUTANT;
if (MUTANT) {
  for (const m of MUTANT.split(",")) {
    const [find, repl] = MUTANTS[m] ?? [];
    if (!find || !FIX.includes(find)) throw new Error(`mutant ${m}: text not found in the migration`);
    FIX = FIX.replace(find, repl);
  }
  console.log(`MUTANT=${MUTANT}: expect FAILs`);
}
const { P: GIVER, A: ASKER, C: ASKER2 } = USERS;
const { check, failures } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create table public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid, current_price_cents integer,
    status text, is_seed boolean default false, title text, porch_ok boolean not null default true, handovers text[],
    updated_at timestamptz);
  create table public.declutter_free_requests (id uuid primary key default gen_random_uuid(), item_id uuid, requester_id uuid,
    seller_id uuid, status text not null default 'open', created_at timestamptz not null default now(), closed_at timestamptz,
    pickup_at timestamptz);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid,
    seller_id uuid, price_cents integer, source text, offer_id uuid, checkout_by timestamptz,
    status text not null default 'in_cart', order_id uuid, closed_at timestamptz);
  create table public.declutter_orders (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, handover text,
    items_cents integer, premium_cents integer, tax_cents integer, delivery_cents integer, total_cents integer,
    setup_fee_cents integer, card_fee_cents integer, paid_with text, status text not null default 'awaiting_payment',
    paid_at timestamptz);
  create unique index declutter_orders_one_awaiting on public.declutter_orders (buyer_id, seller_id) where status = 'awaiting_payment';
  create table public.declutter_bookings (order_id uuid primary key, buyer_id uuid, seller_id uuid, slot_start timestamptz,
    slot_end timestamptz);
  create table public.declutter_handovers (order_id uuid primary key, code text);
  create table public.declutter_offers (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
    closed_at timestamptz, updated_at timestamptz, voided_by_line uuid);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_pickup_windows (id uuid primary key default gen_random_uuid(), seller_id uuid, weekday smallint,
    starts_local time, ends_local time);
  create table public.declutter_porch_places (id uuid primary key default gen_random_uuid(), seller_id uuid, position smallint,
    label text, address text, area text, lat numeric, lng numeric, weekdays smallint[], windows jsonb);
  create table public.declutter_porch_place_choices (buyer_id uuid, seller_id uuid, place_id uuid, primary key (buyer_id, seller_id));
  create table public.declutter_order_porch_places (order_id uuid primary key, seller_id uuid, place_id uuid, label text,
    address text, area text, lat numeric, lng numeric, weekdays smallint[], windows jsonb);
  create table public.declutter_seller_porch_days (seller_id uuid primary key, weekdays smallint[]);
  create table public.verified (user_id uuid primary key);
  create table public.user_roles (user_id uuid, role text);
  create table public.notices (user_id uuid, title text, body text);
  create function public.require_feature(text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_assert_member(boolean) returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.are_users_blocked(uuid, uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_member_out(uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.seed_hidden_for(uuid) returns boolean language sql stable as $f$ select false $f$;
  -- has_role answers only about the caller (or for an admin caller): the giver asking about the picked person gets false.
  create function public.has_role(uuid, text) returns boolean language sql stable as $f$ select false $f$;
  create function public.identity_check_exempt(uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.is_identity_verified(p uuid) returns boolean language sql stable security definer as
    $f$ select exists (select 1 from public.verified v where v.user_id = p) $f$;
  -- Newer than freePickConfirmsTheTime's world: what the newest declutter_take_item and declutter_order_slot_in_windows read.
  create table public.declutter_order_meetups (order_id uuid primary key, spot_id uuid);
  create table public.declutter_meetup_spots (id uuid primary key, seller_id uuid, windows jsonb);
  create table public.profiles (user_id uuid primary key, full_name text);
  alter table public.declutter_offers add column wanted_id uuid;
  create function public.continue_day_label(date, time) returns text language sql as $f$ select 'tomorrow' $f$;
  create function public.declutter_buyer_fee_cents(integer) returns integer language sql as $f$ select 0 $f$;
  create function public.declutter_free_hold_charge_words(uuid) returns text language sql as $f$ select 'Nothing is charged.' $f$;
  create function public.declutter_names_hidden(uuid, uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_notice_ref(uuid) returns void language sql as $f$ select $f$;
  create function public.is_test_subject(uuid) returns boolean language sql as $f$ select false $f$;
  create function public.member_display_name(text, text default 'A neighbor') returns text language sql as $f$ select coalesce($1, $2) $f$;
  create function public.declutter_new_handover_code() returns text language sql as $f$ select '1234' $f$;
  create function public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_actor uuid)
    returns void language sql security definer as $f$ insert into public.notices values (p_user, p_title, p_body) $f$;
`;

const OLD = ["declutter_is_porch_day", "declutter_order_is_porch_day", "declutter_order_porch_place_freeze_hours", "declutter_hold_length", "declutter_price_text", "declutter_slot_in_windows", "declutter_place_windows_valid",
  "declutter_place_windows_fill", "declutter_order_slot_in_windows", "declutter_take_item", "declutter_pick_free_request"]
  .map((n) => newestFunctionSql(n, VERSION).sql).join("\n");

const db = new PGlite();
await db.exec(WORLD + OLD + `
  create trigger declutter_order_porch_place_freeze_hours before insert on public.declutter_order_porch_places
    for each row execute function public.declutter_order_porch_place_freeze_hours();`);
for (let i = 0; i < (MUTANT ? 1 : 3); i++) await db.exec(FIX);
// The admin activity bell's "Order paid" condition (admin_activity_on_declutter_order: paid_at NULL -> set, on UPDATE).
await db.exec(`create table public.paid_bell (order_id uuid);
  create function public.paid_bell_rec() returns trigger language plpgsql as $f$ begin
    if TG_OP = 'UPDATE' and NEW.paid_at is not null and OLD.paid_at is null then insert into public.paid_bell values (NEW.id); end if;
    return null; end $f$;
  create trigger paid_bell after insert or update of paid_at, status on public.declutter_orders for each row execute function public.paid_bell_rec();`);
await db.exec(`grant execute on all functions in schema public to authenticated;`);
check(MUTANT ? "applies (mutant)" : "applies 3x (replay-safe)", true);

const at = (days, hhmm) => `((date_trunc('day', now() AT TIME ZONE 'America/Chicago') + interval '${days} days' + time '${hhmm}') AT TIME ZONE 'America/Chicago')`;
await db.exec(`insert into public.verified values ('${ASKER}'), ('${ASKER2}');
  insert into public.declutter_pickup_windows (seller_id, weekday, starts_local, ends_local)
  select '${GIVER}'::uuid, d, '07:00', '21:00' from generate_series(0, 6) d;`);
const newItem = async (title, price = 0) => (await db.query(`insert into public.declutter_items (seller_id, current_price_cents, status, title)
  values ('${GIVER}', ${price}, 'live', '${title}') returning id`)).rows[0].id;
const ask = async (item, who, when) => (await db.query(`insert into public.declutter_free_requests
  (item_id, requester_id, seller_id, pickup_at) values ('${item}', '${who}', '${GIVER}', ${when ?? "null"}) returning id`)).rows[0].id;
const pick = (req) => as(db, "authenticated", GIVER, `select public.declutter_pick_free_request('${req}') line`);
const orderFor = async (item) => (await db.query(`select o.id, o.status, o.paid_with, o.paid_at is not null paid_at, o.card_fee_cents,
  b.slot_start = ${at(1, "10:00")} booked, h.code, i.status item_status, c.status line_status, c.order_id
  from public.declutter_cart_items c join public.declutter_items i on i.id = c.item_id
  left join public.declutter_orders o on o.id = c.order_id left join public.declutter_bookings b on b.order_id = o.id
  left join public.declutter_handovers h on h.order_id = o.id where c.item_id = '${item}'`)).rows;
const noticesTo = async (u) => (await db.query(`select title, body from public.notices where user_id = '${u}'`)).rows;

// ── 1. The audit's case: the asker has a card checkout with the giver waiting on its payment page ──
const chair = await newItem("Chair", 1200);
const pending = (await db.query(`insert into public.declutter_orders (buyer_id, seller_id, handover, items_cents, premium_cents,
  tax_cents, delivery_cents, total_cents, setup_fee_cents, paid_with) values ('${ASKER}', '${GIVER}', 'porch', 1200, 0, 0, 0, 1204, 0, 'card')
  returning id`)).rows[0].id;
await db.exec(`insert into public.declutter_cart_items (item_id, buyer_id, seller_id, price_cents, source, status, order_id)
  values ('${chair}', '${ASKER}', '${GIVER}', 1200, 'buy', 'in_cart', '${pending}');
  update public.declutter_items set status = 'reserved' where id = '${chair}';`);
const press = await newItem("AeroPress");
const r1 = await ask(press, ASKER, at(1, "10:00"));
let r = await pick(r1);
check("the giver picks the ask", r.ok, r.err);
let o = await orderFor(press);
check("FTU-1761: the asked time is booked even beside a pending checkout", o.length === 1 && o[0].booked === true
  && o[0].code === "1234", JSON.stringify(o));
check("its own $0 free order, paid at once", o[0]?.status === "paid" && o[0]?.paid_with === "free" && o[0]?.paid_at === true
  && o[0]?.card_fee_cents === 0, JSON.stringify(o));
const bell = (await db.query(`select count(*)::int n from public.paid_bell where order_id = '${o[0]?.id ?? "00000000-0000-0000-0000-000000000000"}'`)).rows[0].n;
check("the admin bell still hears 'Order paid' once (paid_at set by UPDATE)", bell === 1, `bell ${bell}`);
check("the free line is never put in the pending checkout", o[0]?.order_id !== pending && o[0]?.line_status === "paid"
  && o[0]?.item_status === "sold", JSON.stringify(o));
const p = (await db.query(`select status, (select count(*) from public.declutter_cart_items c where c.order_id = o.id)::int n
  from public.declutter_orders o where o.id = '${pending}'`)).rows[0];
check("the pending checkout is untouched (still awaiting payment, one line)", p.status === "awaiting_payment" && p.n === 1, JSON.stringify(p));
const n = await noticesTo(ASKER);
check("one notice naming the time, no '48 hours' and no 'pick a pickup time'", n.length === 1 && /Pickup is /.test(n[0].body)
  && !/48 hours|pick a pickup time/i.test(n[0].title + n[0].body), JSON.stringify(n));

// ── 2. Unchanged: no pending checkout still books; an ask with no time keeps the 48-hour path ──
const lamp = await newItem("Lamp");
r = await pick(await ask(lamp, ASKER2, at(1, "10:00")));
o = await orderFor(lamp);
check("no pending checkout: booked as before", r.ok && o[0]?.status === "paid" && o[0]?.booked === true, r.err ?? JSON.stringify(o));
const vase = await newItem("Vase");
r = await pick(await ask(vase, ASKER, null));
o = await orderFor(vase);
check("no time: the item goes to their cart, nothing booked", r.ok && o.length === 1 && o[0].status === null && o[0].line_status === "in_cart",
  r.err ?? JSON.stringify(o));
// A time outside the giver's hours: the order's own check rolls back the whole free order, leaving nothing half-made.
const rug = await newItem("Rug");
r = await pick(await ask(rug, ASKER2, at(1, "22:30")));
const orphans = (await db.query(`select count(*)::int n from public.declutter_orders o where not exists
  (select 1 from public.declutter_cart_items c where c.order_id = o.id)`)).rows[0].n;
check("a time outside the hours: no free order is left behind", r.ok && orphans === 0, r.err ?? `orphans ${orphans}`);

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
