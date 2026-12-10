#!/usr/bin/env node
/**
 * PGlite proof for 20261210180000_declutter_job_origin (fix queue 12-03, Q4-49, DEC-534):
 *   declutter_job_origin(job) tells the job's poster and its hired Helpr which Declutter listings a haul-away job takes,
 *   or which purchase a setup job is for; the order id goes to the buyer only and item ids to the poster only; a
 *   stranger, a signed-out caller, a job with no link and a NULL argument all get NULL; anon cannot call it.
 *
 *   node src/test/pglite/declutterJobOriginQ449.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterJobOriginQ449.pglite.mjs # RED: no function before it
 *
 * pglite is loaded from ~/.lh-pglite (PGLITE_DIR). The function is run as role authenticated with a jwt sub set.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261210180000_declutter_job_origin.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running without the new function (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = id(1), BUYER = id(2), HELPR = id(3), STRANGER = id(4);
const ITEM_A = id(11), ITEM_B = id(12), ITEM_C = id(13);
const HJOB = id(21), SJOB = id(22), PLAIN = id(23);
const ORDER = id(31);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated, anon;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_haul_aways (item_id uuid PRIMARY KEY, job_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE TABLE public.declutter_order_jobs (job_id uuid PRIMARY KEY, order_id uuid, purpose text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid);
INSERT INTO public.jobs VALUES ('${HJOB}', '${SELLER}', '${HELPR}'), ('${SJOB}', '${BUYER}', '${HELPR}'), ('${PLAIN}', '${BUYER}', '${HELPR}');
INSERT INTO public.declutter_items VALUES ('${ITEM_A}', 'Oak dresser'), ('${ITEM_B}', 'Box fan'), ('${ITEM_C}', 'Glass desk');
INSERT INTO public.declutter_haul_aways VALUES ('${ITEM_A}', '${HJOB}'), ('${ITEM_B}', '${HJOB}');
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}');
INSERT INTO public.declutter_order_jobs VALUES ('${SJOB}', '${ORDER}', 'setup');
INSERT INTO public.declutter_cart_items (item_id, order_id) VALUES ('${ITEM_C}', '${ORDER}');
`);
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

async function origin(uid, job, role = "authenticated") {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  await db.exec(`SET ROLE ${role}`);
  try {
    const r = await db.query(job === null ? "SELECT public.declutter_job_origin(NULL) AS o" : "SELECT public.declutter_job_origin($1::uuid) AS o", job === null ? [] : [job]);
    return { ok: true, o: r.rows[0].o };
  } catch (e) {
    return { ok: false, err: String(e.message ?? e) };
  } finally {
    await db.exec("RESET ROLE");
  }
}

const sellerHaul = await origin(SELLER, HJOB);
check("seller (poster) sees the haul-away listings with their ids",
  sellerHaul.ok && sellerHaul.o?.kind === "haul_away" && sellerHaul.o.items.length === 2
    && sellerHaul.o.items[0].title === "Box fan" && sellerHaul.o.items[0].id === ITEM_B && sellerHaul.o.order_id === null,
  JSON.stringify(sellerHaul));
const helprHaul = await origin(HELPR, HJOB);
check("hired Helpr sees the haul-away titles, no item ids",
  helprHaul.ok && helprHaul.o?.kind === "haul_away" && helprHaul.o.items.every((i) => i.id === null) && helprHaul.o.items.length === 2,
  JSON.stringify(helprHaul));
const buyerSetup = await origin(BUYER, SJOB);
check("buyer (poster) of a setup job gets the order id and the item",
  buyerSetup.ok && buyerSetup.o?.kind === "setup" && buyerSetup.o.order_id === ORDER && buyerSetup.o.items[0]?.title === "Glass desk" && buyerSetup.o.items[0]?.id === ITEM_C,
  JSON.stringify(buyerSetup));
const helprSetup = await origin(HELPR, SJOB);
check("hired Helpr of a setup job gets the titles, never the buyer's order id",
  helprSetup.ok && helprSetup.o?.kind === "setup" && helprSetup.o.order_id === null && helprSetup.o.items[0]?.id === null,
  JSON.stringify(helprSetup));
const stranger = await origin(STRANGER, HJOB);
check("a stranger gets NULL", stranger.ok && stranger.o === null, JSON.stringify(stranger));
const signedOut = await origin(null, HJOB);
check("no signed-in caller gets NULL", signedOut.ok && signedOut.o === null, JSON.stringify(signedOut));
const plain = await origin(BUYER, PLAIN);
check("a job with no Declutter link gets NULL", plain.ok && plain.o === null, JSON.stringify(plain));
const nul = await origin(BUYER, null);
check("a NULL job id gets NULL", nul.ok && nul.o === null, JSON.stringify(nul));
const anon = await origin(SELLER, HJOB, "anon");
check("anon cannot call it", !anon.ok && /permission denied/i.test(anon.err), JSON.stringify(anon));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
