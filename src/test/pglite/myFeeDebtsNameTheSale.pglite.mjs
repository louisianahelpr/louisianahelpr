#!/usr/bin/env node
/**
 * PGlite proof for 20261211220100_q5_23_my_fee_debts_name_the_sale (DEC-299): declutter_my_fee_debts() returns only the
 * caller's open debts, a refund debt with the named items of its order, a shipping debt with no items.
 *   node src/test/pglite/myFeeDebtsNameTheSale.pglite.mjs                       # AFTER
 *   NEW_MIGRATION=skip node src/test/pglite/myFeeDebtsNameTheSale.pglite.mjs    # RED: function absent
 */
import { readFileSync } from "node:fs";
import os from "node:os";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261211220100_q5_23_my_fee_debts_name_the_sale.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const id = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, order_id uuid);
CREATE TABLE public.declutter_seller_fee_debts (id uuid PRIMARY KEY, seller_id uuid, refund_id uuid, source_kind text, remaining_cents integer, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql AS $$ SELECT '"Blue lamp"' $$;
INSERT INTO public.declutter_refunds VALUES ('${id(1)}', '${id(9)}');
INSERT INTO public.declutter_seller_fee_debts (id, seller_id, refund_id, source_kind, remaining_cents) VALUES
 ('${id(11)}', '${id(100)}', '${id(1)}', 'refund_card_fee', 150),
 ('${id(12)}', '${id(100)}', NULL, 'ship_label', 400),
 ('${id(13)}', '${id(100)}', NULL, 'ship_label', 0),
 ('${id(14)}', '${id(200)}', NULL, 'ship_label', 999);
`);
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));
let rows = [];
try {
  await db.exec(`SET request.uid = '${id(100)}'`);
  rows = (await db.query("SELECT * FROM public.declutter_my_fee_debts()")).rows;
} catch { rows = []; }
check("only the caller's open debts come back", rows.length === 2 && !rows.some((r) => r.id === id(14) || r.id === id(13)), String(rows.length));
check("a refund debt carries the named items of its order", rows.find((r) => r.id === id(11))?.items === '"Blue lamp"');
check("a shipping debt carries its kind and no items", rows.find((r) => r.id === id(12))?.source_kind === "ship_label" && rows.find((r) => r.id === id(12))?.items === null);
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
