#!/usr/bin/env node
/**
 * PGlite proof for *_declutter_manager_offer_answer_tells_seller (FTU-1181, Q3-31 review): when a seller's manager
 * taps Accept or Say no on one of her offers through declutter_manage, the SELLER gets one notice naming the manager,
 * the buyer, the amount and the item. A counter, and every other action, sends her no new notice.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/declutterManagerOfferAnswerTellsSeller.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/declutterManagerOfferAnswerTellsSeller.pglite.mjs   # RED: without it
 *
 * World: the same world as declutterManagerMode.pglite.mjs (its migration builds the grant tables), plus
 * declutter_offer_events, declutter_offers.wanted_id, the REAL member_display_name and declutter_price_text, and
 * stubs (said so): declutter_answer_question and declutter_send_order_message (not under test),
 * declutter_names_hidden (a table), declutter_notify (records), and declutter_respond_offer, which
 * records who it ran as, writes the 'accept' / 'decline' event at the amount the real one does (least(offer, today's
 * price)) and returns the real return words. The migration under test then runs verbatim 3x.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BASE = readdirSync(MIG_DIR).find((f) => f.endsWith("_declutter_manager_mode.sql"));
const FILE = readdirSync(MIG_DIR).find((f) => f.endsWith("_declutter_manager_offer_answer_tells_seller.sql"));
if (!BASE || !FILE) throw new Error("migration not found");
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: running without the migration (expect FAILs)");
const { P: K, A: M, B: N, X } = USERS; // K = Kaci (seller), M = Lexi (manager), N = another member, X = Ben (buyer)
const { check, failures } = checker();

// Every seller RPC declutter_manage names, with its real signature; the two loaded for real are left out.
const RECORDERS = [
  ["declutter_create_item_with_id", "p_item_id uuid, a text, b text, c text, d integer, e text, f integer, g integer, h text, i text, j numeric, k numeric", "uuid", "p_item_id"],
  ["declutter_update_draft", "p_item_id uuid, a text, b text, c text, d integer, e text, f integer, g integer, h text, i text, j numeric, k numeric", "timestamptz", "now()"],
  ["declutter_remove_item_photo", "p_photo_id uuid", "text", "'removed'"],
  ["declutter_attest_item", "p_item_id uuid, a boolean, b boolean, c boolean, d boolean", "timestamptz", "now()"],
  ["declutter_publish_item", "p_item_id uuid", "text", "'pending_review'"],
  ["declutter_set_handovers", "p_item_id uuid, p text[]", "text[]", "p"],
  ["declutter_pause_listing", "p_item_id uuid", "text", "'paused'"],
  ["declutter_withdraw_item", "p_item_id uuid", "text[]", "array['withdrawn']"],
  ["declutter_set_listing_price", "p_item_id uuid, a integer, b integer", "integer", "a"],
  ["declutter_set_listing_drops", "p_item_id uuid, a boolean", "boolean", "a"],
  ["declutter_relist_listing", "p_item_id uuid", "text", "'live'"],
  ["declutter_reopen_listing", "p_item_id uuid", "text", "'live'"],
  ["declutter_set_offer_rules", "p_item_id uuid, a boolean, b boolean", "void", null],
  ["declutter_set_pickup_windows", "p jsonb", "integer", "jsonb_array_length(p)"],
  ["declutter_confirm_handover", "p_order_id uuid, a text, b text", "jsonb", "jsonb_build_object('ok', true)"],
  ["declutter_order_talk_view", "p_order_id uuid", "jsonb", "jsonb_build_object('messages', '[]'::jsonb)"],
  ["declutter_complete_handover", "p_order_id uuid, a text", "jsonb", "jsonb_build_object('ok', true)"],
].map(([name, args, ret, val]) => `
  create function public.${name}(${args}) returns ${ret} language plpgsql security definer set search_path to 'public' as $f$
  begin
    insert into public.rpc_calls (fn, uid) values ('${name}', auth.uid());
    ${ret === "void" ? "return;" : `return ${val};`}
  end $f$;`).join("\n");

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${K}'), ('${M}'), ('${N}'), ('${X}');
  -- Supabase's own definition: the legacy claim, else the JSON claims PostgREST sets.
  create function auth.uid() returns uuid language sql stable as $f$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
  grant usage on schema auth, public, storage to authenticated, anon, service_role;
  create table storage.objects (bucket_id text, name text, owner uuid, owner_id text, metadata jsonb);
  create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid unique, full_name text, is_seed boolean not null default false);
  insert into public.profiles (user_id, full_name) values ('${K}', 'Kaci Lombas'), ('${M}', 'Lexi Lombas'), ('${N}', 'Nora Other'), ('${X}', 'Ben Buyer');
  create table public.feature_switches (key text primary key, audience text, description text);
  insert into public.feature_switches values ('declutter', 'testers', 'd');
  create table public.t_off (key text primary key);
  create function public.require_feature(p text) returns void language plpgsql as $f$
  begin
    if exists (select 1 from public.t_off where key = p) or not exists (select 1 from public.feature_switches where key = p) then
      raise exception 'feature_disabled' using errcode = '42501';
    end if;
  end $f$;
  create table public.t_banned (uid uuid primary key);
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select exists (select 1 from public.t_banned where uid = auth.uid()) $f$;
  create table public.t_blocks (a uuid, b uuid);
  create function public.are_users_blocked(x uuid, y uuid) returns boolean language sql stable as $f$
    select exists (select 1 from public.t_blocks where (a = x and b = y) or (a = y and b = x)) $f$;
  create function public.declutter_assert_member(boolean) returns void language sql as $f$ select $f$;
  create table public.notices (user_id uuid, kind text, title text, body text, link text);
  create function public.declutter_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_actor uuid default null)
    returns void language sql security definer as $f$ insert into public.notices values (p_user, p_kind, p_title, p_body, p_link) $f$;
  create table public.rpc_calls (fn text, uid uuid);

  create table public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid not null references auth.users(id),
    sale_mode text not null default 'offers', status text not null default 'draft', title text not null,
    description text not null default '', category text not null, condition_stars smallint not null, delivery_size text not null,
    price_cents integer not null, current_price_cents integer not null, area_label text not null, area_lat numeric(5,2) not null,
    area_lng numeric(6,2) not null, is_seed boolean not null default false, created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(), live_at timestamptz);
  create table public.declutter_item_photos (id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.declutter_items(id) on delete cascade, seller_id uuid not null,
    storage_path text not null unique, position smallint not null, created_at timestamptz not null default now(),
    unique (item_id, position));
  create table public.declutter_questions (id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.declutter_items(id) on delete cascade, asker_id uuid not null references auth.users(id),
    question text not null, answer text, answered_at timestamptz, removed_at timestamptz, created_at timestamptz not null default now());
  create table public.declutter_offers (id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.declutter_items(id) on delete cascade, buyer_id uuid not null, seller_id uuid not null,
    amount_cents integer not null, awaiting text not null, status text not null default 'open', respond_by timestamptz not null default now() + interval '2 days');
  create table public.declutter_orders (id uuid primary key default gen_random_uuid(), buyer_id uuid not null, seller_id uuid not null,
    status text not null default 'paid', handover text not null default 'pickup_home', items_cents integer not null default 1000,
    premium_cents integer not null default 150, tax_cents integer not null default 0, total_cents integer not null default 1150,
    is_seed boolean not null default false, created_at timestamptz not null default now(), paid_at timestamptz default now(), closed_at timestamptz);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz not null default now());
  create table public.declutter_order_talks (id uuid primary key default gen_random_uuid(), order_id uuid not null unique references public.declutter_orders(id),
    created_at timestamptz not null default now(), buyer_notified_at timestamptz, seller_notified_at timestamptz);
  create table public.declutter_order_talk_messages (id uuid primary key default gen_random_uuid(),
    talk_id uuid not null references public.declutter_order_talks(id), sender_id uuid, sender_side text not null,
    body text not null, created_at timestamptz not null default now());
  create function public.declutter_lock_order(p uuid) returns public.declutter_orders language sql as $f$
    select * from public.declutter_orders where id = p for update $f$;
  create function public.declutter_order_side(b uuid, s uuid, u uuid) returns text language sql immutable as $f$
    select case when u = b then 'buyer' when u = s then 'seller' end $f$;
  create function public.declutter_order_talk_until(p uuid) returns timestamptz language sql stable as $f$ select now() + interval '1 day' $f$;
  grant select on all tables in schema public to authenticated;
  grant all on all tables in schema public to service_role;
  ${RECORDERS}
  create table public.declutter_tax_attestations (item_id uuid primary key, seller_id uuid not null,
    bought_for_personal_use boolean not null check (bought_for_personal_use), not_in_the_business boolean not null check (not_in_the_business),
    not_a_frequent_seller boolean not null check (not_a_frequent_seller), keeps_item_until_handover boolean not null check (keeps_item_until_handover),
    attested_at timestamptz not null default now());
  -- declutter_edit_listing: a recorder that also re-stamps the attestation EXACTLY as the real one does (its newest body's
  -- ON CONFLICT ... attested_at = now(), pinned in declutterManagerModeAccess.test.ts), so the proof sees what a manager's
  -- edit would do to the seller's row.
  create function public.declutter_edit_listing(p_item_id uuid, a text, b text, c text, d integer, e text, f text[], g boolean, h boolean, i boolean, j boolean)
    returns text language plpgsql security definer set search_path to 'public' as $f$
  begin
    insert into public.rpc_calls (fn, uid) values ('declutter_edit_listing', auth.uid());
    if not (coalesce(g, false) and coalesce(h, false) and coalesce(i, false) and coalesce(j, false)) then
      raise exception 'attestation_required' using errcode = '22023';
    end if;
    insert into public.declutter_tax_attestations as t (item_id, seller_id, bought_for_personal_use, not_in_the_business, not_a_frequent_seller, keeps_item_until_handover)
    values (p_item_id, auth.uid(), true, true, true, true)
    on conflict (item_id) do update set seller_id = excluded.seller_id, bought_for_personal_use = true, not_in_the_business = true,
      not_a_frequent_seller = true, keeps_item_until_handover = true, attested_at = now();
    return 'saved';
  end $f$;
`;
const EXTRA = `
  alter table public.declutter_offers add column wanted_id uuid;
  create table public.declutter_offer_events (id uuid primary key default gen_random_uuid(), offer_id uuid not null,
    actor_side text not null, action text not null, amount_cents integer, created_at timestamptz not null default clock_timestamp());
  -- The two seller RPCs declutterManagerMode.pglite.mjs loads for real are not under test here: recorders.
  create function public.declutter_answer_question(p uuid, a text) returns text language sql as $f$ select 'answered' $f$;
  create function public.declutter_send_order_message(p uuid, a text) returns uuid language sql as $f$ select gen_random_uuid() $f$;
  create table public.t_hidden (a uuid, b uuid);
  create function public.declutter_names_hidden(x uuid, y uuid) returns boolean language sql stable as $f$
    select exists (select 1 from public.t_hidden where (a = x and b = y) or (a = y and b = x)) $f$;
  -- declutter_respond_offer stub: runs as the caller, closes the offer, writes the event the real one writes.
  create function public.declutter_respond_offer(p_offer_id uuid, p_action text, p_amount integer) returns text
    language plpgsql security definer set search_path to 'public' as $f$
  declare o record; v_price integer;
  begin
    insert into public.rpc_calls (fn, uid) values ('declutter_respond_offer', auth.uid());
    select * into o from public.declutter_offers where id = p_offer_id and seller_id = auth.uid();
    if not found then raise exception 'offer_not_found' using errcode = 'PT404'; end if;
    if p_action = 'decline' then
      update public.declutter_offers set status = 'declined' where id = p_offer_id;
      insert into public.declutter_offer_events (offer_id, actor_side, action) values (p_offer_id, 'seller', 'decline');
      return 'declined';
    elsif p_action = 'counter' then
      update public.declutter_offers set amount_cents = p_amount, awaiting = 'buyer' where id = p_offer_id;
      insert into public.declutter_offer_events (offer_id, actor_side, action, amount_cents) values (p_offer_id, 'seller', 'counter', p_amount);
      return 'countered';
    end if;
    select current_price_cents into v_price from public.declutter_items where id = o.item_id;
    insert into public.declutter_offer_events (offer_id, actor_side, action, amount_cents) values (p_offer_id, 'seller', 'accept', least(o.amount_cents, v_price));
    update public.declutter_offers set status = 'accepted' where id = p_offer_id;
    update public.declutter_items set status = 'reserved' where id = o.item_id;
    return 'accepted';
  end $f$;
  grant select on all tables in schema public to authenticated;
  grant all on all tables in schema public to service_role;
`;
const REAL = ["member_display_name", "declutter_price_text"].map((n) => newestFunctionSql(n, FILE.slice(0, 14)));
const db = new PGlite();
await db.exec(WORLD + REAL.map((r) => r.sql).join("\n") + EXTRA);
await db.exec(readMigration(BASE));
await db.exec(`insert into public.feature_switches values ('declutter_manager', 'testers', 'x') on conflict do nothing`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(readMigration(FILE));
check("applies 3x (replay-safe)", true);
console.log(`real: ${REAL.map((r) => r.file).join(", ")}; base ${BASE}; under test ${SKIP ? "(skipped)" : FILE}`);

/** As `uid` the way PostgREST does it today: request.jwt.claims JSON only. */
async function as(uid, sql) {
  try {
    await db.exec(`set request.jwt.claims = '{"sub":"${uid}","role":"authenticated"}'; set role authenticated;`);
    const out = await db.query(sql);
    await db.exec(`reset role; reset request.jwt.claims;`);
    return { ok: true, rows: out.rows };
  } catch (e) {
    await db.exec(`reset role; reset request.jwt.claims;`);
    return { ok: false, err: String(e.message).split("\n")[0] };
  }
}
const q = async (sql) => (await db.query(sql)).rows;
const manage = (by, seller, action, args) =>
  as(by, `select public.declutter_manage('${seller}', '${action}', '${JSON.stringify(args)}'::jsonb) as r`);
const sellerNotices = () => q(`select title, body, link from public.notices where user_id = '${K}' and kind = 'declutter_offers' order by ctid`);

// Kaci asks Lexi to manage her offers; Lexi says yes.
let r = await as(K, `select public.declutter_manager_offer('${M}', 'percent', 10, false, false, true, false, false) as id`);
check("seller offers Lexi the Offers part", r.ok, r.err);
r = await as(M, `select public.declutter_manager_respond('${r.rows?.[0]?.id}', true) as s`);
check("Lexi accepts", r.ok && r.rows[0].s === "active", r.err ?? r.rows?.[0]?.s);

const newItem = async (title, price) => (await q(`insert into public.declutter_items (seller_id, status, title, category, condition_stars,
    delivery_size, price_cents, current_price_cents, area_label, area_lat, area_lng) values ('${K}', 'live', '${title}', 'home', 4,
    'small', ${price}, ${price}, 'Mid City', 30.45, -91.18) returning id`))[0].id;
const newOffer = async (item, buyer, cents, wanted = null) => (await q(`insert into public.declutter_offers (item_id, buyer_id, seller_id,
    amount_cents, awaiting, wanted_id) values ('${item}', '${buyer}', '${K}', ${cents}, 'seller', ${wanted ? `'${wanted}'` : "null"}) returning id`))[0].id;

// ── Accept ────────────────────────────────────────────────────────────────────
const lamp = await newItem("Lamp", 4000);
const o1 = await newOffer(lamp, X, 3000);
let before = (await sellerNotices()).length;
r = await manage(M, K, "respond_offer", { offer_id: o1, action: "accept" });
check("Lexi accepts Ben's offer for Kaci", r.ok && r.rows[0].r.result === "accepted", r.err ?? JSON.stringify(r.rows));
let call = (await q(`select uid from public.rpc_calls where fn = 'declutter_respond_offer' order by ctid desc limit 1`))[0];
check("...and declutter_respond_offer ran as the seller", call?.uid === K, JSON.stringify(call));
let ns = await sellerNotices();
check("the seller gets exactly one new notice", ns.length === before + 1, `${before} -> ${ns.length}`);
let n = ns.at(-1);
check("accept notice: title 'Offer accepted for you'", n?.title === "Offer accepted for you", JSON.stringify(n));
check("accept notice: names the manager, the buyer, the price, the item and the 24 hours",
  n?.body === `Lexi accepted Ben B.'s $30 offer on "Lamp". The buyer has 24 hours to pay.`, n?.body);
check("accept notice: opens Selling", n?.link === "/declutter?tab=selling", n?.link);
check("the buyer gets no notice from this change", (await q(`select 1 from public.notices where user_id = '${X}'`)).length === 0);

// An agreed amount above today's price is charged at today's price (B28); the notice says the charged amount.
const chair = await newItem("Chair", 2550);
await q(`update public.declutter_items set current_price_cents = 2250 where id = '${chair}'`);
const o2 = await newOffer(chair, X, 2400);
await manage(M, K, "respond_offer", { offer_id: o2, action: "accept" });
n = (await sellerNotices()).at(-1);
check("accept above today's price: the notice says today's price ($22.50)", /accepted Ben B\.'s \$22\.50 offer on "Chair"\./.test(n?.body ?? ""), n?.body);

// ── Decline ───────────────────────────────────────────────────────────────────
const rug = await newItem("Rug", 5000);
const o3 = await newOffer(rug, X, 2500);
before = (await sellerNotices()).length;
r = await manage(M, K, "respond_offer", { offer_id: o3, action: "decline" });
ns = await sellerNotices();
n = ns.at(-1);
check("Lexi says no for Kaci", r.ok && r.rows[0].r.result === "declined", r.err ?? JSON.stringify(r.rows));
check("decline notice: one new notice, 'Offer declined for you'", ns.length === before + 1 && n?.title === "Offer declined for you", JSON.stringify(n));
check("decline notice: names manager, buyer, amount, item; the listing is still up",
  n?.body === `Lexi said no to Ben B.'s $25 offer on "Rug". Your listing is still up.`, n?.body);

// ── Names hidden: a Wanted reply, or across a block or a ban ────────────────
const vase = await newItem("Vase", 2000);
const o4 = await newOffer(vase, N, 1500, "99999999-9999-9999-9999-999999999999");
await manage(M, K, "respond_offer", { offer_id: o4, action: "decline" });
n = (await sellerNotices()).at(-1);
check("a Wanted reply: 'the buyer's', never a name", n?.body === `Lexi said no to the buyer's $15 offer on "Vase". Your listing is still up.`, n?.body);
await q(`insert into public.t_hidden values ('${K}', '${N}')`);
const mug = await newItem("Mug", 1000);
const o5 = await newOffer(mug, N, 800);
await manage(M, K, "respond_offer", { offer_id: o5, action: "accept" });
n = (await sellerNotices()).at(-1);
check("across a block or a ban: 'the buyer's'", n?.body === `Lexi accepted the buyer's $8 offer on "Mug". The buyer has 24 hours to pay.`, n?.body);

// ── A counter sends the seller nothing new ───────────────────────────────────
const desk = await newItem("Desk", 9000);
const o6 = await newOffer(desk, X, 6000);
before = (await sellerNotices()).length;
r = await manage(M, K, "respond_offer", { offer_id: o6, action: "counter", amount_cents: 8000 });
check("a counter still works", r.ok && r.rows[0].r.result === "countered", r.err ?? JSON.stringify(r.rows));
check("a counter sends the seller no new notice", (await sellerNotices()).length === before);

// ── The seller answering her own offer is not routed here ───────────────────
check("a stranger still can't answer her offers", /not_your_seller|42501|not_found/.test((await manage(N, K, "respond_offer", { offer_id: o6, action: "decline" })).err ?? ""));

const f = failures();
console.log(f ? `\n${f} FAILED` : "\nall passed");
process.exit(f ? 1 : 0);
