#!/usr/bin/env node
/**
 * PGlite proof for 20261206172127_shops_delivery_orders_hand_over_in_person.sql (fix queue 12-03, Q1-25: SHO-253).
 *
 * A "left out" (porch) shop's delivery and Helpr-delivery orders hand over in person, so the porch photo rules (the
 * 48-hour pay on the photo, the refund + strike with no photo, "left out for you") never reach them. Pickup orders
 * keep the shop's porch choice, and a paid order's mode still never moves.
 *
 *   node src/test/pglite/shopsDeliveryOrdersInPerson.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsDeliveryOrdersInPerson.pglite.mjs  # RED: the old freeze only
 *
 * Real: shop_orders_handover_mode_frozen and its trigger, cut verbatim from the newest CREATE before this migration
 * (20261108200421) and attached as on prod (BEFORE INSERT OR UPDATE OF handover_mode), then this migration verbatim.
 * The delivery setters (shop_set_order_delivery / shop_set_order_helpr_delivery) are not run: their one write that
 * matters here is `UPDATE shop_orders SET fulfillment = ...` on an awaiting_hold order, which this proof makes itself.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(url("20261206172127_shops_delivery_orders_hand_over_in_person.sql"), "utf8");

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-4253-8000-${String(n).padStart(12, "0")}`;
const [BUYER, OWNER, SHOP] = [1, 11, 91].map(id);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, handover_mode text NOT NULL DEFAULT 'in_person');
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid,
  status text NOT NULL DEFAULT 'awaiting_hold', fulfillment text NOT NULL DEFAULT 'pickup',
  handover_mode text NOT NULL DEFAULT 'in_person' CHECK (handover_mode IN ('porch', 'in_person')));
CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid REFERENCES public.shop_orders(id),
  kind text NOT NULL, at_buyer boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, ready_photo_path text);
${cutFn("20261108200421_shops_services_in_person.sql", "shop_orders_handover_mode_frozen")}
CREATE TRIGGER trg_shop_orders_handover_mode BEFORE INSERT OR UPDATE OF handover_mode ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_handover_mode_frozen();
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'porch');
`);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const q = async (sql) => (await db.query(sql)).rows;
const newOrder = async (fulfillment = "pickup") =>
  (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, fulfillment) VALUES ('${BUYER}', '${OWNER}', '${SHOP}', '${fulfillment}') RETURNING id`))[0].id;
const mode = async (oid) => (await q(`SELECT handover_mode FROM public.shop_orders WHERE id = '${oid}'`))[0].handover_mode;

// Orders written before the migration (the backfill's cases): the old trigger left every one on porch.
const paidShop = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'shop_delivers', status = 'accepted' WHERE id = '${paidShop}'`);
const heldHelpr = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'helpr_delivers', status = 'held' WHERE id = '${heldHelpr}'`);
const photoIn = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'shop_delivers', status = 'accepted' WHERE id = '${photoIn}'`);
await q(`INSERT INTO public.shop_handovers VALUES ('${photoIn}', 'u/shops/handover/x/ready.jpg')`);
const donePorch = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'shop_delivers', status = 'handed_over' WHERE id = '${donePorch}'`);
const paidPickup = await newOrder();
await q(`UPDATE public.shop_orders SET status = 'accepted' WHERE id = '${paidPickup}'`);
ok((await mode(paidShop)) === "porch" && (await mode(heldHelpr)) === "porch", "setup: before the fix a porch shop's delivery orders are porch");

if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
}

ok((await mode(paidShop)) === "in_person", "backfill: a paid shop-delivery order with no ready photo hands over in person");
ok((await mode(heldHelpr)) === "in_person", "backfill: a held Helpr-delivery order hands over in person");
ok((await mode(photoIn)) === "porch", "backfill: an order whose porch photo is already in keeps its clock");
ok((await mode(donePorch)) === "porch", "backfill: a finished order is left alone");
ok((await mode(paidPickup)) === "porch", "backfill: a paid pickup order keeps the porch handover");

// New orders.
const pickup = await newOrder();
ok((await mode(pickup)) === "porch", "a pickup order from a porch shop keeps the porch handover");
const toShop = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'shop_delivers' WHERE id = '${toShop}'`);
ok((await mode(toShop)) === "in_person", "an unpaid order switched to shop delivery hands over in person");
const toHelpr = await newOrder();
await q(`UPDATE public.shop_orders SET fulfillment = 'helpr_delivers' WHERE id = '${toHelpr}'`);
ok((await mode(toHelpr)) === "in_person", "an unpaid order switched to Helpr delivery hands over in person");
ok((await mode(await newOrder("shop_delivers"))) === "in_person", "an order written as a delivery is in person at insert");

// The freeze still holds everywhere else.
let err = null;
try { await q(`UPDATE public.shop_orders SET handover_mode = 'in_person' WHERE id = '${pickup}'`); } catch (e) { err = e; }
ok(err && /handover_mode_frozen/.test(err.message), "a pickup order's handover still can never be moved by hand");
err = null;
try { await q(`UPDATE public.shop_orders SET handover_mode = 'porch' WHERE id = '${toShop}'`); } catch (e) { err = e; }
ok(err && /handover_mode_frozen/.test(err.message), "a delivery order can never be moved back to porch");
const paidLater = await newOrder();
await q(`UPDATE public.shop_orders SET status = 'held' WHERE id = '${paidLater}'`);
await q(`UPDATE public.shop_orders SET fulfillment = 'shop_delivers' WHERE id = '${paidLater}'`);
ok((await mode(paidLater)) === "porch", "after the hold a fulfillment change moves nothing (the setters refuse it anyway)");
const trig = await q(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_shop_orders_handover_mode'`);
ok(trig.length === 1 && trig[0].tgenabled === "O", "the freeze trigger is enabled again after the backfill");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
