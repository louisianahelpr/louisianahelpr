#!/usr/bin/env node
/**
 * PGlite proof for 20261204085809_shops_chargeback_on_every_order.sql (fix queue 12-03 Q5-106 review, SHO-428):
 *   a chargeback on a PHYSICAL Shops order closes its reviews (it used to close only a download's), a won chargeback
 *   opens them again, and the download access answers are unchanged.
 *
 *   node src/test/pglite/shopsChargebackEveryOrder.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsChargebackEveryOrder.pglite.mjs # RED: the old bodies
 *
 * The old bodies are read from their migrations: shop_digital_dispute_event (20261108185110) and
 * shop_order_review_window_open (20261204071406). On skip the column is added by hand so the checks can run.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261204085809_shops_chargeback_on_every_order.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0bcb11-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, handed_over_at timestamptz, stripe_payment_intent_id text,
  is_digital boolean NOT NULL DEFAULT false, digital_access_revoked_at timestamptz);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, confirmed_at timestamptz);
`);
if (skip) {
  await db.exec(`ALTER TABLE public.shop_orders ADD COLUMN chargeback_at timestamptz;`);
  await db.exec(fnFrom("20261108185110_shops_digital_checkout.sql", "shop_digital_dispute_event"));
  await db.exec(fnFrom("20261204071406_shops_reviews_mine_window_and_sent_line.sql", "shop_order_review_window_open"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const PHYS = U(1), PHYS2 = U(2), DIGI = U(3), CLEAN = U(4);
await db.exec(`
INSERT INTO public.shop_orders (id, handed_over_at, stripe_payment_intent_id, is_digital) VALUES
  ('${PHYS}', now() - interval '2 days', 'pi_phys', false),
  ('${PHYS2}', now() - interval '2 days', 'pi_phys', false),
  ('${DIGI}', now() - interval '2 days', 'pi_digi', true),
  ('${CLEAN}', now() - interval '2 days', 'pi_clean', false);
`);
const one = async (sql) => (await db.query(sql)).rows[0]?.v;
const dispute = (pi, ev) => one(`SELECT public.shop_digital_dispute_event('${pi}', '${ev}') AS v`);
const open = (id) => one(`SELECT public.shop_order_review_window_open('${id}') AS v`);

check(await open(PHYS) === true, "a physical order inside 30 days with no chargeback is open for reviews");
check(await dispute("pi_phys", "opened") === "not_digital", "a physical order's dispute still answers not_digital");
check(await open(PHYS) === false, "SHO-428 a physical order with an open chargeback is closed for reviews");
check(await open(PHYS2) === false, "SHO-428 every order on that payment is closed for reviews");
check(await open(CLEAN) === true, "an order on another payment stays open");
const first = await one(`SELECT chargeback_at::text AS v FROM public.shop_orders WHERE id = '${PHYS}'`);
await dispute("pi_phys", "lost");
check(await open(PHYS) === false, "SHO-428 a lost chargeback keeps reviews closed");
check(await one(`SELECT chargeback_at::text AS v FROM public.shop_orders WHERE id = '${PHYS}'`) === first,
  "a redelivered or lost event keeps the first chargeback time");
await dispute("pi_phys", "won");
check(await open(PHYS) === true, "SHO-428 a won chargeback opens reviews again");

// The download path is unchanged.
check(await dispute("pi_digi", "opened") === "revoked", "a download's chargeback still answers revoked");
check(await one(`SELECT digital_access_revoked_at IS NOT NULL AS v FROM public.shop_orders WHERE id = '${DIGI}'`) === true,
  "a download's access is still stopped");
check(await open(DIGI) === false, "a download with a chargeback is closed for reviews");
check(await dispute("pi_digi", "won") === "restored", "a won download chargeback still answers restored");
check(await open(DIGI) === true, "a won download chargeback opens reviews again");
check(await dispute("pi_none", "opened") === "not_digital", "an unknown payment answers not_digital");
const bad = await db.query(`SELECT public.shop_digital_dispute_event('pi_phys', 'whatever')`).then(() => "", (e) => e.message);
check(/invalid_event/.test(bad), "an unknown event is still refused", bad);
check(await one(`SELECT public.shop_order_review_window_open(NULL) AS v`) === false, "window helper: NULL reads false");

// Grants: both stay service_role only.
const g = (await db.query(`SELECT
    has_function_privilege('authenticated', 'public.shop_digital_dispute_event(text, text)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.shop_digital_dispute_event(text, text)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.shop_order_review_window_open(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.shop_order_review_window_open(uuid)', 'EXECUTE') AS v`)).rows[0].v;
check(g === false || skip, "members and anon cannot call either function");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
