#!/usr/bin/env node
/**
 * PGlite proof for 20261221210810_sho331_sho482_sho483_badge_reads_shop_steps.sql.
 *   SHO-331 / SHO-482: my_badge_reads 'shop_steps' returns the caller's own steps only: a standing price sent to them
 *     (not expired, not across a block), the rest of a deposit order whose charge failed (not once paid), and their
 *     shop's paid porch order on or past its ready day with no ready photo; each with when it runs out. No amounts.
 *   SHO-483: each shop order carries is_digital and helpr_unfilled_at, each line at_buyer.
 *   The migration runs verbatim 3x (replay-safe); anon cannot run the helper.
 * Run: node src/test/pglite/sho482BadgeShopSteps.pglite.mjs  (NEW_MIGRATION=skip runs 20261216120300 only: expect FAILs)
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const file = (n) => readFileSync(new URL(`../../../supabase/migrations/${n}.sql`, import.meta.url), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const A = "aaaaaaaa-0000-4000-8000-000000000001"; // shop owner
const B = "bbbbbbbb-0000-4000-8000-000000000002"; // buyer
const C = "cccccccc-0000-4000-8000-000000000003"; // another shop owner
const X = "dddddddd-0000-4000-8000-000000000004"; // a buyer A blocked
const SA = "5a000000-0000-4000-8000-000000000001";
const SC = "5c000000-0000-4000-8000-000000000003";
const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;

CREATE TABLE public.blocks (a uuid, b uuid);
CREATE FUNCTION public.are_users_blocked(p_a uuid, p_b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
  $$ SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (a = p_a AND b = p_b) OR (a = p_b AND b = p_a)) $$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $$;

-- Prod-shaped in the columns read. shop_custom_requests is NOT granted to members (20261106202917).
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, status text, description text,
  wanted_date date, expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON TABLE public.shop_custom_requests FROM PUBLIC, anon, authenticated;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, shop_id uuid, status text,
  close_reason text, ready_date date, cancel_policy text, ready_tap_cancel boolean, note text, decline_reason text, items_cents int,
  premium_cents int, tax_cents int, total_cents int, created_at timestamptz DEFAULT now(), held_at timestamptz, accept_by timestamptz,
  accepted_at timestamptz, captured_at timestamptz, closed_at timestamptz, handover_mode text, handed_over_at timestamptz,
  fulfillment text, delivery_cents int, is_digital boolean NOT NULL DEFAULT false, helpr_unfilled_at timestamptz, payment_plan text,
  balance_failed_at timestamptz, balance_captured_at timestamptz, preorder_item_id uuid);
CREATE TABLE public.shop_order_lines (id uuid DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, title text, kind text, unit_cents int,
  quantity int, line_cents int, at_buyer boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid, ready_photo_path text, problem_at timestamptz);
GRANT SELECT ON public.shops, public.shop_orders, public.shop_order_lines TO authenticated;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.shop_orders FOR SELECT TO authenticated USING (seller_id = auth.uid() OR buyer_id = auth.uid());

INSERT INTO public.shops VALUES ('${SA}', '${A}', 'A bakery'), ('${SC}', '${C}', 'C crafts');
INSERT INTO public.blocks VALUES ('${A}', '${X}');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status, expires_at) VALUES
  ('e0000000-0000-4000-8000-000000000001', '${SA}', '${B}', 'quoted', now() + interval '3 days'),
  ('e0000000-0000-4000-8000-000000000002', '${SA}', '${B}', 'quoted', now() - interval '1 hour'),
  ('e0000000-0000-4000-8000-000000000003', '${SA}', '${B}', 'requested', NULL),
  ('e0000000-0000-4000-8000-000000000004', '${SA}', '${X}', 'quoted', now() + interval '3 days');
INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, ready_date, handover_mode, captured_at, payment_plan, balance_failed_at, balance_captured_at, is_digital, preorder_item_id)
VALUES
  ('f0000000-0000-4000-8000-000000000001', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today() - 1, 'meet', now(), 'deposit_50', now(), NULL, false, NULL),
  ('f0000000-0000-4000-8000-000000000002', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today() - 1, 'meet', now(), 'deposit_50', now(), now(), false, NULL),
  ('f0000000-0000-4000-8000-000000000003', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today(), 'porch', now(), 'full_hold', NULL, NULL, true, NULL),
  ('f0000000-0000-4000-8000-000000000004', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today(), 'porch', now(), 'full_hold', NULL, NULL, false, NULL),
  ('f0000000-0000-4000-8000-000000000005', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today() + 2, 'porch', now(), 'full_hold', NULL, NULL, false, NULL),
  ('f0000000-0000-4000-8000-000000000006', '${B}', '${A}', '${SA}', 'accepted', public.shop_local_today(), 'porch', now(), 'full_hold', NULL, NULL, false, gen_random_uuid());
INSERT INTO public.shop_handovers VALUES ('f0000000-0000-4000-8000-000000000004', 'x/ready.jpg', NULL);
INSERT INTO public.shop_order_lines (order_id, title, kind, at_buyer) SELECT id, 'Cake', 'item', true FROM public.shop_orders;
`);

for (let i = 0; i < 3; i++) await db.exec(file(skip ? "20261216120300_sho241_sho230_badge_reads_shop_parts" : "20261221210810_sho331_sho482_sho483_badge_reads_shop_steps"));
ok(true, "migration applied 3x without error (replay-safe)");

async function as(uid, sql) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return (await db.query(sql)).rows[0].j;
  } finally {
    await db.exec("RESET ROLE;");
  }
}
const READ = "SELECT public.my_badge_reads(ARRAY['shop_steps','shop_orders']) AS j";
const tail = (rows) => (rows ?? []).map((r) => `${r.kind}:${r.id.slice(-1)}`).sort().join(",");

const buyer = await as(B, READ);
ok(tail(buyer.shop_steps) === "balance:1,price:1", "the buyer: the standing price and the unpaid rest only", JSON.stringify(buyer.shop_steps));
const price = (buyer.shop_steps ?? []).find((r) => r.kind === "price");
ok(price?.title === "A bakery" && Math.abs(Date.parse(price.due) - (Date.now() + 3 * 86400000)) < 120000, "the price names the shop and when it ends");
ok(Object.keys(price ?? {}).sort().join(",") === "due,id,kind,title", "four fields only: no amount, no other person's id");
const shop = await as(A, READ);
ok(tail(shop.shop_steps) === "ready_photo:3", "the shop: only the paid porch order at its ready day with no photo (not a posted one, a later one or a preorder)", JSON.stringify(shop.shop_steps));
const three = (shop.shop_orders ?? []).find((o) => o.id.endsWith("3"));
ok(three?.is_digital === true && "helpr_unfilled_at" in three && three.shop_order_lines?.[0]?.at_buyer === true, "SHO-483: is_digital, helpr_unfilled_at and at_buyer are read", JSON.stringify(three));
ok(tail((await as(X, READ)).shop_steps) === "" && Array.isArray((await as(X, READ)).shop_steps), "a blocked buyer sees no price");
ok(tail((await as(C, READ)).shop_steps) === "" && Array.isArray((await as(C, READ)).shop_steps), "another shop sees nothing");
const anon = skip ? { rows: [{ x: true }] } : await db.query("SELECT has_function_privilege('anon', 'public.shop_steps_awaiting_me()', 'EXECUTE') AS x");
ok(anon.rows[0].x === false, "anon cannot run the helper");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
