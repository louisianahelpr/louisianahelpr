#!/usr/bin/env node
/**
 * PGlite proof for 20261211004000_q4_80_dec361_set_price_makes_private_row (fix queue 1203 Q4-80, DEC-361).
 *   A listing with no declutter_item_private row: declutter_set_listing_price makes the row (the price and lowest
 *   price the seller typed, the seller's own saved pickup address for the same spot) instead of item_not_found.
 *   With no saved address for that spot, or two different ones there: listing_no_pickup_spot, nothing written.
 *   Another seller's address is never used.
 *
 *   node src/test/pglite/q4-80SetPriceMakesPrivateRow.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q4-80SetPriceMakesPrivateRow.pglite.mjs   # RED: the 20261210230000 definition
 *
 * Applies the 20261210230000 definition (newest prior), then the new migration 3 times (replay safety).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const PRIOR = readFileSync(join(REPO, "supabase/migrations/20261210230000_q4_65_raise_a_price_listed_too_low.sql"), "utf8");
const MIGRATION = readFileSync(join(REPO, "supabase/migrations/20261211004000_q4_80_dec361_set_price_makes_private_row.sql"), "utf8");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const S1 = "aaaaaaaa-0000-0000-0000-000000000001";
const S2 = "aaaaaaaa-0000-0000-0000-000000000002";
const A = "bbbbbbbb-0000-0000-0000-00000000000a"; // S1, has its row, at 30.22,-92.02
const B = "bbbbbbbb-0000-0000-0000-00000000000b"; // S1, no row, same spot as A
const C = "bbbbbbbb-0000-0000-0000-00000000000c"; // S1, no row, another spot
const D = "bbbbbbbb-0000-0000-0000-00000000000d"; // S2, no row, same spot as A
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text DEFAULT 'live',
    price_cents integer DEFAULT 4000, current_price_cents integer DEFAULT 4000,
    area_lat numeric(5,2) NOT NULL, area_lng numeric(6,2) NOT NULL, updated_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_item_private (
    item_id uuid PRIMARY KEY REFERENCES public.declutter_items(id), seller_id uuid NOT NULL,
    floor_price_cents integer NOT NULL, pickup_address text NOT NULL CHECK (char_length(btrim(pickup_address)) BETWEEN 5 AND 300),
    pickup_lat numeric(9,6) NOT NULL, pickup_lng numeric(9,6) NOT NULL,
    drop_stop_cents integer, drops_stopped boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_offers (item_id uuid, status text, saver_offer_id uuid, auto_liker boolean DEFAULT false);
  CREATE TABLE public.declutter_saver_offer_sends (item_id uuid);
  CREATE TABLE public.declutter_cart_items (item_id uuid, status text);
  CREATE TABLE public.declutter_item_price_drops (item_id uuid);
  CREATE TABLE public.declutter_shop_sales (id uuid, status text);
  CREATE TABLE public.declutter_shop_sale_items (item_id uuid, sale_id uuid, restored_at timestamptz);
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
  INSERT INTO public.declutter_items (id, seller_id, area_lat, area_lng) VALUES
    ('${A}', '${S1}', 30.22, -92.02), ('${B}', '${S1}', 30.22, -92.02), ('${C}', '${S1}', 29.95, -90.07), ('${D}', '${S2}', 30.22, -92.02);
  INSERT INTO public.declutter_item_private (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng)
    VALUES ('${A}', '${S1}', 2000, '101 Oak St, Lafayette', 30.2241, -92.0198);
`);
const at = PRIOR.indexOf("CREATE OR REPLACE FUNCTION public.declutter_set_listing_price(");
await db.exec(PRIOR.slice(at, PRIOR.indexOf("$fn$;", PRIOR.indexOf("AS $fn$", at) + 7) + 5));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(MIGRATION);

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const asUser = async (uid, s) => { await db.exec(`SELECT set_config('t.uid', '${uid}', false)`); return q(s); };
const row = async (id) => (await q(`SELECT floor_price_cents AS f, pickup_address AS a, seller_id AS s FROM public.declutter_item_private WHERE item_id = '${id}'`))[0] ?? null;

// 1. No row, the seller has an address saved for this spot: the row is made, with the typed lowest price.
const r1 = await asUser(S1, `SELECT public.declutter_set_listing_price('${B}', 3500, 1500) AS p`);
const b1 = await row(B);
ok(Array.isArray(r1) && Number(r1[0].p) === 3500, `DEC-361 a listing with no lowest price saved takes a new price (got ${JSON.stringify(r1)})`);
ok(b1 && Number(b1.f) === 1500 && b1.a === "101 Oak St, Lafayette" && b1.s === S1,
  `DEC-361 ...and its row is made: lowest price 1500, the seller's own address for that spot (got ${JSON.stringify(b1)})`);
const price = (await q(`SELECT current_price_cents AS c FROM public.declutter_items WHERE id = '${B}'`))[0];
ok(Number(price?.c) === 3500, `DEC-361 ...and the price is saved (got ${JSON.stringify(price)})`);

// 2. Again on the same listing: the row now exists, so the lowest price is updated in place.
await asUser(S1, `SELECT public.declutter_set_listing_price('${B}', 3500, 1200)`);
ok(Number((await row(B))?.f) === 1200, "the next change updates the same row");

// 3. No row and no address saved for that spot: says so, writes nothing.
const r3 = await asUser(S1, `SELECT public.declutter_set_listing_price('${C}', 3000, 1000)`);
ok(!Array.isArray(r3) && /listing_no_pickup_spot/.test(r3.error), `DEC-361 no saved address for that spot says so (got ${JSON.stringify(r3)})`);
ok((await row(C)) === null, "...and no row is made");
const c3 = (await q(`SELECT current_price_cents AS c FROM public.declutter_items WHERE id = '${C}'`))[0];
ok(Number(c3?.c) === 4000, `...and the price is unchanged (got ${JSON.stringify(c3)})`);

// 4. Privacy: another seller at the same spot never gets S1's address.
const r4 = await asUser(S2, `SELECT public.declutter_set_listing_price('${D}', 3000, 1000)`);
ok(!Array.isArray(r4) && /listing_no_pickup_spot/.test(r4.error) && (await row(D)) === null,
  `privacy: another seller's address is never used (got ${JSON.stringify(r4)})`);

// 5. Authz: S2 cannot price S1's listing (as before).
const r5 = await asUser(S2, `SELECT public.declutter_set_listing_price('${B}', 3000, 1000)`);
ok(!Array.isArray(r5) && /item_not_found/.test(r5.error), `authz: another seller's listing is refused (got ${JSON.stringify(r5)})`);

// 6. The old checks still run first: a lowest price above the price is refused before any row is made.
const r6 = await asUser(S1, `SELECT public.declutter_set_listing_price('${C}', 3000, 3500)`);
ok(!Array.isArray(r6) && /invalid_floor_price/.test(r6.error), `invalid_floor_price still comes first (got ${JSON.stringify(r6)})`);

// 7. A listing with its row is unchanged.
await asUser(S1, `SELECT public.declutter_set_listing_price('${A}', 3800, 1900)`);
ok(Number((await row(A))?.f) === 1900, "a listing with its row saves as before");

// 8. DEC-361 review: two listings at this spot with the SAME address (any case or spacing): that address is used.
const E = "bbbbbbbb-0000-0000-0000-00000000000e"; // S1, row, same spot, same address as A
const F = "bbbbbbbb-0000-0000-0000-00000000000f"; // S1, no row, same spot
await db.exec(`INSERT INTO public.declutter_items (id, seller_id, area_lat, area_lng) VALUES ('${E}', '${S1}', 30.22, -92.02), ('${F}', '${S1}', 30.22, -92.02);
         INSERT INTO public.declutter_item_private (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng)
           VALUES ('${E}', '${S1}', 2000, '  101 OAK St, Lafayette ', 30.2241, -92.0198)`);
const r8 = await asUser(S1, `SELECT public.declutter_set_listing_price('${F}', 3000, 1000) AS p`);
ok(Array.isArray(r8) && (await row(F))?.a?.trim().toLowerCase() === "101 oak st, lafayette",
  `DEC-361 one address at the spot (written twice) is still used (got ${JSON.stringify(r8)})`);

// 9. DEC-361 review: two DIFFERENT addresses at this spot (home and work): it can't know which, so it says so.
const G = "bbbbbbbb-0000-0000-0000-000000000010"; // S1, row, same spot, another address
const H = "bbbbbbbb-0000-0000-0000-000000000011"; // S1, no row, same spot
await db.exec(`INSERT INTO public.declutter_items (id, seller_id, area_lat, area_lng) VALUES ('${G}', '${S1}', 30.22, -92.02), ('${H}', '${S1}', 30.22, -92.02);
         INSERT INTO public.declutter_item_private (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng)
           VALUES ('${G}', '${S1}', 2000, '450 Johnston St, Lafayette', 30.2189, -92.0233)`);
const r9 = await asUser(S1, `SELECT public.declutter_set_listing_price('${H}', 3000, 1000)`);
ok(!Array.isArray(r9) && /listing_no_pickup_spot/.test(r9.error), `DEC-361 two different addresses at the spot says so (got ${JSON.stringify(r9)})`);
ok((await row(H)) === null, "...and no row is made, so no buyer is sent to a guessed address");
const h9 = (await q(`SELECT current_price_cents AS c FROM public.declutter_items WHERE id = '${H}'`))[0];
ok(Number(h9?.c) === 4000, `...and the price is unchanged (got ${JSON.stringify(h9)})`);

const acl = (await q(`SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'declutter_set_listing_price'`))[0];
ok(!/(^|[{,])anon=X\//.test(acl?.acl ?? "") && /authenticated=X\//.test(acl?.acl ?? ""), `grants as before (${acl?.acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
