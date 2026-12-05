#!/usr/bin/env node
/**
 * PGlite proof for 20261205191413_shops_admin_queue_strike_names_payout_waits.sql (fix queue 12-03, Q5-108: SHO-464).
 *
 * shops_admin_queue's 'strikes' carry the struck member's name and, for a shop-side strike, the shop's name (NULL for
 * a buyer); 'payouts' carry the payout_payee_waits category and first_waiting_at for that shop payout only (a wait
 * row of another kind with the same id is never joined), NULL when not waiting, and still one row per payout. The
 * rest of the queue is unchanged. A member who is not an admin still gets admin_only.
 *
 *   node src/test/pglite/shopsAdminQueueStrikeNamesPayoutWaits.pglite.mjs                    # ALL OK (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminQueueStrikeNamesPayoutWaits.pglite.mjs # RED (20261203170024)
 *   MIGRATION_PATH=<planted copy> node ...                                                   # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. The previous body is cut VERBATIM from 20261203170024 (cutFn). Stubs: has_role
 * (ADMIN), facilitated_la_sales_cents (0), shop_active_strike_count (1).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261205191413_shops_admin_queue_strike_names_payout_waits.sql`, "utf8");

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
const ADMIN = U(1), BUYER = U(2), OWNER = U(3), OWNER2 = U(4), SHOP = U(10), SHOP2 = U(11);
const O1 = U(20), O2 = U(21), P_WAIT = U(30), P_PLAIN = U(31), K_SHOP = U(40), K_BUYER = U(41);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
  CREATE FUNCTION public.facilitated_la_sales_cents(integer) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT 0::bigint $$;
  CREATE FUNCTION public.shop_active_strike_count(uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 1 $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL UNIQUE, name text);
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
  CREATE TABLE public.payout_payee_waits (payout_kind text NOT NULL, payout_id uuid NOT NULL, payee_id uuid,
    category text NOT NULL DEFAULT 'setup_unfinished', first_waiting_at timestamptz NOT NULL DEFAULT now(),
    last_reason text NOT NULL, PRIMARY KEY (payout_kind, payout_id));
  CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text,
    order_id uuid, given_at timestamptz DEFAULT now(), expires_at timestamptz DEFAULT now() + interval '90 days', removed_at timestamptz,
    is_seed boolean DEFAULT false);

  INSERT INTO public.profiles VALUES ('${OWNER}', 'Ruth Broussard'), ('${BUYER}', 'Tom Hebert'), ('${OWNER2}', 'Ann Guidry');
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery'), ('${SHOP2}', '${OWNER2}', 'Ann''s Candles');
  INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status) VALUES
    ('${O1}', '${BUYER}', '${OWNER}', '${SHOP}', 'closed'), ('${O2}', '${BUYER}', '${OWNER2}', '${SHOP2}', 'closed');
  INSERT INTO public.shop_payouts (id, order_id, amount_cents, status) VALUES
    ('${P_WAIT}', '${O1}', 2500, 'pending'), ('${P_PLAIN}', '${O2}', 1800, 'pending');
  INSERT INTO public.payout_payee_waits (payout_kind, payout_id, payee_id, category, first_waiting_at, last_reason) VALUES
    ('shop', '${P_WAIT}', '${OWNER}', 'setup_unfinished', '2026-12-01 10:00:00+00', 'setup_unfinished: details_submitted false'),
    -- A wait of another kind with the plain payout's id: never joined.
    ('declutter', '${P_PLAIN}', '${OWNER2}', 'no_account', now(), 'no_account');
  INSERT INTO public.shop_strikes (id, user_id, offender_side, reason, order_id) VALUES
    ('${K_SHOP}', '${OWNER}', 'shop', 'problem_shop_fault', '${O1}'),
    ('${K_BUYER}', '${OWNER2}', 'buyer', 'admin_strike', '${O1}');
`);

await db.exec(cutFn("20261203170024_shops_admin_queue_helpr_photos.sql", "shops_admin_queue"));
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(SQL);
}

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "OK  " : "FAIL"} ${msg}`); if (!cond) fails++; };
const as = async (uid) => db.exec(`SELECT set_config('test.uid', '${uid}', false)`);

await as(ADMIN);
const q = (await db.query("SELECT public.shops_admin_queue() AS q")).rows[0].q;
const strikes = Object.fromEntries(q.strikes.map((s) => [s.strike_id, s]));
const payouts = Object.fromEntries(q.payouts.map((p) => [p.payout_id, p]));
ok(strikes[K_SHOP]?.member_name === "Ruth Broussard", "shop strike: the member's name");
ok(strikes[K_SHOP]?.shop_name === "Ruth's Bakery", "shop strike: the shop's name");
ok(strikes[K_BUYER]?.member_name === "Ann Guidry", "buyer strike: the member's name");
ok(strikes[K_BUYER] && strikes[K_BUYER].shop_name === null, "buyer strike: no shop name, even when the buyer owns a shop");
ok(q.payouts.length === 2, `one row per payout (${q.payouts.length})`);
ok(payouts[P_WAIT]?.wait_category === "setup_unfinished", "waiting payout: the wait category");
ok(typeof payouts[P_WAIT]?.waiting_since === "string" && payouts[P_WAIT].waiting_since.startsWith("2026-12-01"),
  `waiting payout: waiting since (${payouts[P_WAIT]?.waiting_since})`);
ok(payouts[P_PLAIN] && payouts[P_PLAIN].wait_category === null && payouts[P_PLAIN].waiting_since === null,
  "plain payout: no wait (a wait of another kind with the same id is never joined)");
ok(payouts[P_WAIT]?.shop_name === "Ruth's Bakery" && Array.isArray(q.problems) && Array.isArray(q.refunds)
  && q.facilitator?.warn_cents === 8000000, "the rest of the queue is unchanged");

await as(BUYER);
let refused = null;
try { await db.query("SELECT public.shops_admin_queue()"); } catch (e) { refused = e.message; }
ok(refused === "admin_only", `a member gets admin_only (${refused})`);

const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'shops_admin_queue'")).rows[0].a ?? "";
ok(!/(^|[{,])=X/.test(acl) && !/anon=/.test(acl), `no EXECUTE for PUBLIC or anon (${acl})`);

console.log(fails ? `${fails} FAILED` : "ALL OK");
process.exit(fails ? 1 : 0);
