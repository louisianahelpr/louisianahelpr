#!/usr/bin/env node
/**
 * PGlite proof for 20261205190716_declutter_release_order_gift_without_page (DEC-125, fix queue Q4-45):
 * declutter_release_order_gift gives back a gift held on the buyer's own awaiting_payment order that has NO page, and
 * zeroes the order's gift_cents / gift_card_id. Every other row is left alone and answers false. Service role only.
 *
 *   node src/test/pglite/q4-45ReleaseOrderGift.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q4-45ReleaseOrderGift.pglite.mjs   # RED: no such function
 *   MUTANT=no_page_check node src/test/pglite/q4-45ReleaseOrderGift.pglite.mjs # RED: a page-attached order is released
 *
 * The tables are the columns the function reads (declutter_orders, gift_cards). The migration is applied 3 times
 * (replay safety). pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const MIGRATION = join(REPO, "supabase/migrations/20261205190716_declutter_release_order_gift_without_page.sql");
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

const B = "bbbbbbbb-0000-0000-0000-000000000001";
const OTHER = "bbbbbbbb-0000-0000-0000-000000000002";
const O_NOPAGE = "00000000-0000-0000-0000-0000000000a1";
const O_PAGE = "00000000-0000-0000-0000-0000000000a2";
const O_PAID = "00000000-0000-0000-0000-0000000000a3";
const O_NOGIFT = "00000000-0000-0000-0000-0000000000a4";
const G1 = "00000000-0000-0000-0000-0000000000c1";
const G2 = "00000000-0000-0000-0000-0000000000c2";
const G3 = "00000000-0000-0000-0000-0000000000c3";

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid NOT NULL, status text NOT NULL,
    stripe_checkout_session_id text, gift_cents integer NOT NULL DEFAULT 0 CHECK (gift_cents >= 0), gift_card_id uuid);
  CREATE TABLE public.gift_cards (id uuid PRIMARY KEY, status text NOT NULL, declutter_order_id uuid, amount numeric NOT NULL);
  INSERT INTO public.declutter_orders VALUES
    ('${O_NOPAGE}', '${B}', 'awaiting_payment', NULL, 2500, '${G1}'),
    ('${O_PAGE}',   '${B}', 'awaiting_payment', 'cs_test_rest', 2500, '${G2}'),
    ('${O_PAID}',   '${B}', 'paid', NULL, 2500, '${G3}'),
    ('${O_NOGIFT}', '${B}', 'awaiting_payment', NULL, 0, NULL);
  INSERT INTO public.gift_cards VALUES
    ('${G1}', 'reserved', '${O_NOPAGE}', 25), ('${G2}', 'reserved', '${O_PAGE}', 25), ('${G3}', 'redeemed', '${O_PAID}', 25);
`);
let sql = process.env.NEW_MIGRATION === "skip" ? "" : readFileSync(MIGRATION, "utf8");
if (process.env.MUTANT === "no_page_check") sql = sql.replace("AND stripe_checkout_session_id IS NULL AND gift_cents > 0", "AND gift_cents > 0");
if (process.env.MUTANT && !sql.includes("p_order_id")) throw new Error("mutant did not apply");
for (let i = 0; i < 3; i++) if (sql) await db.exec(sql);

let pass = 0;
let fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const q = async (s) => { try { return (await db.query(s)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
async function as(role, s) {
  try { await db.exec(`SET ROLE ${role};`); return (await db.query(s)).rows; }
  catch (e) { return { error: String(e.message ?? e) }; }
  finally { await db.exec("RESET ROLE;"); }
}
const release = async (order, buyer) => {
  const r = await as("service_role", `SELECT public.declutter_release_order_gift(${order}, ${buyer}) AS r`);
  return Array.isArray(r) ? r[0]?.r : r;
};
const order = async (id) => (await q(`SELECT gift_cents, gift_card_id, status FROM public.declutter_orders WHERE id='${id}'`))[0] ?? {};
const gift = async (id) => (await q(`SELECT status, declutter_order_id, amount FROM public.gift_cards WHERE id='${id}'`))[0] ?? {};

ok(await release(`'${O_NOPAGE}'`, `'${OTHER}'`) === false, "DEC-125 another buyer cannot release the gift (false)");
ok((await gift(G1)).status === "reserved", "DEC-125 ...and the gift stays set aside");
ok(await release(`'${O_PAGE}'`, `'${B}'`) === false, "DEC-125 an order with a page attached is left alone (false)");
ok((await gift(G2)).status === "reserved" && (await order(O_PAGE)).gift_cents === 2500, "DEC-125 ...its gift and gift_cents are unchanged");
ok(await release(`'${O_PAID}'`, `'${B}'`) === false, "DEC-125 a paid order is left alone (false)");
ok((await gift(G3)).status === "redeemed", "DEC-125 ...its gift stays redeemed");
ok(await release(`'${O_NOGIFT}'`, `'${B}'`) === false, "DEC-125 an order with no gift answers false");
ok(await release("NULL", `'${B}'`) === false, "null-arg: a NULL order answers false");
ok(await release(`'${O_NOPAGE}'`, "NULL") === false, "null-arg: a NULL buyer answers false");
ok(await release(`'${O_NOPAGE}'`, `'${B}'`) === true, "DEC-125 the buyer's no-page order with a gift held is released (true)");
const g1 = await gift(G1);
ok(g1.status === "sent" && g1.declutter_order_id === null && Number(g1.amount) === 25, "DEC-125 the gift is back to 'sent' at its amount, off the order");
const o1 = await order(O_NOPAGE);
ok(o1.gift_cents === 0 && o1.gift_card_id === null && o1.status === "awaiting_payment", "DEC-125 the order holds no gift and is still awaiting payment");
ok(await release(`'${O_NOPAGE}'`, `'${B}'`) === false, "DEC-125 a second release answers false (nothing left to give back)");
const denied = await as("authenticated", `SELECT public.declutter_release_order_gift('${O_PAGE}', '${B}')`);
ok(!Array.isArray(denied) && /permission denied/.test(denied.error), "authz: a member cannot call it");
const anon = await as("anon", `SELECT public.declutter_release_order_gift('${O_PAGE}', '${B}')`);
ok(!Array.isArray(anon) && /permission denied/.test(anon.error), "authz: anon cannot call it");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
