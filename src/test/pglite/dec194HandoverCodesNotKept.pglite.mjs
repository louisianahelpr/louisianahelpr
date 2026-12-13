#!/usr/bin/env node
/**
 * PGlite proof for DEC-194 (Declutter deep audit 12-03): 20261213071729_dec194_handover_codes_not_kept.sql, applied 3x.
 * The two old handover-code columns are nullable, an INSERT that still draws a code (the eleven live functions'
 * shape: INSERT ... (order_id, code)) stores NULL, an UPDATE that sets one stores NULL, and old codes are blanked.
 *
 *   node src/test/pglite/dec194HandoverCodesNotKept.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec194HandoverCodesNotKept.pglite.mjs  # RED: codes are kept
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const FILE = new URL("../../../supabase/migrations/20261213071729_dec194_handover_codes_not_kept.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text NOT NULL, confirmed_by text);
  CREATE TABLE public.helpr_tasks (id serial PRIMARY KEY, title text, dropoff_code text NOT NULL);
  INSERT INTO public.declutter_handovers VALUES ('00000000-0000-4000-8000-000000000001', '1234', NULL);
  INSERT INTO public.helpr_tasks (title, dropoff_code) VALUES ('old', '9876');
`);
if (!skip) {
  const sql = readFileSync(FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const one = async (q) => (await db.query(q)).rows[0];
const H2 = "00000000-0000-4000-8000-000000000002";
check((await one(`SELECT code FROM public.declutter_handovers`)).code === null, "an old handover code is blanked");
check((await one(`SELECT dropoff_code FROM public.helpr_tasks WHERE title = 'old'`)).dropoff_code === null, "an old drop-off code is blanked");
await db.exec(`INSERT INTO public.declutter_handovers (order_id, code) VALUES ('${H2}', lpad('42', 4, '0'))`);
check((await one(`SELECT code FROM public.declutter_handovers WHERE order_id = '${H2}'`)).code === null,
  "a new handover row that still draws a code stores none");
await db.exec(`INSERT INTO public.helpr_tasks (title, dropoff_code) VALUES ('new', '5555')`);
check((await one(`SELECT dropoff_code FROM public.helpr_tasks WHERE title = 'new'`)).dropoff_code === null, "a new Helpr task stores no drop-off code");
await db.exec(`UPDATE public.declutter_handovers SET code = '7777' WHERE order_id = '${H2}'`);
check((await one(`SELECT code FROM public.declutter_handovers WHERE order_id = '${H2}'`)).code === null, "an update cannot put a code back");
const nn = (await db.query(`SELECT table_name, is_nullable FROM information_schema.columns
  WHERE (table_name, column_name) IN (('declutter_handovers','code'),('helpr_tasks','dropoff_code')) ORDER BY 1`)).rows;
check(nn.length === 2 && nn.every((r) => r.is_nullable === "YES"), "both columns are nullable", nn);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
