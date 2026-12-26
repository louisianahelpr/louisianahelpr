#!/usr/bin/env node
/**
 * PGlite proof for SELL-05: 20261226090232_sell05_buyer_reads_their_orders_shop.sql. A buyer reads the name and hours of the
 * shop behind their own order while the shops table itself refuses them (hidden shop), and of nobody else's.
 *
 *   node src/test/pglite/sell05OrderShopNames.pglite.mjs                    # ALL OK (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sell05OrderShopNames.pglite.mjs # RED (no such read)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const SQL = readFileSync(new URL("../../../supabase/migrations/20261226090232_sell05_buyer_reads_their_orders_shop.sql", import.meta.url), "utf8");
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2), OTHER = U(3), SHOP = U(10), O1 = U(30), O2 = U(31);
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, hidden_at timestamptz);
  CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time, closes_local time);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid);
  ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
  CREATE POLICY visible ON public.shops FOR SELECT USING (hidden_at IS NULL OR owner_id = auth.uid());
  GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
  GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;
  GRANT SELECT ON public.shops, public.shop_orders TO authenticated;
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Ruth''s Bakery', now());
  INSERT INTO public.shop_hours VALUES ('${SHOP}', 4, '09:00', '17:00'), ('${SHOP}', 1, '08:00', '12:00');
  INSERT INTO public.shop_orders VALUES ('${O1}', '${SHOP}', '${BUYER}'), ('${O2}', '${SHOP}', '${OTHER}');
`);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);
let bad = 0;
const ok = (name, pass, got) => { if (!pass) bad++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : ` got ${JSON.stringify(got)}`}`); };
async function as(uid, sql, role = "authenticated") {
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec(`SET ROLE ${role}`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: e.message }; } finally { await db.exec("RESET ROLE"); }
}
const ask = (uid, ids, role) => as(uid, `SELECT * FROM public.shops_my_order_shops(ARRAY[${ids.map((i) => `'${i}'`).join(",")}]::uuid[])`, role);
ok("the hidden shop is unreadable to its buyer (the finding)", (await as(BUYER, "SELECT name FROM public.shops")).rows?.length === 0, "a row");
const mine = await ask(BUYER, [O1, O2]);
ok("their own order names it", mine.rows?.length === 1 && mine.rows[0].order_id === O1 && mine.rows[0].shop_name === "Ruth's Bakery", mine);
ok("with its hours, in week order", JSON.stringify(mine.rows?.[0]?.hours) === JSON.stringify([
  { opens: "08:00:00", closes: "12:00:00", weekday: 1 }, { opens: "09:00:00", closes: "17:00:00", weekday: 4 }]), mine.rows?.[0]?.hours);
ok("somebody else's order gives nothing", (await ask(BUYER, [O2])).rows?.length === 0, "a row");
ok("the shop's owner is not its buyer", (await ask(OWNER, [O1])).rows?.length === 0, "a row");
ok("no caller is refused", /not_authenticated/.test((await ask(null, [O1])).err ?? ""), "answered");
ok("signed-out visitors have no grant", /permission denied/.test((await ask(null, [O1], "anon")).err ?? ""), "answered");
ok("a NULL list is empty", (await as(BUYER, "SELECT * FROM public.shops_my_order_shops(NULL)")).rows?.length === 0, "rows");
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
