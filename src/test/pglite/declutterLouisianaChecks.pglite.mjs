#!/usr/bin/env node
/**
 * PGlite proof for 20261212040000_declutter_louisiana_checks_us_ship_only (FTUD-4, FTUD-12, FTUD-28 and the
 * declutter_us_ship_only_sellers switch). The functions it restates are loaded from their newest definitions before it,
 * then the migration is applied 3 times. Every check RUNS the SQL.
 *
 *   node src/test/pglite/declutterLouisianaChecks.pglite.mjs                    # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterLouisianaChecks.pglite.mjs # RED: Texas posts, Dallas drop-off kept
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const url = (f) => new URL(`../../../supabase/migrations/${f}`, import.meta.url);
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261212040000_declutter_louisiana_checks_us_ship_only.sql"), "utf8");
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], bodyStart) + tag[1].length)};`;
}
const [BUYER, SELLER, OTHER] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE TABLE auth.me (id uuid);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM auth.me LIMIT 1 $$;
  CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text, description text);
  CREATE TABLE public.switch_on (key text, user_id uuid);
  CREATE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql AS
    $$ SELECT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = p_key AND (s.audience = 'everyone'
       OR (s.audience = 'testers' AND EXISTS (SELECT 1 FROM public.switch_on o WHERE o.key = p_key AND o.user_id = p_user_id)))) $$;
  CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT auth.uid() $$;
  CREATE TABLE public.declutter_items (id integer PRIMARY KEY, seller_id uuid, status text, handovers text[], porch_ok boolean DEFAULT true,
    price_cents integer DEFAULT 1000, ship_preset text, updated_at timestamptz);
  CREATE TABLE public.declutter_item_private (item_id integer PRIMARY KEY, pickup_address text, pickup_lat numeric, pickup_lng numeric);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id integer, price_cents integer DEFAULT 1000);
  CREATE TABLE public.declutter_porch_places (id serial PRIMARY KEY, seller_id uuid, address text, lat numeric, lng numeric);
  CREATE TABLE public.declutter_delivery_dropoffs (buyer_id uuid, seller_id uuid, address text, area_label text, lat numeric, lng numeric,
    geocoded_at timestamptz, PRIMARY KEY (buyer_id, seller_id));
  CREATE TABLE public.declutter_seller_defaults (member_id uuid PRIMARY KEY, handovers text[], updated_at timestamptz);
  ${cutFn("20261030045905_declutter_helpr_delivery_always.sql", "declutter_handover_refused")}
  ${cutFn("20261103072510_declutter_checkout_reach_not_found_is_404.sql", "declutter_set_delivery_dropoff")}
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);
else await db.exec("ALTER TABLE public.declutter_items ADD COLUMN ship_only boolean NOT NULL DEFAULT false");

let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` (got ${JSON.stringify(got)})`}`); if (!ok) failed++; };
const err = async (q, p) => { try { await db.query(q, p); return null; } catch (e) { return e.message; } };
const val = async (q, p) => Object.values((await db.query(q, p)).rows[0])[0];

// 1. The outline and the address words (the same cases as src/test/declutterLouisianaChecks.test.ts).
if (!skip) {
  const places = [
    ["Baton Rouge", 30.45, -91.15, "1 Main St, Baton Rouge, LA 70801", true], ["New Orleans", 29.95, -90.07, null, true],
    ["Shreveport", 32.52, -93.75, null, true], ["Lake Charles", 30.23, -93.22, null, true], ["Monroe", 32.51, -92.12, null, true],
    ["Slidell", 30.28, -89.78, null, true], ["Lake Providence", 32.80, -91.18, null, true], ["Vinton", 30.19, -93.58, null, true],
    ["Dallas", 32.78, -96.80, null, false], ["Houston", 29.76, -95.37, null, false], ["Jackson MS", 32.30, -90.18, null, false],
    ["Gulfport", 30.37, -89.09, null, false], ["Beaumont", 30.08, -94.10, null, false], ["Little Rock", 34.75, -92.29, null, false],
    ["McComb MS", 31.24, -90.45, null, false], ["Texas ZIP, LA point", 30.45, -91.15, "9 Elm St, Dallas, TX 75201", false],
    ["MS words only", null, null, "9 Elm St, Jackson, MS", false], ["no clue", null, null, "somewhere", true],
    ["LA ZIP with USA", null, null, "2 Oak Ave, Monroe, LA 71201, USA", true],
  ];
  for (const [name, lat, lng, addr, want] of places) {
    check(`in_louisiana ${name} = ${want}`, (await val("SELECT public.declutter_in_louisiana($1, $2, $3)", [lat, lng, addr])) === want);
  }
}

// 2. A pickup place in Texas is refused when saved; one in Louisiana is kept.
check("pickup place in Texas refused", /pickup_address_not_in_louisiana/.test(await err(
  "INSERT INTO public.declutter_porch_places (seller_id, address, lat, lng) VALUES ($1, '9 Elm St, Dallas, TX 75201', 32.78, -96.80)", [SELLER]) ?? ""));
check("pickup place in Baton Rouge kept", (await err(
  "INSERT INTO public.declutter_porch_places (seller_id, address, lat, lng) VALUES ($1, '1 Main St, Baton Rouge, LA 70801', 30.45, -91.15)", [SELLER])) === null);

// 3. Posting.
await db.exec(`INSERT INTO public.declutter_items (id, seller_id, status, handovers) VALUES (1, '${SELLER}', 'draft', '{porch}'),
  (2, '${SELLER}', 'draft', '{porch}'), (3, '${SELLER}', 'draft', '{porch}'), (4, '${SELLER}', 'draft', '{porch}');
  INSERT INTO public.declutter_item_private VALUES (1, '1 Main St, Baton Rouge, LA 70801', 30.45, -91.15),
  (2, '9 Elm St, Dallas, TX 75201', 32.78, -96.80), (3, '9 Elm St, Dallas, TX 75201', 32.78, -96.80), (4, '9 Elm St, Dallas, TX 75201', 32.78, -96.80);`);
check("Louisiana item posts", (await err("UPDATE public.declutter_items SET status = 'live' WHERE id = 1")) === null);
check("Texas item refused, switch off", /pickup_address_not_in_louisiana/.test(await err("UPDATE public.declutter_items SET status = 'live' WHERE id = 2") ?? ""));
await db.exec(`INSERT INTO public.feature_switches VALUES ('declutter_us_ship_only_sellers', 'testers', '') ON CONFLICT (key) DO UPDATE SET audience = 'testers';
  INSERT INTO public.switch_on VALUES ('declutter_us_ship_only_sellers', '${SELLER}');`);
check("Texas item, switch on, no box: ship_only_outside_louisiana",
  /ship_only_outside_louisiana/.test(await err("UPDATE public.declutter_items SET status = 'live' WHERE id = 3") ?? ""));
await db.exec("UPDATE public.declutter_items SET ship_preset = 'small_box' WHERE id IN (3, 4)");
check("Texas item, switch on, box: posts ship only", (await err("UPDATE public.declutter_items SET status = 'live' WHERE id = 3")) === null
  && (await val("SELECT ship_only FROM public.declutter_items WHERE id = 3")) === true);
check("a ship-only listing keeps its box", /ship_only_needs_box/.test(await err("UPDATE public.declutter_items SET ship_preset = NULL WHERE id = 3") ?? ""));
await db.exec(`DELETE FROM public.switch_on`);
check("switch off again: a Texas draft is refused", /pickup_address_not_in_louisiana/.test(await err("UPDATE public.declutter_items SET status = 'pending_review' WHERE id = 4") ?? ""));

// 5. Checkout: a ship-only line refuses porch, meetup and Helpr delivery; a Louisiana line is as before.
const line = async (item) => val("INSERT INTO public.declutter_cart_items (item_id) VALUES ($1) RETURNING id", [item]);
const la = await line(1);
const tx = await line(3);
check("Louisiana line: porch allowed", (await val("SELECT public.declutter_handover_refused(ARRAY[$1]::uuid[], 'porch')", [la])) === false);
check("Louisiana line: Helpr delivery allowed", (await val("SELECT public.declutter_handover_refused(ARRAY[$1]::uuid[], 'delivery')", [la])) === false);
for (const w of ["porch", "meetup", "delivery", "seller_delivery"]) {
  check(`ship-only line: ${w} refused`, (await val("SELECT public.declutter_handover_refused(ARRAY[$1]::uuid[], $2)", [tx, w])) === true);
}

// 6. Drop-offs.
check("Dallas drop-off refused", /delivery_outside_louisiana/.test(await err(
  "SELECT public.declutter_set_delivery_dropoff($1, $2, '9 Elm St, Dallas, TX 75201', 'Dallas', 32.78, -96.80)", [BUYER, SELLER]) ?? ""));
check("Baton Rouge drop-off kept", (await err(
  "SELECT public.declutter_set_delivery_dropoff($1, $2, '1 Main St, Baton Rouge, LA 70801', 'Baton Rouge', 30.45, -91.15)", [BUYER, SELLER])) === null);

// 7. Stopping "I'll deliver" with the seller's choice.
if (!skip) {
  await db.exec(`INSERT INTO auth.me VALUES ('${OTHER}');
    INSERT INTO public.declutter_items (id, seller_id, status, handovers) VALUES (10, '${OTHER}', 'live', '{seller_delivery}'),
      (11, '${OTHER}', 'live', '{seller_delivery,porch}'), (12, '${OTHER}', 'live', '{seller_delivery}');
    INSERT INTO public.declutter_item_private VALUES (10, 'a, Baton Rouge, LA 70801', 30.45, -91.15), (11, 'a, Baton Rouge, LA 70801', 30.45, -91.15),
      (12, 'a, Baton Rouge, LA 70801', 30.45, -91.15);
    INSERT INTO public.declutter_seller_defaults VALUES ('${OTHER}', '{seller_delivery}', now());`);
  check("bad choice refused", /invalid_choice/.test(await err("SELECT public.declutter_stop_my_seller_delivery_to('helpr')") ?? ""));
  const n = await val("SELECT public.declutter_stop_my_seller_delivery_to('meetup')");
  const ways = (await db.query("SELECT id, handovers FROM public.declutter_items WHERE id IN (10, 11) ORDER BY id")).rows.map((r) => r.handovers.join(","));
  check("meetup choice: delivery-only listing becomes meetup, the other keeps porch", n === 3 && ways[0] === "meetup" && ways[1] === "porch", { n, ways });
  check("meetup choice: the saved default too", (await val("SELECT handovers FROM public.declutter_seller_defaults")).join() === "meetup");
  const acl = (await db.query("SELECT has_function_privilege('anon', 'public.declutter_stop_my_seller_delivery_to(text)', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.declutter_stop_my_seller_delivery_to(text)', 'EXECUTE') AS u")).rows[0];
  check("anon cannot run the stop; members can", acl.a === false && acl.u === true, acl);
  check("switch ships off", (await val("SELECT audience FROM public.feature_switches WHERE key = 'declutter_us_ship_only_sellers'")) !== "everyone");
}

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
