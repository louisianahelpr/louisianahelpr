#!/usr/bin/env node
/**
 * PGlite proof for 20261215120400_sho243_shop_hold_needs_hand_refund.sql (Shops deep audit 12-03, SHO-243).
 *
 *   - shop_hold_needs_hand_refund(order) stamps a closed, uncaptured, unreleased order once (true), then false;
 *     never an open or released order;
 *   - shop_holds_to_release leaves a stamped order out, and still returns the other closed holds;
 *   - neither function is callable by anon or authenticated;
 *   - the migration runs verbatim 3x (replay-safe).
 * Run: node src/test/pglite/sho243ShopHoldNeedsHandRefund.pglite.mjs  (NEW_MIGRATION=skip: the selector as it was
 * (20261018164442), expect FAILs)
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261215120400_sho243_shop_hold_needs_hand_refund.sql", import.meta.url).pathname;
const PREV = new URL("../../../supabase/migrations/20261018164442_shops_orders_checkout.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text,
  stripe_payment_intent_id text, payment_livemode boolean, stripe_checkout_session_id text,
  captured_at timestamptz, hold_released_at timestamptz, closed_at timestamptz, hold_release_attempts int NOT NULL DEFAULT 0);
INSERT INTO public.shop_orders (id, status, stripe_payment_intent_id, captured_at, hold_released_at, closed_at) VALUES
  ('00000000-0000-4000-8000-000000000001', 'declined', 'pi_captured', NULL, NULL, now()),
  ('00000000-0000-4000-8000-000000000002', 'expired', 'pi_other', NULL, NULL, now()),
  ('00000000-0000-4000-8000-000000000003', 'accepted', 'pi_open', NULL, NULL, NULL),
  ('00000000-0000-4000-8000-000000000004', 'cancelled', 'pi_released', NULL, now(), now());
`);

const prevSelector = () => {
  const t = readFileSync(PREV, "utf8");
  const at = t.indexOf("CREATE OR REPLACE FUNCTION public.shop_holds_to_release(p_limit integer)");
  return t.slice(at, t.indexOf("$fn$;", at) + 5);
};
for (let i = 0; i < 3; i++) await db.exec(skip ? prevSelector() : readFileSync(MIG, "utf8"));
ok(true, "applied 3x without error (replay-safe)");

const q = async (sql) => (await db.query(sql)).rows;
const stamp = async (id) => {
  try {
    return (await q(`SELECT public.shop_hold_needs_hand_refund('${id}') AS b`))[0].b;
  } catch (e) {
    return `error: ${e.message}`;
  }
};
ok((await stamp("00000000-0000-4000-8000-000000000001")) === true, "a closed captured-looking hold is set aside (true)");
ok((await stamp("00000000-0000-4000-8000-000000000001")) === false, "a second call is false (paged and counted once)");
ok((await stamp("00000000-0000-4000-8000-000000000003")) === false, "an accepted order is never set aside");
ok((await stamp("00000000-0000-4000-8000-000000000004")) === false, "a released hold is never set aside");

const ids = (await q("SELECT order_id FROM public.shop_holds_to_release(20)")).map((r) => r.order_id);
ok(!ids.includes("00000000-0000-4000-8000-000000000001"), "the set-aside order is no longer returned for release", JSON.stringify(ids));
ok(JSON.stringify(ids) === JSON.stringify(["00000000-0000-4000-8000-000000000002"]), "the other closed hold is still returned", JSON.stringify(ids));

for (const role of ["anon", "authenticated"]) {
  for (const sql of ["SELECT public.shop_hold_needs_hand_refund('00000000-0000-4000-8000-000000000002')", "SELECT * FROM public.shop_holds_to_release(5)"]) {
    let refused = false;
    try {
      await db.exec(`SET ROLE ${role};`);
      await db.query(sql);
    } catch (e) {
      refused = /permission denied/.test(String(e?.message));
    } finally {
      await db.exec("RESET ROLE;");
    }
    ok(refused, `${role} cannot run ${sql.slice(7, 50)}`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
