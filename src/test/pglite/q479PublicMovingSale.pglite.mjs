#!/usr/bin/env node
/**
 * PGlite proof for 20261211060000_q4_79_declutter_public_moving_sale.sql (fix queue 12-03 Q4-79, DEC-311):
 * a guest reads a seller's moving sale by the profile handle.
 *
 *   node src/test/pglite/q479PublicMovingSale.pglite.mjs                     # applied 3x: ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q479PublicMovingSale.pglite.mjs  # RED: the function does not exist
 *
 * Stubbed, said so: public_profile_by_handle (its own proofs) answers {handle} for a known handle and the old handle
 * moves to the current one; declutter_seller_out answers false; declutter_open_to_guests is the real one's rule
 * (declutter switch = everyone). Tables carry only the columns the function reads.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261211060000_q4_79_declutter_public_moving_sale.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const SELLER = "77777777-0000-0000-0000-000000000001";
const OTHER = "77777777-0000-0000-0000-000000000002";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.feature_switches (key text PRIMARY KEY, audience text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, handle text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, status text, title text,
  current_price_cents int, area_label text, category text, in_moving_sale boolean DEFAULT false, seller_hidden boolean DEFAULT false,
  is_seed boolean DEFAULT false, live_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, move_out_on date, sale_name text, sale_starts_on date,
  pickup_address text, updated_at timestamptz DEFAULT now());
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.feature_switches WHERE key = 'declutter' AND audience = 'everyone') $$;
CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.public_profile_by_handle(p_handle text) RETURNS jsonb LANGUAGE sql AS
  $$ SELECT jsonb_build_object('handle', handle) FROM public.profiles WHERE handle = CASE WHEN p_handle = 'old-eli' THEN 'eli-b' ELSE p_handle END $$;
INSERT INTO public.profiles VALUES ('${SELLER}', 'eli-b'), ('${OTHER}', 'no-sale');
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone'), ('declutter_moving_out', 'everyone');
`);
const item = async (title, extra = "") => {
  const r = await db.query(`INSERT INTO public.declutter_items (seller_id, status, title, current_price_cents, area_label, category, in_moving_sale ${extra ? ", " + extra.split("=")[0] : ""})
    VALUES ('${SELLER}', 'live', '${title}', 2500, 'Lafayette', 'furniture', true ${extra ? ", " + extra.split("=")[1] : ""}) RETURNING id`);
  return r.rows[0].id;
};
const priv = (id, date, name = "null") => db.exec(`INSERT INTO public.declutter_item_private (item_id, move_out_on, sale_name, pickup_address) VALUES ('${id}', '${date}', ${name}, '12 Secret St')`);
const future = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
const past = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);

const a = await item("Couch"); await priv(a, future, "'Eli moving sale'");
const hidden = await item("Hidden lamp", "seller_hidden=true"); await priv(hidden, future);
const seed = await item("Seed chair", "is_seed=true"); await priv(seed, future);
const sold = await item("Sold desk"); await priv(sold, future);
await db.exec(`UPDATE public.declutter_items SET status = 'sold' WHERE title = 'Sold desk'`);

for (let pass = 1; pass <= 3; pass++) {
  if (!skip) await db.exec(readFileSync(MIG, "utf8"));
}
const call = async (h) => {
  await db.exec("SET ROLE anon");
  try { const r = await db.query(`SELECT public.declutter_public_moving_sale($1) AS v`, [h]); return r.rows[0].v; }
  catch (e) { return { error: String(e.message) }; }
  finally { await db.exec("RESET ROLE"); }
};
const sale = await call("eli-b");
check(sale && !sale.error && sale.sale_name === "Eli moving sale" && sale.move_out_on === future, "a guest gets the sale name and move-out date by handle");
check(sale && Array.isArray(sale.items) && sale.items.length === 1 && sale.items[0].title === "Couch", "only live items in the sale: no hidden, test or sold item");
check(sale && !JSON.stringify(sale).includes("Secret") && !JSON.stringify(sale).includes(SELLER), "no address and no seller id in the answer");
const viaOld = await call("old-eli");
check(viaOld && viaOld.items?.length === 1, "an old handle that moved still finds the sale");
check((await call("no-sale")) === null, "a member with no sale: null");
check((await call("nobody")) === null, "no such handle: null");
check((await call("  ")) === null && (await call(null)) === null, "a blank or null handle: null");
await db.exec(`UPDATE public.declutter_item_private SET move_out_on = '${past}'`);
check((await call("eli-b")) === null, "once the move-out date has passed: null");
await db.exec(`UPDATE public.declutter_item_private SET move_out_on = '${future}'`);
await db.exec(`UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter_moving_out'`);
check((await call("eli-b")) === null, "declutter_moving_out not open to everyone: null");
await db.exec(`UPDATE public.feature_switches SET audience = 'everyone' WHERE key = 'declutter_moving_out'; UPDATE public.feature_switches SET audience = 'testers' WHERE key = 'declutter'`);
check((await call("eli-b")) === null, "declutter not open to guests: null");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
