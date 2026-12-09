#!/usr/bin/env node
/**
 * Fix queue 12-03 Q3-48 / FTU-1152 (FTU-0828): 20261207235812_declutter_porch_paid_wait_for_out.sql, run VERBATIM 3x
 * over the definition it replaces (the newest declutter_paid_next_step in the migrations before it, 20261102031000).
 *
 *   BEFORE  a porch order booked at checkout: "Pickup Sun 11/2, 3–5 PM · porch."
 *   AFTER   "Porch pickup Sun 11/2, 3–5 PM. We'll tell you when it's out. Don't go before then."; every other branch
 *           (door, meetup, delivery, ship, seller delivery, not booked) says exactly what the old body says, and the
 *           body is the old one with only the porch words changed; anon and authenticated still cannot call it.
 *
 *   node src/test/pglite/q348PorchPaidWaitForOut.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q348PorchPaidWaitForOut.pglite.mjs   # RED: the previous definition
 *
 * World: only the tables and columns this function reads. Stubbed, and said so: declutter_pickup_when returns the
 * fixed window "Sun 11/2, 3–5 PM" (its own proof is declutterBookBy.pglite.mjs).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const NEW_FILE = "20261207235812_declutter_porch_paid_wait_for_out.sql";
const RED = process.env.NEW_MIGRATION === "skip";
if (RED) console.log("NEW_MIGRATION=skip: the AFTER checks run on the previous definition (expect FAILs)");

/** The newest CREATE [OR REPLACE] FUNCTION public.<name>( in migrations sorting before `before` (any dollar tag). */
function newestBefore(name, before) {
  let found = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const re = new RegExp(String.raw`CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.${name}\s*\(`, "gi");
    let m;
    while ((m = re.exec(sql))) {
      const as = /\bAS\s+(\$\w*\$)/g;
      as.lastIndex = m.index;
      const t = as.exec(sql);
      const end = sql.indexOf(t[1], t.index + t[0].length);
      found = { file: f, sql: `${sql.slice(m.index, end + t[1].length)};` };
    }
  }
  if (!found) throw new Error(`no definition of ${name} before ${before}`);
  return found;
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `34800000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SLOT = "2026-11-02T21:00:00Z";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create table public.declutter_orders (id uuid primary key, handover text, pickup_slot_start timestamptz, book_by timestamptz);
  create table public.declutter_bookings (order_id uuid, slot_start timestamptz);
  create table public.declutter_seller_deliveries (order_id uuid, status text, slot_start timestamptz);
  create table public.declutter_order_meetups (order_id uuid, spot_name text);
  create function public.declutter_pickup_when(p uuid) returns text language sql as $$ select 'Sun 11/2, 3–5 PM' $$;
`);

// The world: one order per branch.
const ORDERS = [
  [1, "porch", SLOT, true], [2, "pickup_home", SLOT, true], [3, "meetup", SLOT, true], [4, "delivery", null, false],
  [5, "ship", null, false], [6, "seller_delivery", null, false], [7, "porch", null, false], [8, "pickup_home", null, true],
];
for (const [n, handover, slot, booked] of ORDERS) {
  await db.query(`insert into public.declutter_orders values ($1, $2, $3, '2026-11-08T18:00:00Z')`, [U(n), handover, slot]);
  if (booked) await db.query(`insert into public.declutter_bookings values ($1, $2)`, [U(n), slot ?? "2026-11-03T15:00:00Z"]);
}
await db.query(`insert into public.declutter_order_meetups values ($1, 'Library lot')`, [U(3)]);
await db.query(`insert into public.declutter_seller_deliveries values ($1, 'booked', $2)`, [U(6), SLOT]);

const old = newestBefore("declutter_paid_next_step", NEW_FILE);
check(old.file === "20261102031000_declutter_seller_delivery_book_by.sql", `the replaced definition is 20261102031000 (read ${old.file})`);
await db.exec(old.sql);
const said = async () => {
  const out = {};
  for (const [n] of ORDERS) out[n] = (await db.query(`select public.declutter_paid_next_step($1) as s`, [U(n)])).rows[0].s;
  return out;
};
const before = await said();
check(before[1] === "Pickup Sun 11/2, 3–5 PM · porch.", `BEFORE the porch line is the terse one (${before[1]})`);

if (!RED) {
  const file = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(file);
}
const after = await said();
check(after[1] === "Porch pickup Sun 11/2, 3–5 PM. We'll tell you when it's out. Don't go before then.", `AFTER the porch line says to wait (${after[1]})`);
for (const [n, handover] of ORDERS.slice(1)) {
  check(after[n] === before[n], `${handover} #${n} unchanged: ${after[n]}`);
}

// The body is the old one with only the porch branch changed.
const body = (sql) => sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim();
const live = (await db.query(`select pg_get_functiondef('public.declutter_paid_next_step(uuid)'::regprocedure) as d`)).rows[0].d;
const oldBody = body(old.sql.slice(old.sql.indexOf("$fn$") + 4, old.sql.lastIndexOf("$fn$")));
const newBody = body(live.slice(live.indexOf("$") ).replace(/^\$\w*\$/, "").replace(/\$\w*\$\s*$/, ""));
const planted = oldBody.replace(
  "WHEN 'porch' THEN 'Pickup ' || public.declutter_pickup_when(o.id) || ' · porch.'",
  "WHEN 'porch' THEN 'Porch pickup ' || public.declutter_pickup_when(o.id) || '. We''ll tell you when it''s out. Don''t go before then.'",
);
check(planted !== oldBody, "the old body has the porch branch the fix rewrites");
check(newBody === planted, "the live body is the old one with only the porch words changed");

const priv = (await db.query(`select has_function_privilege('anon', 'public.declutter_paid_next_step(uuid)', 'EXECUTE') as a,
  has_function_privilege('authenticated', 'public.declutter_paid_next_step(uuid)', 'EXECUTE') as b,
  has_function_privilege('service_role', 'public.declutter_paid_next_step(uuid)', 'EXECUTE') as c`)).rows[0];
check(!priv.a && !priv.b && priv.c, "only service_role can call it");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
