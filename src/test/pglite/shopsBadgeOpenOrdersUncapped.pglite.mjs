#!/usr/bin/env node
/**
 * PGlite proof for 20261209171217_shops_badge_reads_open_orders_uncapped.sql (SHO-230, fix queue 1203 Q4-76):
 * my_badge_reads' shop_orders part keeps every held/accepted order however old, plus the newest 100 of the rest.
 *
 *   1. a shop with 3 old accepted + 1 old held order and 120 newer closed orders: all 4 open orders are in the read
 *      (the old definition, NEW_MIGRATION=skip, drops them: expect FAILs);
 *   2. the closed ones are capped at the newest 100;
 *   3. still newest first; another seller's orders never appear;
 *   4. anon cannot execute it; grants unchanged;
 *   5. the migration runs verbatim 3x (replay-safe).
 * Run: node src/test/pglite/shopsBadgeOpenOrdersUncapped.pglite.mjs
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const OLD = new URL("../../../supabase/migrations/20261206201702_shops_badge_reads_shop_price.sql", import.meta.url).pathname;
const NEW = new URL("../../../supabase/migrations/20261209171217_shops_badge_reads_open_orders_uncapped.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD definition only (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const S = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "bbbbbbbb-0000-4000-8000-000000000002";
const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text, close_reason text, ready_date date,
  cancel_policy text, ready_tap_cancel text, note text, decline_reason text, items_cents int, premium_cents int, tax_cents int, total_cents int,
  created_at timestamptz, held_at timestamptz, accept_by timestamptz, accepted_at timestamptz, captured_at timestamptz, closed_at timestamptz,
  handover_mode text, handed_over_at timestamptz, fulfillment text, delivery_cents int);
CREATE TABLE public.shop_order_lines (id uuid, order_id uuid, item_id uuid, title text, kind text, unit_cents int, quantity int, line_cents int);
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.shop_orders FOR SELECT TO authenticated USING (seller_id = auth.uid() OR buyer_id = auth.uid());
-- 4 old open orders (days 1-4), then 120 newer closed ones (day 10 on), and 5 of another seller's.
INSERT INTO public.shop_orders (id, seller_id, status, created_at)
  SELECT gen_random_uuid(), '${S}', CASE WHEN g = 4 THEN 'held' ELSE 'accepted' END, timestamptz '2026-11-01' + g * interval '1 day'
    FROM generate_series(1, 4) g;
INSERT INTO public.shop_orders (id, seller_id, status, created_at)
  SELECT gen_random_uuid(), '${S}', CASE WHEN g % 2 = 0 THEN 'declined' ELSE 'handed_over' END, timestamptz '2026-11-10' + g * interval '1 hour'
    FROM generate_series(1, 120) g;
INSERT INTO public.shop_orders (id, seller_id, status, created_at)
  SELECT gen_random_uuid(), '${OTHER}', 'accepted', timestamptz '2026-12-01' + g * interval '1 hour' FROM generate_series(1, 5) g;
`);

await db.exec(readFileSync(OLD, "utf8"));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(NEW, "utf8"));

const read = async (uid) => {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  const r = await db.query(`SELECT public.my_badge_reads(ARRAY['shop_orders']) AS j`);
  await db.exec(`RESET ROLE;`);
  return r.rows[0].j.shop_orders;
};

const rows = await read(S);
const open = rows.filter((o) => o.status === "held" || o.status === "accepted");
const closed = rows.filter((o) => o.status !== "held" && o.status !== "accepted");
ok(open.length === 4, "every old held/accepted order is in the read", `open=${open.length}`);
ok(closed.length === 100, "the closed ones stay the newest 100", `closed=${closed.length}`);
ok(rows.every((o, i) => i === 0 || rows[i - 1].created_at >= o.created_at), "newest first");
ok(rows.every((o) => o.seller_id === S), "only the caller's own orders");

await db.exec(`SET ROLE anon;`);
let anonRefused = false;
try { await db.query(`SELECT public.my_badge_reads(ARRAY['shop_orders'])`); } catch { anonRefused = true; }
await db.exec(`RESET ROLE;`);
ok(anonRefused, "anon cannot execute it");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
