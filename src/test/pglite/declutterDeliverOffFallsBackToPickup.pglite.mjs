#!/usr/bin/env node
/**
 * PGlite proof for 20261203190109_declutter_deliver_off_falls_back_to_pickup (DEC-208, audit 12-03).
 *
 *   node src/test/pglite/declutterDeliverOffFallsBackToPickup.pglite.mjs                     # after: 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterDeliverOffFallsBackToPickup.pglite.mjs  # RED: 20261031183416 only
 *
 * World: declutter_items with the columns touched, its real ways guard (declutter_items_handovers_guard, the newest
 * CREATE before this file, as a BEFORE UPDATE trigger), declutter_seller_defaults and declutter_porch_places (seller_id
 * only). Stubbed, and said so: require_feature (no-op), is_caller_banned (false), declutter_assert_member (the GUC
 * test.uid). Not read against prod. [fix] checks FAIL on skip; [keep] pass in both.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261203190109_declutter_deliver_off_falls_back_to_pickup.sql";
const MODE = process.env.NEW_MIGRATION ?? "";

/** The newest CREATE of `name` in a migration before `before` (any dollar-quote tag). */
function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    const end = src.indexOf(tag, open + tag.length) + tag.length;
    // Keep the REVOKE / GRANT lines that follow the body.
    const tail = src.slice(end).split("\n").slice(0, 4).filter((l) => /^(REVOKE|GRANT) /.test(l.trim())).join("\n");
    return { file: FILES[i], sql: `${src.slice(start, end)};\n${tail}` };
  }
  throw new Error(`${name}: no definition before ${before}`);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const SELLER = "33333333-3333-3333-3333-333333333333"; // has a saved pickup place
const BARE = "44444444-4444-4444-4444-444444444444"; // no pickup place
const id = (n) => `c0000000-0000-0000-0000-00000000000${n}`;

const db = new PGlite();
const guard = newest("declutter_items_handovers_guard");
const before = newest("declutter_stop_my_seller_delivery");
await db.exec(`
  CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, handovers text[], porch_ok boolean,
    updated_at timestamptz);
  CREATE TABLE public.declutter_seller_defaults (member_id uuid PRIMARY KEY, handovers text[] NOT NULL
    CHECK (cardinality(handovers) BETWEEN 1 AND 4), updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL);
  INSERT INTO public.declutter_porch_places (seller_id) VALUES ('${SELLER}');
  INSERT INTO public.declutter_seller_defaults (member_id, handovers) VALUES
    ('${SELLER}', ARRAY['seller_delivery']), ('${BARE}', ARRAY['seller_delivery']);
  CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.declutter_assert_member(boolean) RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
  ${guard.sql}
  CREATE TRIGGER declutter_items_handovers_guard BEFORE UPDATE ON public.declutter_items
    FOR EACH ROW EXECUTE FUNCTION public.declutter_items_handovers_guard();
  INSERT INTO public.declutter_items VALUES
    ('${id(1)}', '${SELLER}', 'live', ARRAY['porch','seller_delivery'], true,  now()),
    ('${id(2)}', '${SELLER}', 'live', ARRAY['seller_delivery'],         false, now()),
    ('${id(3)}', '${BARE}',   'live', ARRAY['seller_delivery'],         false, now()),
    ('${id(4)}', '${BARE}',   'live', ARRAY['seller_delivery'],         true,  now()),
    ('${id(5)}', '${BARE}',   'live', ARRAY['meetup','seller_delivery'], false, now()),
    ('${id(6)}', '${SELLER}', 'live', ARRAY['seller_delivery'],         true,  now());
  ${before.sql}
`);
console.log(`guard: ${guard.file}; before: ${before.file}`);
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8"));
console.log(MODE === "skip" ? `skip: ${before.file} only` : `after: ${THIS}, applied 3x`);

const ways = async (n) => (await db.query(`SELECT handovers FROM public.declutter_items WHERE id = '${id(n)}'`)).rows[0].handovers.join(",");
const def = async (m) => (await db.query(`SELECT handovers FROM public.declutter_seller_defaults WHERE member_id = '${m}'`)).rows[0].handovers.join(",");

await db.exec(`SET test.uid = '${SELLER}'`);
const n1 = (await db.query("SELECT public.declutter_stop_my_seller_delivery() AS n")).rows[0].n;
check(n1 === 3, `[keep] it changes the caller's 3 live listings with I'll deliver (got ${n1})`);
check(await ways(1) === "porch", "[keep] porch + I'll deliver keeps porch only");
check(await ways(2) === "pickup_home", `[fix] only-I'll-deliver listing with porch switched off, seller has a saved pickup place: pickup at home, not porch (checkout refuses it: porch_unavailable) and never Helpr-only (got ${await ways(2)})`);
check(await ways(6) === "porch", `[fix] only-I'll-deliver listing with porch on, seller has a saved pickup place: porch pickup (got ${await ways(6)})`);
check(await def(SELLER) === "porch", `[keep] that seller's saved default becomes porch (got ${await def(SELLER)})`);

await db.exec(`SET test.uid = '${BARE}'`);
const n2 = (await db.query("SELECT public.declutter_stop_my_seller_delivery() AS n")).rows[0].n;
check(n2 === 3, `[keep] the second seller's 3 listings change (got ${n2})`);
check(await ways(3) === "pickup_home", `[fix] no place, porch off: pickup at the seller's home (got ${await ways(3)})`);
check(await ways(4) === "porch", `[fix] no place, porch switched on: porch pickup (got ${await ways(4)})`);
check(await ways(5) === "meetup", "[keep] a listing with another way left keeps that way");
check(await def(BARE) === "pickup_home", `[fix] the saved default uses the same fallback as the listings: pickup at home (got ${await def(BARE)})`);
const anyDelivery = (await db.query("SELECT count(*)::int AS c FROM public.declutter_items WHERE handovers = ARRAY['delivery']")).rows[0].c;
check(anyDelivery === 0, `[fix] no listing is left Helpr-delivery-only (got ${anyDelivery})`);

const acl = (await db.query("SELECT has_function_privilege('anon', 'public.declutter_stop_my_seller_delivery()', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.declutter_stop_my_seller_delivery()', 'EXECUTE') AS u")).rows[0];
check(acl.a === false && acl.u === true, "[keep] anon cannot run it; a signed-in member can");

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
