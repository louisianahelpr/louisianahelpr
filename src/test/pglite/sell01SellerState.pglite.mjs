#!/usr/bin/env node
/**
 * PGlite proof for SELL-01: 20261226085416_sell01_my_cart_seller_state.sql. declutter_my_cart carries seller_state (the
 * facts that say whether a paid sale waits on its seller) on the seller's own paid lines and nowhere else; buyer_state
 * and every other column are unchanged.
 *
 *   node src/test/pglite/sell01SellerState.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sell01SellerState.pglite.mjs  # RED: no seller_state
 *
 * World: the PREVIOUS declutter_my_cart (20261221204001) on cut-down tables carrying the columns it reads. Stubbed:
 * seed_hidden_in_discovery() is true; declutter_hold_length is 24 hours; declutter_seller_delivery_rules has one key;
 * the two name helpers are plain.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = "20261226085416_sell01_my_cart_seller_state.sql";
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const prev = fnFrom("20261221204001_ftu1150_my_cart_buyer_state.sql", "CREATE FUNCTION public.declutter_my_cart()");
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
  CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{"not_delivered_after_minutes": 60}'::jsonb $f$;
  CREATE TABLE public.profiles (user_id uuid, full_name text);
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT a $f$;
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, picked_up_at timestamptz,
    confirmed_at timestamptz, seller_confirmed_at timestamptz, no_show_reported_at timestamptz,
    no_show_answer_by timestamptz, buyer_no_show_reported_at timestamptz, buyer_no_show_answer_by timestamptz);
  CREATE TABLE public.declutter_seller_deliveries (order_id uuid PRIMARY KEY, status text, slot_end timestamptz,
    delivered_at timestamptz, proposed_start timestamptz, proposed_by text);
  CREATE TABLE public.shipments (declutter_order_id uuid, accepted_at timestamptz);
  CREATE TABLE public.declutter_problems (order_id uuid, status text);
  INSERT INTO public.shipments VALUES ('${O(4)}', '${SLOT}');
  INSERT INTO public.declutter_problems VALUES ('${O(4)}', 'open'), ('${O(1)}', 'decided');
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, item_title text,
    seller_id uuid, buyer_id uuid, list_price_cents integer, price_cents integer, status text, checkout_by timestamptz,
    order_id uuid, closed_at timestamptz, swap_id uuid, source text, created_at timestamptz NOT NULL DEFAULT now());
  INSERT INTO public.declutter_items (id, title) VALUES ('${I(1)}', 'Oak chair'), ('${I(2)}', 'Lamp'), ('${I(3)}', 'Rug'), ('${I(4)}', 'Vase'), ('${I(5)}', 'Clock');
  INSERT INTO public.declutter_orders (id, status, handover, total_cents, book_by) VALUES
    ('${O(1)}', 'paid', 'pickup_home', 4270, '${BOOK_BY}'),
    ('${O(2)}', 'paid', 'porch', 1070, '${BOOK_BY}'),
    ('${O(3)}', 'paid', 'seller_delivery', 2500, NULL),
    ('${O(4)}', 'paid', 'ship', 2500, NULL);
  INSERT INTO public.declutter_bookings VALUES ('${O(2)}', '${SLOT}');
  INSERT INTO public.declutter_handovers (order_id, set_out_at) VALUES ('${O(2)}', '${SLOT}');
  INSERT INTO public.declutter_seller_deliveries VALUES ('${O(3)}', 'booked', '${SLOT}', NULL, '${SLOT}', 'seller');
  INSERT INTO public.declutter_cart_items (item_id, item_title, seller_id, buyer_id, price_cents, status, checkout_by, order_id) VALUES
    ('${I(1)}', 'Oak chair', '${SAM}', '${ANN}', 4000, 'paid', now(), '${O(1)}'),
    ('${I(2)}', 'Lamp', '${SAM}', '${ANN}', 1000, 'paid', now(), '${O(2)}'),
    ('${I(3)}', 'Rug', '${SAM}', '${ANN}', 2000, 'paid', now(), '${O(3)}'),
    ('${I(5)}', 'Clock', '${SAM}', '${ANN}', 2000, 'paid', now(), '${O(4)}'),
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
check(Array.isArray(ann) && ann.length === 5 && ann.every((r) => "seller_state" in r && r.seller_state === null), `the buyer's side reads NULL (${Array.isArray(ann) ? ann.length : ann.error})`);
check(iso(by(ann, "Lamp")?.buyer_state?.set_out_at) === new Date(SLOT).toISOString() && by(ann, "Oak chair")?.total_cents === 4270, "buyer_state and the other columns are unchanged");
const sam = await cart(SAM);
const chair = by(sam, "Oak chair"), lamp = by(sam, "Lamp"), rug = by(sam, "Rug"), clock = by(sam, "Clock"), vase = by(sam, "Vase");
check(chair?.pickup_booked === false && chair?.seller_state?.set_out_at === null && chair?.seller_state?.problem_open === false, `not booked, a decided problem is not open -> ${JSON.stringify(chair?.seller_state)}`);
check(iso(lamp?.seller_state?.set_out_at) === new Date(SLOT).toISOString(), "the porch item is out");
check(rug?.seller_state?.needs_time === false && rug?.seller_state?.move_asked === false && rug?.seller_state?.delivered_at === null, "the seller's delivery: booked, their own ask is not the buyer's");
check(iso(clock?.seller_state?.shipped_at) === new Date(SLOT).toISOString() && clock?.seller_state?.problem_open === true, "shipped, on hold for an open problem");
check(vase !== undefined && vase.seller_state === null, "a line still in the cart reads NULL");
check(Array.isArray(sam) && sam.length === 5 && sam.every((r) => r.buyer_state === null), "one row per line, no buyer facts for the seller");
const eve = await cart(EVE);
check(Array.isArray(eve) && eve.length === 0, "someone on neither side gets no rows");
const grants = (await db.query(`SELECT has_function_privilege('anon', 'public.declutter_my_cart()', 'EXECUTE') AS anon,
  has_function_privilege('authenticated', 'public.declutter_my_cart()', 'EXECUTE') AS auth`)).rows[0];
check(grants.anon === false && grants.auth === true, `grants: anon no, authenticated yes -> ${JSON.stringify(grants)}`);

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
