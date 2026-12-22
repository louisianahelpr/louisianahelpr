#!/usr/bin/env node
/**
 * PGlite proof for 20261221205003_order_move_helpr_booked (FTU-0986): the seller, and only the seller, learns that a
 * Helpr is hired to move the item from their place.
 *
 *   node src/test/pglite/orderMoveHelprBooked.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/orderMoveHelprBooked.pglite.mjs    # before: must FAIL
 *   MUTANT=<seller|moving|hired|cancelled> node ...                            # a planted defect: must FAIL
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
let mig = readFileSync(fileURLToPath(new URL("../../../supabase/migrations/20261221205003_order_move_helpr_booked.sql", import.meta.url)), "utf8");
const MUTANTS = {
  seller: "       AND o.seller_id = (SELECT auth.uid())\n",
  moving: "       AND j.category::text = 'moving'\n",
  hired: "       AND j.helper_id IS NOT NULL\n",
  cancelled: "       AND j.status::text <> 'cancelled'\n",
};
if (process.env.MUTANT) {
  const m = MUTANTS[process.env.MUTANT];
  if (!m || !mig.includes(m)) throw new Error("mutant did not apply");
  mig = mig.replace(m, "");
}
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const BUYER = id(1), SELLER = id(2), HELPR = id(3);
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create type job_status as enum ('open', 'accepted', 'completed', 'cancelled');
  create type job_category as enum ('moving', 'assembly');
  create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, status job_status, category job_category);
  create table public.declutter_orders (id uuid primary key, buyer_id uuid, seller_id uuid);
  create table public.declutter_order_jobs (job_id uuid primary key, order_id uuid);
  insert into public.jobs values
    ('${id(11)}', '${BUYER}', '${HELPR}', 'accepted', 'moving'), ('${id(12)}', '${BUYER}', null, 'open', 'moving'),
    ('${id(13)}', '${BUYER}', '${HELPR}', 'cancelled', 'moving'), ('${id(14)}', '${BUYER}', '${HELPR}', 'accepted', 'assembly');
  insert into public.declutter_orders select ('00000000-0000-4000-8000-0000000000' || n)::uuid, '${BUYER}', '${SELLER}' from generate_series(21, 25) n;
  insert into public.declutter_order_jobs values ('${id(11)}', '${id(21)}'), ('${id(12)}', '${id(22)}'), ('${id(13)}', '${id(23)}'), ('${id(14)}', '${id(24)}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);
const ask = async (who, order, role = "authenticated") => {
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${who ?? ""}', false); set role ${role};`);
    return (await db.query(`select public.declutter_order_move_helpr_booked('${order}') as v`)).rows[0].v;
  } catch (e) { return `error: ${e.message}`; } finally { await db.exec("reset role"); }
};
check((await ask(SELLER, id(21))) === true, "seller, moving job with a Helpr hired: true");
check((await ask(SELLER, id(22))) === false, "nobody hired yet: false");
check((await ask(SELLER, id(23))) === false, "cancelled job: false");
check((await ask(SELLER, id(24))) === false, "assembly job (the buyer's home): false");
check((await ask(SELLER, id(25))) === false, "no linked job: false");
check((await ask(BUYER, id(21))) === false && (await ask(HELPR, id(21))) === false, "buyer and Helpr: false");
check((await ask(null, id(21))) === false, "no uid: false");
check(/permission denied/.test(String(await ask(SELLER, id(21), "anon"))), "anon cannot call it");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
