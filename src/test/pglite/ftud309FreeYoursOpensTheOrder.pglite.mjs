#!/usr/bin/env node
/**
 * PGlite proof for FTUD-309 (20261211235500_ftud_309_free_yours_opens_the_order): the picked asker's "It's yours" notice
 * names porch or door, says "in Buying", and links that order; Q5-31's DEC-395/DEC-405/DEC-410 still hold.
 * Built on src/test/pglite/q531FreePickBooked.pglite.mjs (same stubs).
 *
 *   node src/test/pglite/ftud309FreeYoursOpensTheOrder.pglite.mjs                       # after (3x replay)
 *   MIG=20261211230000_q5_31_free_ask_times_and_haul_away_words.sql node ...           # before: FTUD-309 checks FAIL
 *   MUTANT=<name> node src/test/pglite/ftud309FreeYoursOpensTheOrder.pglite.mjs         # a planted defect: must FAIL
 *
 * The REAL function runs. Stubbed, and said so: every helper it calls (require_feature, is_caller_banned,
 * declutter_assert_member, are_users_blocked, declutter_member_out, seed_hidden_for, declutter_hold_length,
 * declutter_is_porch_day, declutter_slot_in_windows, declutter_order_slot_in_windows, declutter_new_handover_code,
 * declutter_take_item), declutter_notify (records the call), and declutter_checkout_pickup_end (stub: +2 hours for
 * porch, null otherwise, so the 2-hour end checked here is the stub's; the real window maths is not under test).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = fileURLToPath(`${new URL("../../../supabase/migrations/", import.meta.url)}${process.env.MIG ?? "20261211235500_ftud_309_free_yours_opens_the_order.sql"}`);
const MUTANT = process.env.MUTANT ?? "";
const src = readFileSync(MIG, "utf8");
const start = src.indexOf("CREATE OR REPLACE FUNCTION public.declutter_pick_free_request(");
let fnSql = src.slice(start, src.indexOf("REVOKE ALL ON FUNCTION public.declutter_pick_free_request", start));
const MUTANTS = {
  nopickupslot: ["SET pickup_slot_start = v_req.pickup_at,", "SET pickup_slot_start = NULL,"],
  freelink: ["'/declutter?tab=free', v_uid);", "'/declutter?view=cart', v_uid);"],
  orderlink: ["format('/declutter?tab=buying&order=%s', v_order), v_uid);", "'/declutter?view=cart', v_uid);"],
  door: ["'Porch pickup is' ELSE", "'Pickup at their door is' ELSE"],
  timestyle: ["'Dy, Mon FMDD, FMHH12:MI AM'), ':00 ', ' ')),  -- CHANGED Q5-31", "'Dy Mon FMDD at FMHH12:MI AM'), ':00 ', ' ')),  -- CHANGED Q5-31"],
};
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !fnSql.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  fnSql = fnSql.replace(m[0], m[1]);
}
let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const GIVER = "11111111-0000-0000-0000-000000000001", PICKED = "11111111-0000-0000-0000-000000000002", OTHER = "11111111-0000-0000-0000-000000000003";
const ITEM = "22222222-0000-0000-0000-000000000001", REQ = "33333333-0000-0000-0000-000000000001", REQ2 = "33333333-0000-0000-0000-000000000002";
const ITEM2 = "22222222-0000-0000-0000-000000000002", REQ3 = "33333333-0000-0000-0000-000000000003";
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create table public.declutter_items (id uuid primary key, seller_id uuid, status text, current_price_cents int, title text,
    is_seed boolean default false, porch_ok boolean default true, handovers text[], updated_at timestamptz);
  create table public.declutter_free_requests (id uuid primary key, item_id uuid, requester_id uuid, seller_id uuid,
    status text not null default 'open', pickup_at timestamptz, closed_at timestamptz);
  create table public.declutter_porch_places (id uuid primary key, seller_id uuid);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents int, source text, offer_id uuid, checkout_by timestamptz, order_id uuid, status text default 'in_cart', closed_at timestamptz);
  create table public.declutter_offers (id uuid primary key default gen_random_uuid(), item_id uuid, status text, close_reason text,
    closed_at timestamptz, updated_at timestamptz, voided_by_line uuid);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_orders (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, handover text,
    items_cents int, premium_cents int, tax_cents int, delivery_cents int, total_cents int, setup_fee_cents int, paid_with text,
    status text, card_fee_cents int, paid_at timestamptz, pickup_slot_start timestamptz, pickup_slot_end timestamptz);
  create table public.declutter_order_porch_places (order_id uuid);
  create table public.declutter_bookings (order_id uuid, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz);
  create table public.declutter_handovers (order_id uuid primary key, code text);
  create table public.notes (to_user uuid, kind text, title text, message text, link text);
  create function public.require_feature(f text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_assert_member(b boolean) returns uuid language sql as $f$ select '${GIVER}'::uuid $f$;
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_member_out(u uuid) returns boolean language sql as $f$ select false $f$;
  create function public.seed_hidden_for(u uuid) returns boolean language sql as $f$ select false $f$;
  create function public.declutter_hold_length(c int, s text) returns interval language sql as $f$ select interval '30 minutes' $f$;
  create function public.declutter_is_porch_day(u uuid, d smallint) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_slot_in_windows(u uuid, t timestamptz) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_order_slot_in_windows(o uuid, u uuid, t timestamptz) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_checkout_pickup_end(o uuid, u uuid, h text, t timestamptz) returns timestamptz language sql as $f$
    select case when h = 'porch' then t + interval '2 hours' end $f$;
  create function public.declutter_new_handover_code() returns text language sql as $f$ select '1234' $f$;
  create function public.declutter_take_item(i uuid, b uuid, p int, s text, o uuid) returns uuid language sql as $f$ select gen_random_uuid() $f$;
  create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid default null) returns void language sql as $f$
    insert into public.notes values (u, k, t, m, l) $f$;
  insert into public.declutter_items values ('${ITEM}', '${GIVER}', 'live', 0, 'Lamp', false, true, null, now());
  insert into public.declutter_free_requests (id, item_id, requester_id, seller_id, pickup_at)
    values ('${REQ}', '${ITEM}', '${PICKED}', '${GIVER}', now() + interval '1 day'),
           ('${REQ2}', '${ITEM}', '${OTHER}', '${GIVER}', now() + interval '2 days');
`);
for (let i = 0; i < 3; i++) await db.exec(fnSql);
await db.query(`select public.declutter_pick_free_request('${REQ}')`);
const o = (await db.query(`select o.*, (o.pickup_slot_end - o.pickup_slot_start) as len, f.pickup_at
   from public.declutter_orders o, public.declutter_free_requests f where f.id = '${REQ}'`)).rows[0];
check(!!o && new Date(o.pickup_slot_start).getTime() === new Date(o.pickup_at).getTime(), "DEC-395 pickup_slot_start = the asked pickup time", o);
check(o?.handover === "porch" && String(o?.len) === "02:00:00", "DEC-395 a porch order's pickup_slot_end is 2 hours after the start (stubbed window rule)", o?.len);
const notes = (await db.query("select * from public.notes order by title")).rows;
const lost = notes.find((x) => x.title === "It went to someone else");
check(lost?.to_user === OTHER && lost?.link === "/declutter?tab=free", "DEC-410 the not-picked notice goes to the other asker and links the free items", lost);
check(/went to someone else\. Thanks for asking\. Here are other free things near you\.$/.test(lost?.message ?? ""), "DEC-410 the not-picked words", lost?.message);
const yours = notes.find((x) => x.title === "It's yours");
check(/^"Lamp" is yours\. Porch pickup is \w{3}, \w{3} \d+, \d+( |:\d\d )[AP]M; the address is in Buying\. Nothing is charged\.$/.test(yours?.message ?? ""),
  "FTUD-309 names the porch, says 'in Buying'; DEC-405 the time reads 'Sat, Dec 12, 9 AM'", yours?.message);
check(yours?.to_user === PICKED && yours?.link === `/declutter?tab=buying&order=${o?.id}`, "FTUD-309 the notice opens that order in Buying", yours?.link);
// A door pickup (the item takes only pickup_home): "Pickup at their door is".
await db.exec(`
  delete from public.notes; delete from public.declutter_orders; delete from public.declutter_cart_items;
  insert into public.declutter_items values ('${ITEM2}', '${GIVER}', 'live', 0, 'Chair', false, true, '{pickup_home}', now());
  insert into public.declutter_free_requests (id, item_id, requester_id, seller_id, pickup_at)
    values ('${REQ3}', '${ITEM2}', '${PICKED}', '${GIVER}', now() + interval '1 day');`);
await db.query(`select public.declutter_pick_free_request('${REQ3}')`);
const door = (await db.query("select * from public.notes where title = 'It''s yours'")).rows[0];
check(/^"Chair" is yours\. Pickup at their door is \w{3}, /.test(door?.message ?? ""), "FTUD-309 a home pickup names their door", door?.message);
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
