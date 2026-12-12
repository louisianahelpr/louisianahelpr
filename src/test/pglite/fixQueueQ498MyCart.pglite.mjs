#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-98, DEC-475: 20261211030100_q4_98_declutter_my_cart_pickup_booked.sql.
 * declutter_my_cart carries pickup_booked, book_by and pickup_at for a paid pickup_home / porch / meetup order, and NULL
 * for every other line, so the to-dos can tell "choose a pickup time" from "pick it up". Every other column unchanged.
 *
 *   node src/test/pglite/fixQueueQ498MyCart.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ498MyCart.pglite.mjs  # RED: no pickup_booked
 *
 * World: the PREVIOUS declutter_my_cart (20261203181503) on cut-down tables carrying the columns it reads, then this
 * migration 3x. Stubbed, and said so: seed_hidden_in_discovery() is true; declutter_hold_length is 24 hours.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261211030100_q4_98_declutter_my_cart_pickup_booked.sql";
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const prev = fnFrom("20261203181503_declutter_pay_window_and_buyer_price_notices.sql", "CREATE FUNCTION public.declutter_my_cart()");
const mig = readFileSync(MIG_DIR + THIS, "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), EVE = U(3);
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const BOOK_BY = "2030-11-14T18:00:00+00:00";
const SLOT = "2030-11-13T20:00:00+00:00";

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_hold_length(p_price integer, p_source text) RETURNS interval LANGUAGE sql STABLE AS $f$ SELECT interval '24 hours' $f$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, porch_ok boolean, handovers text[], is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL,
    storage_path text NOT NULL, position integer NOT NULL);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, handover text, premium_cents integer,
    total_cents integer, delivery_cents integer, stripe_checkout_session_id text, book_by timestamptz);
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
  CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, item_title text,
    seller_id uuid, buyer_id uuid, list_price_cents integer, price_cents integer, status text, checkout_by timestamptz,
    order_id uuid, closed_at timestamptz, swap_id uuid, source text, created_at timestamptz NOT NULL DEFAULT now());
  INSERT INTO public.declutter_items (id, title) VALUES ('${I(1)}', 'Oak chair'), ('${I(2)}', 'Lamp'), ('${I(3)}', 'Rug'), ('${I(4)}', 'Vase');
  INSERT INTO public.declutter_orders (id, status, handover, total_cents, book_by) VALUES
    ('${O(1)}', 'paid', 'pickup_home', 4270, '${BOOK_BY}'),
    ('${O(2)}', 'paid', 'porch', 1070, '${BOOK_BY}'),
    ('${O(3)}', 'paid', 'delivery', 2500, NULL);
  INSERT INTO public.declutter_bookings VALUES ('${O(2)}', '${SLOT}'), ('${O(3)}', '${SLOT}');
  INSERT INTO public.declutter_cart_items (item_id, item_title, seller_id, buyer_id, price_cents, status, checkout_by, order_id) VALUES
    ('${I(1)}', 'Oak chair', '${SAM}', '${ANN}', 4000, 'paid', now(), '${O(1)}'),
    ('${I(2)}', 'Lamp', '${SAM}', '${ANN}', 1000, 'paid', now(), '${O(2)}'),
    ('${I(3)}', 'Rug', '${SAM}', '${ANN}', 2000, 'paid', now(), '${O(3)}'),
    ('${I(4)}', 'Vase', '${SAM}', '${ANN}', 500, 'in_cart', now() + interval '1 day', NULL);
  ${prev}
  REVOKE ALL ON FUNCTION public.declutter_my_cart() FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.declutter_my_cart() TO authenticated, service_role;
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(mig); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${THIS} x${runs} -> ${applyError ?? "ok"}`);

const cart = async (uid) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
  try { return (await db.query(`SELECT * FROM public.declutter_my_cart()`)).rows; } catch (e) { return { error: String(e.message ?? e) }; }
};
const iso = (d) => (d ? new Date(d).toISOString() : d);
const by = (rows, title) => (Array.isArray(rows) ? rows.find((r) => r.item_title === title) : undefined);
const ann = await cart(ANN);
const chair = by(ann, "Oak chair"), lamp = by(ann, "Lamp"), rug = by(ann, "Rug"), vase = by(ann, "Vase");
check(Array.isArray(ann) && ann.length === 4 && "pickup_booked" in ann[0] && "book_by" in ann[0] && "pickup_at" in ann[0], `DEC-475: every line has pickup_booked, book_by, pickup_at (${Array.isArray(ann) ? ann.length : ann.error})`);
check(chair?.pickup_booked === false && iso(chair?.book_by) === new Date(BOOK_BY).toISOString() && chair?.pickup_at === null, `DEC-475: a paid pickup with no booking: not booked, its book_by -> ${JSON.stringify(chair && { b: chair.pickup_booked, by: chair.book_by })}`);
check(lamp?.pickup_booked === true && iso(lamp?.pickup_at) === new Date(SLOT).toISOString(), `DEC-475: a booked porch pickup: booked, at its slot -> ${JSON.stringify(lamp && { b: lamp.pickup_booked, at: lamp.pickup_at })}`);
check(rug !== undefined && rug.pickup_booked === null && rug.book_by === null && rug.pickup_at === null, "DEC-475: a Helpr delivery order reads NULL (no pickup to book)");
check(vase !== undefined && vase.pickup_booked === null && vase.book_by === null, "DEC-475: a line still in the cart reads NULL");
check(chair?.order_status === "paid" && chair?.my_side === "buyer" && chair?.total_cents === 4270 && vase?.pay_until !== undefined, "the other columns are unchanged");
const sam = await cart(SAM);
check(Array.isArray(sam) && by(sam, "Oak chair")?.pickup_booked === false && by(sam, "Oak chair")?.my_side === "seller", "the seller's read carries the same booking state");
const eve = await cart(EVE);
check(Array.isArray(eve) && eve.length === 0, "someone on neither side gets no rows");
const grants = (await db.query(`SELECT has_function_privilege('anon', 'public.declutter_my_cart()', 'EXECUTE') AS anon,
  has_function_privilege('authenticated', 'public.declutter_my_cart()', 'EXECUTE') AS auth`)).rows[0];
check(grants.anon === false && grants.auth === true, `grants: anon no, authenticated yes -> ${JSON.stringify(grants)}`);

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
