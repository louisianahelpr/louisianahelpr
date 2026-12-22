#!/usr/bin/env node
/**
 * HISTORICAL: 20261222200303 (SHO-273, owner 2026-12-22) removed this gate; the rule now is in shopsMoneyRules.pglite.mjs.
 * PGlite proof for 20261216191700_shops_ready_tap_from_day_before.sql (Shops audit 12-03, SHO-080 server half).
 *
 *   node src/test/pglite/shopsReadyTapFromDayBefore.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReadyTapFromDayBefore.pglite.mjs  # RED
 *   MIGRATION_PATH=<planted copy> node ...                                         # RED on a planted defect
 *
 * World: shop_orders / shop_handovers cut to the columns read; shop_local_today stubbed to a fixed Dec 15. The ready
 * tap is shops_mark_ready's own write (INSERT ... ON CONFLICT keeping the first ready_at), restated here as SQL.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? `${DIR}20261216191700_shops_ready_tap_from_day_before.sql`;
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT DATE '2026-12-15' $$;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, ready_date date NOT NULL, preorder_item_id uuid);
  CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, ready_photo_path text, ready_at timestamptz, confirmed_at timestamptz);
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
let n = 0;
const order = async (ready, preorder = false) => {
  const id = U(++n);
  await db.query(`INSERT INTO public.shop_orders VALUES ($1, $2::date, $3)`, [id, ready, preorder ? U(900) : null]);
  return id;
};
// shops_mark_ready's write (20261112081213), verbatim in shape.
const tap = async (id) => {
  try {
    await db.query(`INSERT INTO public.shop_handovers (order_id, ready_photo_path, ready_at) VALUES ($1, NULL, now())
      ON CONFLICT (order_id) DO UPDATE
        SET ready_photo_path = COALESCE(EXCLUDED.ready_photo_path, public.shop_handovers.ready_photo_path),
            ready_at = COALESCE(public.shop_handovers.ready_at, EXCLUDED.ready_at)
      WHERE public.shop_handovers.confirmed_at IS NULL`, [id]);
    return null;
  } catch (e) { return e.message + " | " + (e.hint ?? ""); }
};
const readyAt = async (id) => (await db.query(`SELECT ready_at FROM public.shop_handovers WHERE order_id = $1`, [id])).rows[0]?.ready_at ?? null;

try {
  // 1. Two days early (ready Dec 17, today Dec 15): refused, nothing written.
  const early = await order("2026-12-17");
  const e1 = await tap(early);
  check(/ready_too_early/.test(e1 ?? "") && (await readyAt(early)) === null, "a tap two days before the ready date is refused", e1 ?? "accepted");
  check(/from December 16, the day before it's due/.test(e1 ?? ""), "the hint names the first day it can be marked", e1 ?? "");
  // 2. A direct UPDATE of ready_at (any later restatement's path) is refused too.
  await db.query(`INSERT INTO public.shop_handovers (order_id) VALUES ($1)`, [early]);
  let e2 = null;
  try { await db.query(`UPDATE public.shop_handovers SET ready_at = now() WHERE order_id = $1`, [early]); } catch (e) { e2 = e.message; }
  check(/ready_too_early/.test(e2 ?? ""), "setting ready_at directly two days early is refused", e2 ?? "accepted");
  // 3. The day before (ready Dec 16): allowed (control).
  const dayBefore = await order("2026-12-16");
  check((await tap(dayBefore)) === null && (await readyAt(dayBefore)) !== null, "a tap the day before the ready date is allowed");
  // 4. On the day and after: allowed.
  const due = await order("2026-12-15");
  check((await tap(due)) === null, "a tap on the ready date is allowed");
  // 5. A preorder is not this guard's (its own 14-day window, 20261108184654).
  const pre = await order("2026-12-25", true);
  check((await tap(pre)) === null, "a preorder ten days out is left to the preorder guard");
  // 6. A retake of an order already ready keeps its first time and is never refused.
  const first = await readyAt(dayBefore);
  await db.query(`UPDATE public.shop_orders SET ready_date = DATE '2026-12-30' WHERE id = $1`, [dayBefore]);
  check((await tap(dayBefore)) === null && +(await readyAt(dayBefore)) === +first, "a retake of a ready order is allowed and keeps the first time");
} catch (e) {
  check(false, "the proof ran", e.message);
}
console.log(failures === 0 ? "ALL PASS" : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
