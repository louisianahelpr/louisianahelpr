#!/usr/bin/env node
/**
 * PGlite proof for 20261210200000_helpr_open_deliveries_item_photo (fix queue 1203 Q3-19, FTU-0979).
 *
 *   node src/test/pglite/helprOpenDeliveriesItemPhoto.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/helprOpenDeliveriesItemPhoto.pglite.mjs  # RED: the newest before it
 *
 * World: helpr_tasks / helpr_task_events / declutter_problems / declutter_cart_items / declutter_items /
 * declutter_item_photos with the columns read, the REAL helpr_task_items (newest CREATE
 * before this migration), and helpr_tasks_open_near: the newest CREATE before this migration (SKIP) or this
 * migration's file, run verbatim 3 times. Stubbed, and said so: helpr_task_source_require_feature (no-op),
 * helpr_task_assert_helpr (returns the GUC test.uid), helpr_task_distance_m (0), helpr_payout_round_down_cents
 * (identity), helpr_task_vehicle_fits, are_users_blocked, helpr_task_same_stripe_mode, feature_enabled_for_user,
 * helpr_task_source_held (always fit / not blocked / same mode / on / not held). Not read against prod.
 * [fix] checks FAIL on the before state; [keep] checks pass in both.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261210200000_helpr_open_deliveries_item_photo.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";

/** The newest CREATE of `name` in a migration before `before` (any dollar-quote tag). */
function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return { file: FILES[i], sql: src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";" };
  }
  throw new Error(`${name}: no definition before ${before}`);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const ME = "11111111-1111-1111-1111-111111111111";
const SELLER = "33333333-3333-3333-3333-333333333333";
const BUYER = "44444444-4444-4444-4444-444444444444";
const T_PHOTO = "a0000000-0000-0000-0000-000000000001";
const T_REMOVED = "a0000000-0000-0000-0000-000000000002";
const T_SHOP = "a0000000-0000-0000-0000-000000000003";
const ORDER = (n) => `b0000000-0000-0000-0000-00000000000${n}`;
const ITEM = (n) => `c0000000-0000-0000-0000-00000000000${n}`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
  CREATE TABLE public.helpr_tasks (
    id uuid PRIMARY KEY, source_kind text, source_id uuid, status text, size text, title text,
    pickup_area text, dropoff_area text, trip_miles integer, pickup_lat numeric, pickup_lng numeric,
    pay_cents integer, fee_cents integer, open_until timestamptz, latest_pickup_at timestamptz,
    customer_id uuid, pickup_contact_id uuid);
  CREATE TABLE public.helpr_task_events (id bigserial PRIMARY KEY, task_id uuid, task_event text, actor_id uuid);
  CREATE TABLE public.declutter_problems (id bigserial PRIMARY KEY, order_id uuid, status text);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, porch_ok boolean, pickup_address text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, order_id uuid, item_id uuid);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE FUNCTION public.helpr_task_source_require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.helpr_task_assert_helpr() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
  CREATE FUNCTION public.helpr_task_distance_m(numeric, numeric, numeric, numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT 0::numeric $$;
  CREATE FUNCTION public.helpr_payout_round_down_cents(integer) RETURNS integer LANGUAGE sql AS $$ SELECT $1 $$;
  CREATE FUNCTION public.helpr_task_vehicle_fits(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.helpr_task_same_stripe_mode(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.helpr_task_source_held(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
await db.exec(newest("helpr_task_items").sql);

const task = (id, kind, n) => `('${id}', '${kind}', '${ORDER(n)}', 'open', 'large', 'Dresser ${n}', 'Mid City', 'Garden District', 3,
  30.45, -91.15, 2500, 500, now() + interval '2 days', now() + interval '2 days', '${BUYER}', '${SELLER}')`;
await db.exec(`
  INSERT INTO public.helpr_tasks VALUES ${task(T_PHOTO, "declutter_delivery", 1)}, ${task(T_REMOVED, "declutter_delivery", 2)}, ${task(T_SHOP, "shop_delivery", 3)};
  INSERT INTO public.declutter_items VALUES ('${ITEM(1)}', 'Oak dresser', 'sold', true, '12 Secret St'), ('${ITEM(2)}', 'Mirror', 'removed', false, '9 Secret St');
  INSERT INTO public.declutter_cart_items VALUES ('d0000000-0000-0000-0000-000000000001', '${ORDER(1)}', '${ITEM(1)}'),
                                                  ('d0000000-0000-0000-0000-000000000002', '${ORDER(2)}', '${ITEM(2)}');
  INSERT INTO public.declutter_item_photos VALUES ('${ITEM(1)}', 'items/dresser-back.jpg', 2), ('${ITEM(1)}', 'items/dresser-front.jpg', 1),
                                                   ('${ITEM(2)}', 'items/mirror.jpg', 1);
`);

const fnSql = SKIP ? newest("helpr_tasks_open_near").sql : readFileSync(MIG_DIR + THIS, "utf8");
for (let i = 0; i < (SKIP ? 1 : 3); i++) await db.exec(fnSql);
console.log(SKIP ? `before: ${newest("helpr_tasks_open_near").file}` : `after: ${THIS}, applied 3x`);

await db.exec(`SET test.uid = '${ME}'`);
const rows = (await db.query("SELECT * FROM public.helpr_tasks_open_near(30.45, -91.15, 50)")).rows;
const byId = new Map(rows.map((r) => [r.task_id, r]));

check(byId.size === 3, "[keep] all three open deliveries are listed");
check(byId.get(T_PHOTO)?.take_home_cents === 2000 && byId.get(T_PHOTO)?.title === "Dresser 1", "[keep] title and take-home unchanged");
check(byId.get(T_PHOTO)?.photo_path === "items/dresser-front.jpg", "[fix] the card gets the item's first listing photo");
check("photo_path" in (rows[0] ?? {}) && byId.get(T_REMOVED)?.photo_path === null, "[fix] an item an admin removed gives no photo (column present, NULL)");
check("photo_path" in (rows[0] ?? {}) && byId.get(T_SHOP)?.photo_path === null, "[fix] a shop delivery gives no photo (column present, NULL)");
check(!JSON.stringify(rows).includes("Secret St"), "[keep] no pickup address in the list");
const acl = await db.query("SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'helpr_tasks_open_near'");
check(!SKIP ? !/(^|[{,])anon=/.test(acl.rows[0].acl ?? "") && !/(^|[{,])=X/.test(acl.rows[0].acl ?? "") : true,
  "[keep] no EXECUTE for PUBLIC or anon");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
