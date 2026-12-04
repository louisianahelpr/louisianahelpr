#!/usr/bin/env node
/**
 * PGlite proof for 20261203232757_declutter_porch_notice_names_the_item.sql (FTU-0835, fix queue Q5-139): the seller's
 * porch photo tells the buyer which item is out and the same step the Buying card shows:
 *   'The seller put "Blue mug" out. Pick it up, then tap I got it in Buying.'
 * instead of 'The seller put your item out. Take a photo when you pick it up.' The title, link, actor, the result and
 * the handover write are unchanged; the buyer's own photo path is unchanged.
 *
 *   node src/test/pglite/declutterPorchNoticeNamesTheItem.pglite.mjs                  # BEFORE then AFTER (3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPorchNoticeNamesTheItem.pglite.mjs # RED: the old words
 *
 * World: a small stub world (no auth server, no storage server): auth.uid() reads a session setting, storage.objects
 * is a table, and every helper the function calls past its checks is a stub that records or answers. BEFORE is the
 * newest body before this migration, read with newestBefore.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261203232757_declutter_porch_notice_names_the_item.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const mig = readFileSync(MIG_DIR + THIS, "utf8");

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
const SELLER = U(1), BUYER = U(2);
const O1 = "22222222-0000-0000-0000-000000000001", O2 = "22222222-0000-0000-0000-000000000002";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
  create table storage.objects (bucket_id text, name text);
  create table public.notes (user_id uuid, kind text, title text, message text, link text, actor uuid, at timestamptz default clock_timestamp());
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_actor uuid)
    returns void language sql as $f$ insert into public.notes (user_id, kind, title, message, link, actor) values (p_user, p_type, p_title, p_message, p_link, p_actor) $f$;
  create function public.declutter_notice_ref(p uuid) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create table public.declutter_items (id uuid primary key, title text not null);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz default clock_timestamp());
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid, status text, handover text);
  create function public.declutter_lock_order(p uuid) returns public.declutter_orders language sql as $f$ select * from public.declutter_orders where id = p $f$;
  create function public.declutter_order_side(b uuid, s uuid, u uuid) returns text language sql as $f$ select case when u = b then 'buyer' when u = s then 'seller' end $f$;
  create table public.declutter_bookings (order_id uuid, slot_start timestamptz, pickup_day date);
  create table public.declutter_handovers (order_id uuid primary key, set_out_photo_path text, set_out_at timestamptz, set_out_distance_m integer,
    picked_up_photo_path text, picked_up_at timestamptz, picked_up_distance_m integer);
  create table public.declutter_problems (order_id uuid, status text);
  create function public.handover_photo_is_fresh(b text, p text) returns boolean language sql as $f$ select true $f$;
  create function public.declutter_order_pickup_points(p uuid) returns table(lat numeric, lng numeric) language sql as $f$ select 30.2241::numeric, -92.0198::numeric $f$;
  create function public.declutter_complete_handover(p_order uuid, p_by text) returns jsonb language sql as $f$ select '{"payout_id":"x"}'::jsonb $f$;
`);
for (const fn of ["declutter_order_items_named", "declutter_porch_photo"]) await db.exec(newestBefore(fn, THIS));

async function reset() {
  await db.exec(`
    truncate public.notes, public.declutter_items, public.declutter_cart_items, public.declutter_orders, public.declutter_bookings,
      public.declutter_handovers, public.declutter_problems, storage.objects;
    insert into public.declutter_items values ('44444444-0000-0000-0000-000000000001', 'Blue mug'), ('44444444-0000-0000-0000-000000000002', 'Lamp'),
      ('44444444-0000-0000-0000-000000000003', 'Chair');
    insert into public.declutter_orders values ('${O1}', '${BUYER}', '${SELLER}', 'paid', 'porch'), ('${O2}', '${BUYER}', '${SELLER}', 'paid', 'porch');
    insert into public.declutter_cart_items (item_id, order_id) values ('44444444-0000-0000-0000-000000000001', '${O1}');
    insert into public.declutter_cart_items (item_id, order_id, created_at) values ('44444444-0000-0000-0000-000000000002', '${O2}', now() - interval '2 minutes'),
      ('44444444-0000-0000-0000-000000000003', '${O2}', now() - interval '1 minute');
    insert into public.declutter_bookings values ('${O1}', now() - interval '1 hour', (now() at time zone 'America/Chicago')::date),
      ('${O2}', now() - interval '1 hour', (now() at time zone 'America/Chicago')::date);
    insert into public.declutter_handovers (order_id) values ('${O1}'), ('${O2}');`);
}
async function photo(uid, order, name) {
  const path = `${uid}/declutter/handover/${order}/${name}.jpg`;
  await db.query(`insert into storage.objects values ('declutter-handover', $1)`, [path]);
  await db.exec(`set test.uid = '${uid}'`);
  const r = (await db.query(`select public.declutter_porch_photo($1, $2, 30.2241, -92.0198) r`, [order, path])).rows[0].r;
  await db.exec(`set test.uid = ''`);
  return r;
}
async function scenarios() {
  await reset();
  const out1 = await photo(SELLER, O1, "out");
  const out2 = await photo(SELLER, O2, "out");
  const got = await photo(BUYER, O1, "got");
  const notes = (await db.query(`select user_id, kind, title, message, link, actor from public.notes order by at`)).rows;
  const hand = (await db.query(`select order_id, set_out_at is not null s, picked_up_at is not null p from public.declutter_handovers order by order_id`)).rows;
  return { out1, out2, got, notes, hand };
}

const before = await scenarios();
check(before.notes[0]?.message === "The seller put your item out. Take a photo when you pick it up.", `[before] the old words: ${before.notes[0]?.message}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const after = await scenarios();
const [n1, n2] = after.notes;
check(n1?.message === `The seller put "Blue mug" out. Pick it up, then tap I got it in Buying.`, `[one item] names it and says I got it: ${n1?.message}`);
check(n2?.message === `The seller put "Lamp" and "Chair" out. Pick it up, then tap I got it in Buying.`, `[two items] names both: ${n2?.message}`);
const same = (n) => ({ ...n, message: null });
check(after.notes.length === before.notes.length && JSON.stringify(after.notes.map(same)) === JSON.stringify(before.notes.map(same))
  && n1?.user_id === BUYER && n1?.title === "It's on the porch: pick it up today" && n1?.link === "/declutter?tab=buying" && n1?.actor === SELLER,
  `[same] title, link, actor and every other notice unchanged (${after.notes.length})`);
check(JSON.stringify([after.out1, after.out2, after.got, after.hand]) === JSON.stringify([before.out1, before.out2, before.got, before.hand])
  && after.out1?.result === "set_out" && after.got?.result === "picked_up",
  `[same] results and handover writes unchanged: ${JSON.stringify(after.out1)} ${JSON.stringify(after.got)}`);
const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_porch_photo'`)).rows[0]?.a ?? "";
check(skip || (!/(^|[{,])(anon)?=X/.test(acl) && /authenticated=X/.test(acl) && /service_role=X/.test(acl)), `[grants] members and service_role, never anon/PUBLIC: ${acl}`);
console.log(failures ? `\n${failures} FAILED` : `\nALL PASS`);
process.exit(failures ? 1 : 0);
