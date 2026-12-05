#!/usr/bin/env node
/**
 * PGlite proof for 20261203170024_shops_admin_queue_helpr_photos.sql (fix queue 12-03, Q1-04: SHO-442).
 *
 * shops_admin_queue's 'problems' carry the Helpr's pickup and drop-off photo paths for a Helpr-delivered order (from
 * its shop_delivery task), NULL for a plain pickup even if a task row somehow exists, one row per problem, and the
 * rest of the queue as before. A member who is not an admin still gets admin_only.
 *
 *   node src/test/pglite/shopsAdminQueueHelprPhotos.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminQueueHelprPhotos.pglite.mjs # RED (the shipped body, 20261107035259)
 *   MIGRATION_PATH=<planted copy> node ...                                        # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. The previous body is cut VERBATIM from 20261107035259 (cutFn). Stubs: has_role
 * (ADMIN), facilitated_la_sales_cents (0), shop_active_strike_count (0).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261203170024_shops_admin_queue_helpr_photos.sql`, "utf8");

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), BUYER = U(2), OWNER = U(3), HELPR = U(4), SHOP = U(10);
const O_HELPR = U(20), O_PICKUP = U(21), O_NOT_YET = U(22);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
  CREATE FUNCTION public.facilitated_la_sales_cents(integer) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT 0::bigint $$;
  CREATE FUNCTION public.shop_active_strike_count(uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text NOT NULL,
    ready_date date NOT NULL DEFAULT current_date, items_cents int NOT NULL DEFAULT 2000, total_cents int NOT NULL DEFAULT 2900,
    card_fee_cents int DEFAULT 99, tax_cents int DEFAULT 0, handover_mode text NOT NULL DEFAULT 'in_person',
    fulfillment text NOT NULL DEFAULT 'pickup', is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, problem_note text, ready_photo_path text,
    ready_at timestamptz, problem_photo_path text);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text NOT NULL, source_id uuid NOT NULL,
    status text NOT NULL, helpr_id uuid, pickup_photo_path text, dropoff_photo_path text,
    CONSTRAINT helpr_tasks_one_per_source UNIQUE (source_kind, source_id));
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reason text, fee_policy text,
    refund_cents int, status text, attempts int, last_error text, created_at timestamptz DEFAULT now(), next_attempt_at timestamptz);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, amount_cents int, status text,
    attempts int DEFAULT 0, last_error text, review_reason text, created_at timestamptz DEFAULT now());
  CREATE TABLE public.payout_holds (helper_id uuid PRIMARY KEY, reason text);
  CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text,
    order_id uuid, given_at timestamptz DEFAULT now(), expires_at timestamptz DEFAULT now() + interval '90 days', removed_at timestamptz,
    is_seed boolean DEFAULT false);

  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery');
  INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, fulfillment) VALUES
    ('${O_HELPR}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', 'helpr_delivers'),
    ('${O_PICKUP}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', 'pickup'),
    ('${O_NOT_YET}', '${BUYER}', '${OWNER}', '${SHOP}', 'accepted', 'helpr_delivers');
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, ready_photo_path, ready_at) VALUES
    ('${O_HELPR}', now() - interval '3 hours', 'Not at my door', '${OWNER}/shops/ready/${O_HELPR}/r.jpg', now() - interval '1 day'),
    ('${O_PICKUP}', now() - interval '2 hours', 'Nobody there', NULL, NULL),
    ('${O_NOT_YET}', now() - interval '1 hour', 'Never came', NULL, NULL);
  INSERT INTO public.helpr_tasks (source_kind, source_id, status, helpr_id, pickup_photo_path, dropoff_photo_path) VALUES
    ('shop_delivery', '${O_HELPR}', 'delivered', '${HELPR}', '${HELPR}/task/t1/pickup.jpg', '${HELPR}/task/t1/dropoff.jpg'),
    -- A stray task on a plain pickup order: never shown as the Helpr's side.
    ('shop_delivery', '${O_PICKUP}', 'cancelled', '${HELPR}', '${HELPR}/task/t2/pickup.jpg', NULL),
    -- A Declutter task with the same source id: never joined.
    ('declutter_delivery', '${O_NOT_YET}', 'delivered', '${HELPR}', 'x/task/t3/pickup.jpg', 'x/task/t3/dropoff.jpg');
`);

await db.exec(cutFn("20261107035259_shops_admin_answer_photo.sql", "shops_admin_queue"));
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "OK  " : "FAIL"} ${msg}`); if (!cond) fails++; };
const as = async (uid) => db.exec(`SELECT set_config('test.uid', '${uid}', false)`);

await as(ADMIN);
const q = (await db.query("SELECT public.shops_admin_queue() AS q")).rows[0].q;
const problems = q.problems;
const byId = Object.fromEntries(problems.map((p) => [p.order_id, p]));
ok(problems.length === 3, `one row per problem (${problems.length})`);
ok(byId[O_HELPR]?.helpr_pickup_photo_path === `${HELPR}/task/t1/pickup.jpg`, "Helpr delivery: the pickup photo path");
ok(byId[O_HELPR]?.helpr_dropoff_photo_path === `${HELPR}/task/t1/dropoff.jpg`, "Helpr delivery: the drop-off photo path");
ok(byId[O_HELPR]?.fulfillment === "helpr_delivers", "Helpr delivery: fulfillment says so");
ok(byId[O_HELPR]?.ready_photo_path === `${OWNER}/shops/ready/${O_HELPR}/r.jpg`, "the shop's ready photo is still there");
ok(byId[O_PICKUP] && byId[O_PICKUP].helpr_pickup_photo_path === null && byId[O_PICKUP].helpr_dropoff_photo_path === null,
  "plain pickup: no Helpr photos, even with a stray task row");
ok(byId[O_NOT_YET] && byId[O_NOT_YET].helpr_pickup_photo_path === null && byId[O_NOT_YET].helpr_dropoff_photo_path === null,
  "Helpr delivery with no shop task: no photos (a Declutter task with the same id is never joined)");
ok(Array.isArray(q.refunds) && Array.isArray(q.payouts) && Array.isArray(q.strikes) && q.facilitator?.warn_cents === 8000000,
  "the rest of the queue is unchanged");

await as(BUYER);
let refused = null;
try { await db.query("SELECT public.shops_admin_queue()"); } catch (e) { refused = e.message; }
ok(refused === "admin_only", `a member gets admin_only (${refused})`);

const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'shops_admin_queue'")).rows[0].a ?? "";
ok(!/(^|[{,])=X/.test(acl) && !/anon=/.test(acl), `no EXECUTE for PUBLIC or anon (${acl})`);

console.log(fails ? `${fails} FAILED` : "ALL OK");
process.exit(fails ? 1 : 0);
