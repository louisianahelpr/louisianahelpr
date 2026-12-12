#!/usr/bin/env node
/**
 * PGlite proof for 20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql (FTUD-13/15/16/44).
 *
 *   node src/test/pglite/ftudH3SellerTools.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/ftudH3SellerTools.pglite.mjs  # RED: each function's previous newest CREATE
 *
 * Real: every function the migration restates, first installed from its PREVIOUS newest CREATE (the file named in
 * PREV below), then replaced by the migration 3x; declutter_item_free_pickup_ok (20261108195151) and the
 * declutter_watchlist auto-offer trigger (20261126002822). Stubbed, and said so: tables cut to the columns read;
 * auth.uid / declutter_assert_member from t.uid; require_feature from t.feature; is_caller_banned, are_users_blocked,
 * declutter_member_out, declutter_seller_out, declutter_names_hidden false; feature_enabled_for_user true;
 * member_display_name = first word + initial; declutter_buyer_fee_cents = 5% + 70c; declutter_price_nudge_cents NULL;
 * declutter_notify / declutter_notice_ref / admin bell record or do nothing; declutter_void_swaps records its call;
 * seed_hidden_in_discovery true; declutter_hold_length 24 hours. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql";
const mig = readFileSync(process.env.MIGRATION_PATH ?? DIR + THIS, "utf8");

/** The newest CREATE of `head` in `file` (any dollar-quote tag), through its closing tag. */
function fnFrom(file, head) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const PREV = [
  ["20261209210000_q4_53_declutter_offers_bundles_recheck.sql", "CREATE OR REPLACE FUNCTION public.declutter_send_saver_offer("],
  ["20261126002822_declutter_auto_offer_new_likers.sql", "CREATE OR REPLACE FUNCTION public.declutter_set_auto_liker_offer("],
  ["20261203181503_declutter_pay_window_and_buyer_price_notices.sql", "CREATE OR REPLACE FUNCTION public.declutter_auto_offer_new_saver()"],
  ["20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql", "CREATE OR REPLACE FUNCTION public.declutter_shop_sale_apply("],
  ["20261211003000_declutter_away_back_notice_and_paused_clock.sql", "CREATE OR REPLACE FUNCTION public.declutter_selling_home()"],
  ["20261211030100_q4_98_declutter_my_cart_pickup_booked.sql", "CREATE FUNCTION public.declutter_my_cart()"],
  ["20261106163703_declutter_trades.sql", "CREATE OR REPLACE FUNCTION public.declutter_set_trade_rules("],
  ["20261108193632_declutter_trades_prompt.sql", "CREATE OR REPLACE FUNCTION public.declutter_trades_prompt_answer("],
  ["20261108195151_declutter_trades_fixes.sql", "CREATE OR REPLACE FUNCTION public.declutter_item_free_pickup_ok("],
].map(([f, h]) => fnFrom(f, h));

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };

const SELLER = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const A = "aaaaaaaa-1111-4111-8111-111111111111", B = "bbbbbbbb-1111-4111-8111-111111111111";
const it = (n) => `90000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table public.profiles(user_id uuid primary key, full_name text, is_seed boolean not null default false);
insert into public.profiles values ('${SELLER}', 'Marie Landry'), ('${OTHER}', 'Olga Other'), ('${A}', 'Ann Arceneaux'), ('${B}', 'Bo Breaux');
create table public.test_accounts(user_id uuid primary key);
create function public.require_feature(k text) returns void language plpgsql as $$ begin
  if current_setting('t.feature', true) = 'off' then raise exception 'feature_disabled' using errcode = '42501'; end if; end $$;
create function public.is_caller_banned() returns boolean language sql stable as $$ select false $$;
create function public.declutter_assert_member(b boolean) returns uuid language plpgsql as $$ begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if; return auth.uid(); end $$;
create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql stable as $$ select false $$;
create function public.declutter_member_out(u uuid) returns boolean language sql stable as $$ select false $$;
create function public.declutter_seller_out(u uuid) returns boolean language sql stable as $$ select false $$;
create function public.feature_enabled_for_user(k text, u uuid) returns boolean language sql stable as $$ select true $$;
create function public.declutter_names_hidden(a uuid, b uuid) returns boolean language sql stable as $$ select false $$;
create function public.member_display_name(n text, d text default 'A neighbor') returns text language sql immutable as $$ select split_part(n, ' ', 1) || ' ' || left(split_part(n, ' ', 2), 1) || '.' $$;
create function public.declutter_price_text(c integer) returns text language sql immutable as $$ select '$' || (c / 100)::text $$;
create function public.declutter_buyer_fee_cents(c integer) returns integer language sql immutable as $$ select round(c * 0.05)::integer + 70 $$;
create function public.declutter_price_nudge_cents(c integer, f integer) returns integer language sql immutable as $$ select null::integer $$;
create function public.seed_hidden_in_discovery() returns boolean language sql stable as $$ select true $$;
create function public.declutter_hold_length(p integer, s text) returns interval language sql stable as $$ select interval '24 hours' $$;
create function public.declutter_notice_ref(id uuid) returns void language sql as $$ select null::void $$;
create table public.notices(user_id uuid, title text, message text);
create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language sql as $$ insert into public.notices values (p_user, p_title, p_message) $$;
create function public.admin_activity_notice(a uuid, b uuid, c text, d text, e text, f text, g text) returns void language sql as $$ select null::void $$;
create function public.admin_activity_name(a uuid) returns text language sql as $$ select 'x' $$;
create function public.admin_activity_money(a integer) returns text language sql as $$ select 'x' $$;
create table public.voided(item_id uuid, why text);
create function public.declutter_void_swaps(p uuid, w text) returns void language sql as $$ insert into public.voided values (p, w) $$;
create table public.declutter_items(id uuid primary key, seller_id uuid not null, title text not null, status text not null,
  seller_hidden boolean not null default false, is_seed boolean not null default false, price_cents integer not null,
  current_price_cents integer not null, drop_pct smallint not null default 0, sale_mode text, live_at timestamptz default now(),
  paused_seconds integer not null default 0, handovers text[], porch_ok boolean not null default true,
  accepts_trades boolean not null default false, updated_at timestamptz default now());
create table public.declutter_item_private(item_id uuid primary key, floor_price_cents integer, drops_stopped boolean default false);
create table public.declutter_item_photos(item_id uuid, storage_path text, position integer);
create table public.declutter_watchlist(user_id uuid, item_id uuid, created_at timestamptz not null default now(), primary key (user_id, item_id));
create table public.declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
  amount_cents integer, awaiting text, respond_by timestamptz, counter_count integer default 0, status text not null default 'open',
  saver_offer_id uuid, auto_liker boolean not null default false);
create table public.declutter_offer_events(offer_id uuid, actor_side text, action text, amount_cents integer);
create table public.declutter_saver_offer_sends(id uuid primary key, item_id uuid, seller_id uuid, percent_off integer,
  amount_cents integer, price_cents integer, sent_count integer, created_at timestamptz not null default now());
create table public.declutter_auto_liker_offers(item_id uuid primary key, seller_id uuid, percent_off smallint, updated_at timestamptz default now());
create table public.declutter_shop_sales(id uuid primary key, seller_id uuid, status text, percent_off integer);
create table public.declutter_shop_sale_items(sale_id uuid, item_id uuid, before_cents integer, sale_cents integer, restored_at timestamptz);
create table public.declutter_orders(id uuid primary key, seller_id uuid, status text, paid_at timestamptz, items_cents integer,
  handover text, premium_cents integer, total_cents integer, delivery_cents integer, stripe_checkout_session_id text, book_by timestamptz);
create table public.declutter_payouts(order_id uuid, refunded_cents integer);
create table public.declutter_item_views(item_id uuid, viewer_id uuid, device_id uuid, created_at timestamptz);
create table public.declutter_order_deliveries(order_id uuid, task_id uuid);
create table public.declutter_bookings(order_id uuid primary key, slot_start timestamptz);
create table public.declutter_cart_items(id uuid primary key default gen_random_uuid(), item_id uuid, item_title text, seller_id uuid,
  buyer_id uuid, list_price_cents integer, price_cents integer, status text, checkout_by timestamptz, order_id uuid,
  closed_at timestamptz, swap_id uuid, source text, created_at timestamptz not null default now());
create table public.declutter_seller_defaults(member_id uuid primary key, accepts_trades boolean not null default false,
  trades_prompt_answered_at timestamptz, updated_at timestamptz);
`);
for (const f of PREV) await db.exec(f);
await db.exec(`create trigger declutter_watchlist_auto_offer after insert on public.declutter_watchlist
  for each row execute function public.declutter_auto_offer_new_saver();`);

// Listings (all Marie's unless said): 1 drops off, lowest = price ($40/$40): a floor nobody chose. 2 drops on, $40 with a
// chosen $35 lowest: 10% ($36) fits. 3 drops on, walked down to its chosen lowest ($30/$30): no room. 4 drops off with a
// chosen $20 lowest under its $40 price. 5 Olga's. 6 ship only (no pickup way), 7 porch only, 8 delivery only, open to trades.
await db.exec(`
insert into public.declutter_items (id, seller_id, title, status, price_cents, current_price_cents, drop_pct, handovers, accepts_trades) values
  ('${it(1)}', '${SELLER}', 'Lamp', 'live', 4000, 4000, 0, null, false),
  ('${it(2)}', '${SELLER}', 'Chair', 'live', 4000, 4000, 5, null, false),
  ('${it(3)}', '${SELLER}', 'Rug', 'live', 4000, 3000, 5, null, false),
  ('${it(4)}', '${SELLER}', 'Desk', 'live', 4000, 4000, 0, null, false),
  ('${it(5)}', '${OTHER}', 'Olga vase', 'live', 4000, 4000, 0, null, false),
  ('${it(6)}', '${SELLER}', 'Shipped mirror', 'live', 3000, 3000, 0, '{ship}', false),
  ('${it(7)}', '${SELLER}', 'Porch stool', 'live', 3000, 3000, 0, '{porch}', false),
  ('${it(8)}', '${SELLER}', 'Delivered sofa', 'live', 3000, 3000, 0, '{delivery}', false);
insert into public.declutter_item_private values ('${it(1)}', 4000), ('${it(2)}', 3500), ('${it(3)}', 3000), ('${it(4)}', 2000),
  ('${it(5)}', 4000), ('${it(6)}', 3000), ('${it(7)}', 3000), ('${it(8)}', 3000);
insert into public.declutter_watchlist (user_id, item_id) values ('${A}', '${it(1)}'), ('${A}', '${it(3)}'), ('${B}', '${it(4)}');
-- Bo already has an open offer on the Desk: no saver there is still without one.
insert into public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
  values ('${it(4)}', '${B}', '${SELLER}', 3000, 'seller', now() + interval '1 day');
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyErr = null;
for (let i = 0; i < runs; i++) { try { await db.exec(mig); } catch (e) { applyErr = String(e.message ?? e); break; } }
ok(applyErr === null, `applied ${THIS} x${runs} -> ${applyErr ?? "ok"}`);

const as = (uid) => db.exec(`select set_config('t.uid', '${uid ?? ""}', false)`);
const q = async (sql) => { try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: String(e.message ?? e) }; } };

// FTUD-15: the saver floor rule, the floors read, Send, auto-offer and the to-do count.
await as(SELLER);
const fl = await q(`select item_id, floor_cents from public.declutter_saver_offer_floors(array['${it(1)}','${it(2)}','${it(3)}','${it(4)}','${it(5)}']::uuid[])`);
const floorOf = (n) => fl.rows?.find((r) => r.item_id === it(n));
ok(floorOf(1)?.floor_cents === null, `drops off, lowest = price: no floor (${JSON.stringify(floorOf(1) ?? fl.err)})`);
ok(floorOf(2)?.floor_cents === 3500 && floorOf(3)?.floor_cents === 3000 && floorOf(4)?.floor_cents === 2000, `a chosen lowest stays the floor (${JSON.stringify(fl.rows ?? fl.err)})`);
ok(Array.isArray(fl.rows) && !floorOf(5), "another member's listing gives no row (the floor stays private)");
let r = await q(`select public.declutter_send_saver_offer('${it(1)}', 10, null) v`);
ok(r.rows?.[0]?.v?.sent === 1 && r.rows[0].v.amount_cents === 3600, `Send them an offer at 10% on a drops-off listing goes ($36) -> ${JSON.stringify(r.rows?.[0]?.v ?? r.err)}`);
r = await q(`select public.declutter_send_saver_offer('${it(3)}', 10, null) v`);
ok(/below_your_lowest/.test(r.err ?? ""), `a chosen lowest the price already reached still refuses -> ${r.err}`);
r = await q(`select public.declutter_set_auto_liker_offer('${it(1)}', 15) v`);
ok(r.rows?.[0]?.v?.percent_off === 15, `Auto-offer new savers can be turned on for a drops-off listing -> ${JSON.stringify(r.rows?.[0]?.v ?? r.err)}`);
await as(B);
await db.exec(`insert into public.declutter_watchlist (user_id, item_id) values ('${B}', '${it(1)}')`);
const auto = (await db.query(`select amount_cents from public.declutter_offers where item_id = '${it(1)}' and buyer_id = '${B}' and auto_liker`)).rows;
ok(auto.length === 1 && auto[0].amount_cents === 3400, `a new save gets the automatic 15% offer ($34) -> ${JSON.stringify(auto)}`);
await as(SELLER);
await db.exec(`delete from public.declutter_saver_offer_sends; update public.declutter_offers set status = 'expired' where item_id = '${it(1)}'`);
await db.exec(`insert into public.declutter_watchlist (user_id, item_id) values ('${A}', '${it(2)}')`);
const home = await q(`select public.declutter_selling_home() -> 'todo' ->> 'savers_to_offer' n`);
// Lamp (A saved, no open offer, no floor) and Chair (A saved, 10% fits over $35) count; Rug (no room) and Desk (its one
// saver already has an open offer) do not.
ok(home.rows?.[0]?.n === "2", `savers_to_offer counts only listings Send can reach -> ${home.rows?.[0]?.n ?? home.err}`);

// FTUD-16: the preview and the sale.
const pv = await q(`select public.declutter_shop_sale_preview(20) v`);
// Live $2+: Lamp, Chair, Rug, Desk, mirror, stool, sofa = 7. 20% off: Lamp $32, Chair $35 (floor), Desk $32, mirror/stool/
// sofa $24 go down; Rug stays at its $30 lowest.
ok(pv.rows?.[0]?.v?.total === 7 && pv.rows[0].v.lowered === 6, `the preview: lowers 6 of 7 -> ${JSON.stringify(pv.rows?.[0]?.v ?? pv.err)}`);
await db.exec(`insert into public.declutter_shop_sales values ('99999999-0000-4000-8000-000000000001', '${SELLER}', 'on', 20)`);
const applied = await q(`select public.declutter_shop_sale_apply('99999999-0000-4000-8000-000000000001') n`);
ok(applied.rows?.[0]?.n === 6, `the sale lowers exactly what the preview said -> ${applied.rows?.[0]?.n ?? applied.err}`);
const lamp = (await db.query(`select current_price_cents c from public.declutter_items where id = '${it(1)}'`)).rows[0];
ok(lamp.c === 3200, `a drops-off listing goes on sale ($40 -> $32), its unchosen lowest no longer blocks it -> ${lamp.c}`);
const pv2 = await q(`select public.declutter_shop_sale_preview(20) v`);
ok(pv2.rows?.[0]?.v?.total === 1 && pv2.rows[0].v.lowered === 0, `listings already in a running sale are left out of the preview -> ${JSON.stringify(pv2.rows?.[0]?.v ?? pv2.err)}`);
ok(/invalid_input/.test((await q(`select public.declutter_shop_sale_preview(80)`)).err ?? ""), "a preview over 50% is refused");

// FTUD-13: the seller's name on the buyer's cart lines.
await db.exec(`insert into public.declutter_cart_items (item_id, item_title, seller_id, buyer_id, price_cents, status, checkout_by) values
  ('${it(7)}', 'Porch stool', '${SELLER}', '${A}', 3000, 'in_cart', now() + interval '1 hour'),
  ('${it(5)}', 'Olga vase', '${OTHER}', '${A}', 4000, 'in_cart', now() + interval '1 hour')`);
await as(A);
const cart = await q(`select item_title, seller_name, my_side from public.declutter_my_cart()`);
const line = (t) => cart.rows?.find((x) => x.item_title === t);
ok(line("Porch stool")?.seller_name === "Marie L." && line("Olga vase")?.seller_name === "Olga O.", `each buyer line names its seller -> ${JSON.stringify(cart.rows ?? cart.err)}`);
await as(SELLER);
const sold = await q(`select seller_name, my_side from public.declutter_my_cart()`);
ok(sold.rows?.length === 1 && sold.rows[0].my_side === "seller" && sold.rows[0].seller_name === null, "the seller's own line carries no name");

// FTUD-44: trades only with porch or home pickup.
r = await q(`select public.declutter_set_trade_rules('${it(6)}', true)`);
ok(/trade_needs_pickup/.test(r.err ?? ""), `a ship-only item can't be opened to trades -> ${r.err}`);
r = await q(`select public.declutter_set_trade_rules('${it(7)}', true)`);
ok(!r.err && (await db.query(`select accepts_trades a from public.declutter_items where id = '${it(7)}'`)).rows[0].a === true, "a porch item can");
const prompt = await q(`select public.declutter_trades_prompt_answer(true) n`);
const tradeOn = (await db.query(`select title from public.declutter_items where seller_id = '${SELLER}' and accepts_trades order by title`)).rows.map((x) => x.title);
ok(!tradeOn.includes("Shipped mirror") && !tradeOn.includes("Delivered sofa") && tradeOn.includes("Lamp"), `"turn on for all" skips ship-only and delivery-only items -> ${JSON.stringify(tradeOn)} (${prompt.rows?.[0]?.n ?? prompt.err})`);
await db.exec(`update public.declutter_items set handovers = '{ship}' where id = '${it(7)}'`);
ok((await db.query(`select accepts_trades a from public.declutter_items where id = '${it(7)}'`)).rows[0].a === false, "an item that loses its pickup ways stops taking trades");
await as(OTHER);
ok(/item_not_found/.test((await q(`select public.declutter_set_trade_rules('${it(2)}', true)`)).err ?? ""), "someone else's item: item_not_found (unchanged)");

// Grants.
const acl = (await db.query(`select proname, proacl::text a from pg_proc where proname in ('declutter_saver_offer_floors', 'declutter_shop_sale_preview', 'declutter_my_cart', 'declutter_saver_floor')`)).rows;
ok(acl.length === 4 && acl.every((x) => !/(^|[{,])=X/.test(x.a) && !/anon=X/.test(x.a) && /authenticated=X/.test(x.a)), `new and changed reads: members only, never PUBLIC or anon -> ${JSON.stringify(acl)}`);
await db.exec(`select set_config('t.feature', 'off', false)`);
await as(SELLER);
ok(/feature_disabled/.test((await q(`select public.declutter_shop_sale_preview(20)`)).err ?? ""), "the preview needs Declutter on");
ok(/feature_disabled/.test((await q(`select * from public.declutter_saver_offer_floors(array['${it(1)}']::uuid[])`)).err ?? ""), "the floors read needs Declutter on");

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
