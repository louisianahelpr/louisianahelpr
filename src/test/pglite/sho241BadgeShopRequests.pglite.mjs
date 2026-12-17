#!/usr/bin/env node
/**
 * PGlite proof for 20261216120300_sho241_sho230_badge_reads_shop_parts.sql (Shops deep audit 12-03, SHO-241 + SHO-230).
 *
 *   SHO-241: my_badge_reads 'shop_requests' returns the caller's own shop's custom requests still waiting for an answer
 *     (status 'requested', under 7 days old, wanted date not passed), each with when it ends; never another shop's,
 *     never an answered or lapsed one, never across a block; anon cannot run the helper; a signed-out helper call is [].
 *   SHO-230: the 'shop_orders' part keeps an older accepted order that 100+ newer finished orders used to push out,
 *     and still caps the finished ones at the newest 100.
 *   The migration runs verbatim 3x (replay-safe).
 * Run: node src/test/pglite/sho241BadgeShopRequests.pglite.mjs  (NEW_MIGRATION=skip runs the read as it was before,
 * from 20261213073237: expect FAILs)
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261216120300_sho241_sho230_badge_reads_shop_parts.sql", import.meta.url).pathname;
const PREV = new URL("../../../supabase/migrations/20261213073237_dec465_badge_reads_seller_asks.sql", import.meta.url).pathname;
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
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid,
  status text, description text, wanted_date date, created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON TABLE public.shop_custom_requests FROM PUBLIC, anon, authenticated;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid, status text,
  close_reason text, ready_date date, cancel_policy text, ready_tap_cancel boolean, note text, decline_reason text, items_cents int,
  premium_cents int, tax_cents int, total_cents int, created_at timestamptz, held_at timestamptz, accept_by timestamptz,
  accepted_at timestamptz, captured_at timestamptz, closed_at timestamptz, handover_mode text, handed_over_at timestamptz,
  fulfillment text, delivery_cents int);
CREATE TABLE public.shop_order_lines (id uuid, order_id uuid, item_id uuid, title text, kind text, unit_cents int, quantity int, line_cents int);
GRANT SELECT ON public.shops, public.shop_orders, public.shop_order_lines TO authenticated;
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.shop_orders FOR SELECT TO authenticated USING (seller_id = auth.uid() OR buyer_id = auth.uid());

INSERT INTO public.shops VALUES ('${SA}', '${A}', 'A bakery'), ('${SC}', '${C}', 'C crafts');
INSERT INTO public.blocks VALUES ('${A}', '${X}');
INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status, description, wanted_date, created_at) VALUES
  ('e0000000-0000-4000-8000-000000000001', '${SA}', '${B}', 'requested', 'A wedding cake', NULL, now() - interval '1 day'),
  ('e0000000-0000-4000-8000-000000000002', '${SA}', '${B}', 'requested', 'Too old', NULL, now() - interval '8 days'),
  ('e0000000-0000-4000-8000-000000000003', '${SA}', '${B}', 'quoted', 'Already priced', NULL, now()),
  ('e0000000-0000-4000-8000-000000000004', '${SA}', '${B}', 'requested', 'Wanted day passed', public.shop_local_today() - 1, now() - interval '2 days'),
  ('e0000000-0000-4000-8000-000000000005', '${SA}', '${X}', 'requested', 'From a blocked buyer', NULL, now()),
  ('e0000000-0000-4000-8000-000000000006', '${SC}', '${B}', 'requested', 'To another shop', NULL, now()),
  ('e0000000-0000-4000-8000-000000000007', '${SA}', '${B}', 'requested', 'Wanted tomorrow', public.shop_local_today() + 1, now());

-- SHO-230: one accepted order from 30 days ago, then 120 newer finished ones.
INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status, created_at) VALUES
  ('f0000000-0000-4000-8000-000000000001', '${B}', '${A}', '${SA}', 'accepted', now() - interval '30 days');
INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, status, created_at)
  SELECT '${B}', '${A}', '${SA}', 'closed', now() - (g || ' minutes')::interval FROM generate_series(1, 120) g;
`);

// skip: only the previous my_badge_reads statement (the rest of that file needs Declutter tables this proof has none of).
const prevSql = () => {
  const t = readFileSync(PREV, "utf8");
  const at = t.indexOf("CREATE OR REPLACE FUNCTION public.my_badge_reads(p_keys text[])");
  return t.slice(at, t.indexOf("$function$;", at) + "$function$;".length);
};
for (let i = 0; i < 3; i++) await db.exec(skip ? prevSql() : readFileSync(MIG, "utf8"));
ok(true, `${skip ? "20261213073237" : "migration"} applied 3x without error (replay-safe)`);

async function as(uid, keys) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    const r = await db.query(`SELECT public.my_badge_reads(ARRAY[${keys.map((k) => `'${k}'`).join(",")}]) AS j`);
    return r.rows[0].j;
  } finally {
    await db.exec("RESET ROLE;");
  }
}

const a = await as(A, ["shop_requests", "shop_orders"]);
const reqs = a.shop_requests;
ok(Array.isArray(reqs), "SHO-241: 'shop_requests' answers with a list", JSON.stringify(reqs));
const ids = (reqs ?? []).map((r) => r.id).sort();
ok(JSON.stringify(ids) === JSON.stringify(["e0000000-0000-4000-8000-000000000001", "e0000000-0000-4000-8000-000000000007"]),
  "SHO-241: only A's own waiting requests (not too old, not priced, not past the wanted day, not from a blocked buyer, not another shop's)", JSON.stringify(ids));
const tomorrow = (reqs ?? []).find((r) => r.id === "e0000000-0000-4000-8000-000000000007");
const week = (reqs ?? []).find((r) => r.id === "e0000000-0000-4000-8000-000000000001");
ok(!!tomorrow && Date.parse(tomorrow.due) < Date.parse(week?.due ?? "9999"), "SHO-241: the sooner end comes first (the wanted day beats 7 days)");
ok(!!week && Math.abs(Date.parse(week.due) - (Date.now() + 6 * 86400000)) < 120000, "SHO-241: an open-dated request ends 7 days after it was sent", week?.due);
ok(!!tomorrow && Object.keys(tomorrow).sort().join(",") === "created_at,description,due,id,wanted_date", "SHO-241: a few fields only, no buyer id", JSON.stringify(tomorrow));

const c = await as(C, ["shop_requests"]);
ok(Array.isArray(c.shop_requests) && c.shop_requests.length === 1 && c.shop_requests[0].id === "e0000000-0000-4000-8000-000000000006",
  "SHO-241: another shop owner gets only their own", JSON.stringify(c.shop_requests));
const b = await as(B, ["shop_requests"]);
ok(Array.isArray(b.shop_requests) && b.shop_requests.length === 0, "SHO-241: a buyer gets none (it is the shop's to answer)", JSON.stringify(b.shop_requests));
const notAsked = await as(A, ["shop_orders"]);
ok(!("shop_requests" in notAsked), "SHO-241: absent when not asked");

const orders = a.shop_orders ?? [];
ok(orders.some((o) => o.id === "f0000000-0000-4000-8000-000000000001"), "SHO-230: the 30-day-old accepted order is still read");
ok(orders.filter((o) => o.status === "closed").length === 100, "SHO-230: finished orders stay capped at the newest 100", String(orders.filter((o) => o.status === "closed").length));
ok(orders[0]?.status === "closed" && orders[orders.length - 1]?.id === "f0000000-0000-4000-8000-000000000001", "SHO-230: newest first, as before");

let anonRefused = false;
try {
  await db.exec("SET ROLE anon;");
  await db.query("SELECT public.shop_requests_awaiting_me()");
} catch (e) {
  anonRefused = /permission denied/.test(String(e?.message));
} finally {
  await db.exec("RESET ROLE;");
}
ok(anonRefused, "SHO-241: anon cannot run shop_requests_awaiting_me()");
let signedOut = null;
try {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '', false);`);
  signedOut = (await db.query("SELECT public.shop_requests_awaiting_me() AS j")).rows[0].j;
} catch {
  signedOut = "error";
} finally {
  await db.exec("RESET ROLE;");
}
ok(Array.isArray(signedOut) && signedOut.length === 0, "SHO-241: a signed-out call is []", JSON.stringify(signedOut));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
