#!/usr/bin/env node
/**
 * PGlite proof for 20261211060050_q4_78_porch_photo_closed_after_the_day.sql (DEC-171, fix queue 1203 Q4-78 review; it
 * restates 20261211004102_q4_78_porch_photo_by_the_day.sql, small call S5, with one change):
 *   * a retake after the booked day, with the photo already in, is refused with porch_photo_closed ("so the porch photo
 *     can't be changed now"), not porch_day_over's "Pick another day with the buyer" (declutter_book_porch_day refuses a move
 *     once it is out);
 * The rest, from 004102:
 *   * the seller's porch photo AFTER the buyer's booked Louisiana day is refused with porch_day_over (before it is still
 *     porch_day_not_yet, on it the photo is taken);
 *   * a retake swaps the photo but keeps the first set_out_at and does not tell the buyer again;
 *   * the buyer's side is unchanged.
 *
 *   node src/test/pglite/q478PorchPhotoByTheDay.pglite.mjs                  # BEFORE (old body) then AFTER (3x): ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q478PorchPhotoByTheDay.pglite.mjs # RED: the old body
 *   MIGRATION_PATH=<planted copy> node ...                                  # RED on a planted defect
 *
 * World: the stub world of declutterPorchNoticeNamesTheItem.pglite.mjs (auth.uid() reads a session setting,
 * storage.objects is a table, the helpers past the checks are stubs that record or answer). BEFORE is the newest body
 * before this migration, read with newestBefore.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261211060050_q4_78_porch_photo_closed_after_the_day.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const mig = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + THIS, "utf8");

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
const O = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;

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

const TODAY = `(now() at time zone 'America/Chicago')::date`;
// O1 booked today, O2 booked two days ago (missed), O3 booked in two days.
async function reset() {
  await db.exec(`
    truncate public.notes, public.declutter_items, public.declutter_cart_items, public.declutter_orders, public.declutter_bookings,
      public.declutter_handovers, public.declutter_problems, storage.objects;
    insert into public.declutter_items values ('44444444-0000-0000-0000-000000000001', 'Blue mug');
    insert into public.declutter_orders select o, '${BUYER}', '${SELLER}', 'paid', 'porch' from unnest(array['${O(1)}', '${O(2)}', '${O(3)}']::uuid[]) o;
    insert into public.declutter_cart_items (item_id, order_id) select '44444444-0000-0000-0000-000000000001', o from unnest(array['${O(1)}', '${O(2)}', '${O(3)}']::uuid[]) o;
    insert into public.declutter_bookings values ('${O(1)}', now() - interval '1 hour', ${TODAY}),
      ('${O(2)}', now() - interval '2 days', ${TODAY} - 2), ('${O(3)}', now() + interval '2 days', ${TODAY} + 2);
    insert into public.declutter_handovers (order_id) select o from unnest(array['${O(1)}', '${O(2)}', '${O(3)}']::uuid[]) o;`);
}
async function photo(uid, order, name) {
  const path = `${uid}/declutter/handover/${order}/${name}.jpg`;
  await db.query(`insert into storage.objects values ('declutter-handover', $1)`, [path]);
  await db.exec(`set test.uid = '${uid}'`);
  try {
    return (await db.query(`select public.declutter_porch_photo($1, $2, 30.2241, -92.0198) r`, [order, path])).rows[0].r;
  } catch (e) {
    return { error: e.message, hint: e.hint };
  } finally {
    await db.exec(`set test.uid = ''`);
  }
}
const hand = async (o) => (await db.query(`select set_out_photo_path p, set_out_at a, picked_up_at g from public.declutter_handovers where order_id = $1`, [o])).rows[0];
const notesFor = async () => (await db.query(`select title from public.notes where user_id = $1 and title like 'It''s on the porch%'`, [BUYER])).rows.length;

async function scenarios() {
  await reset();
  const late = await photo(SELLER, O(2), "late");
  const lateRow = await hand(O(2));
  // The photo is already in (set by an earlier body or an earlier day), and the booked day is over: a retake.
  await db.exec(`update public.declutter_handovers set set_out_photo_path = 'x/first.jpg', set_out_at = now() - interval '1 day' where order_id = '${O(2)}'`);
  const lateRetake = await photo(SELLER, O(2), "lateRetake");
  const lateRetakeRow = await hand(O(2));
  const early = await photo(SELLER, O(3), "early");
  const first = await photo(SELLER, O(1), "first");
  const at1 = (await hand(O(1))).a;
  await db.exec(`select pg_sleep(0.05)`);
  const retake = await photo(SELLER, O(1), "retake");
  const after = await hand(O(1));
  const notices = await notesFor();
  const got = await photo(BUYER, O(1), "got");
  const gotRow = await hand(O(1));
  return { late, lateRow, lateRetake, lateRetakeRow, early, first, at1, retake, after, notices, got, gotRow };
}

const before = await scenarios();
check(/porch_day_over/.test(before.lateRetake?.error ?? "") && /Pick another day/.test(before.lateRetake?.hint ?? ""),
  `[before] the old body tells a seller whose photo is in to "Pick another day": ${JSON.stringify(before.lateRetake)}`);
for (let i = 0; i < (skip ? 0 : 3); i++) {
  try { await db.exec(mig); check(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { check(false, `the migration applies (run ${i + 1} of 3): ${e.message}`); }
}
const a = await scenarios();
check(/porch_day_over/.test(a.late?.error ?? "") && a.late?.hint === "Your pickup day has passed. Pick another day with the buyer.",
  `[DEC-171] two days after the booked day: porch_day_over with its words: ${JSON.stringify(a.late)}`);
check(/porch_photo_closed/.test(a.lateRetake?.error ?? "") && a.lateRetake?.hint === "Your pickup day has passed, so the porch photo can't be changed now.",
  `[DEC-171 review] a retake after the day, photo already in: porch_photo_closed with its words: ${JSON.stringify(a.lateRetake)}`);
check(a.lateRetakeRow?.p === "x/first.jpg", "[DEC-171 review] the refused late retake changed nothing");
check(a.lateRow?.a === null && a.lateRow?.p === null, "[DEC-171] the refused late photo wrote nothing");
check(/porch_day_not_yet/.test(a.early?.error ?? ""), `[same] before the day: porch_day_not_yet: ${JSON.stringify(a.early)}`);
check(a.first?.result === "set_out" && a.first?.retake === undefined, `[same] on the day the first photo is taken: ${JSON.stringify(a.first)}`);
check(a.retake?.result === "set_out" && a.retake?.retake === true, `[DEC-171] a retake is taken and says retake: ${JSON.stringify(a.retake)}`);
check(a.after?.p?.endsWith("/retake.jpg"), `[DEC-171] the retake's photo replaces the first: ${a.after?.p}`);
check(a.after?.a?.getTime() === a.at1?.getTime(), `[DEC-171] the retake keeps the first set_out_at (${a.at1?.toISOString()} -> ${a.after?.a?.toISOString()})`);
check(a.notices === 1, `[DEC-171] the buyer is told once, not on the retake (${a.notices})`);
check(a.got?.result === "picked_up" && a.got?.paid === true && a.gotRow?.g !== null, `[same] the buyer's photo finishes the sale: ${JSON.stringify(a.got)}`);
const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_porch_photo'`)).rows[0]?.a ?? "";
check(skip || (!/(^|[{,])(anon)?=X/.test(acl) && /authenticated=X/.test(acl) && /service_role=X/.test(acl)), `[grants] members and service_role, never anon/PUBLIC: ${acl}`);
console.log(failures ? `\n${failures} FAILED` : `\nALL PASS`);
process.exit(failures ? 1 : 0);
