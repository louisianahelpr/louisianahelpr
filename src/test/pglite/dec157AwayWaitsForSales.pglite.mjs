#!/usr/bin/env node
/**
 * PGlite proof for 20261215205013_dec157_away_waits_for_sales.sql (Declutter deep audit 12-03, DEC-157; owner pick
 * Q5 A, 12-15, with B's protections as a backstop).
 *
 *   node src/test/pglite/dec157AwayWaitsForSales.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/dec157AwayWaitsForSales.pglite.mjs  # RED: the old go_away and slot check
 *
 * Before it, the stub world holds the OLD declutter_go_away and declutter_order_slot_in_windows verbatim from the
 * migrations that last defined them. Real bodies after it: the migration's two functions. Stubbed: the feature and ban
 * checks, Pause, porch days and the seller's own windows (every day, 9 AM to 5 PM).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261215205013_dec157_away_waits_for_sales.sql", "utf8");
const fnFrom = (file, name) => {
  const sql = readFileSync(MIGDIR + file, "utf8");
  const m = sql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\nAS (\\$[a-z_]*\\$)[\\s\\S]*?\\n\\1;`));
  if (!m) throw new Error(`no ${name} in ${file}`);
  return m[0];
};
const OLD_GO_AWAY = fnFrom("20261120015456_declutter_bulk_and_away.sql", "declutter_go_away");
const OLD_SLOT = fnFrom("20261211170000_declutter_no_helpr_becomes_a_meetup.sql", "declutter_order_slot_in_windows");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the old go_away and slot check (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const db = new PGlite();
const tryq = async (sql, params) => {
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const S = "22222222-2222-4222-8222-222222222222"; // seller
const B = "11111111-1111-4111-8111-111111111111"; // buyer
const O1 = "c0000000-0000-4000-8000-000000000001"; // a paid porch sale
const O2 = "c0000000-0000-4000-8000-000000000002"; // a paid Helpr delivery
const O3 = "c0000000-0000-4000-8000-000000000003"; // a paid pickup on hold for a problem
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function require_feature(k text) returns void language sql as $$ select $$;
create function is_caller_banned() returns boolean language sql as $$ select false $$;
create table declutter_items(id uuid primary key, seller_id uuid, status text);
insert into declutter_items values ('a0000000-0000-4000-8000-000000000001', '${S}', 'live');
create function declutter_pause_listing(p uuid) returns void language sql as $$ update declutter_items set status = 'paused' where id = p $$;
create table declutter_seller_away(seller_id uuid primary key, back_on date not null, paused_item_ids uuid[] not null default '{}',
  started_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table declutter_orders(id uuid primary key, seller_id uuid, buyer_id uuid, status text, handover text);
create table declutter_problems(order_id uuid, status text);
create table declutter_order_meetups(order_id uuid, spot_id uuid);
create table declutter_order_porch_places(order_id uuid, windows jsonb);
create table declutter_meetup_spots(id uuid, seller_id uuid, windows jsonb);
create function declutter_order_is_porch_day(o uuid, d smallint) returns boolean language sql as $$ select true $$;
create function declutter_slot_in_windows(s uuid, t timestamptz) returns boolean language sql as $$
  select (t at time zone 'America/Chicago')::time between time '09:00' and time '16:30' $$;
insert into declutter_orders values ('${O2}', '${S}', '${B}', 'paid', 'delivery'), ('${O3}', '${S}', '${B}', 'paid', 'pickup_home');
insert into declutter_problems values ('${O3}', 'open');
`);
await db.exec(OLD_GO_AWAY);
await db.exec(OLD_SLOT);
if (!skip) for (let k = 0; k < 3; k++) await db.exec(NEW);

await db.query("select set_config('request.jwt.claim.sub', $1, false)", [S]);
const backOn = "(now() at time zone 'America/Chicago')::date + 5";
const goAway = () => tryq(`select public.declutter_go_away(${backOn}) as n`);

// A Helpr delivery and an order on hold for a problem are not the seller's to hand over now (the app's own count).
check("a Helpr delivery or a sale on hold for a problem does not hold away mode", !(await goAway()).error);
await db.exec("delete from declutter_seller_away; update declutter_items set status = 'live'");

await db.query("insert into declutter_orders values ($1, $2, $3, 'paid', 'porch')", [O1, S, B]);
const refused = await goAway();
check("a paid porch sale still to hand over refuses away mode (finish_sales_first)", /finish_sales_first/.test(refused.error ?? ""), refused.error ?? "went away");
check("nothing paused and no away row when refused",
  (await db.query("select count(*)::int as n from declutter_seller_away")).rows[0].n === 0
  && (await db.query("select status from declutter_items")).rows[0].status === "live");
for (const h of ["pickup_home", "meetup", "seller_delivery", "ship"]) {
  await db.query("update declutter_orders set handover = $1 where id = $2", [h, O1]);
  check(`a paid ${h} sale refuses away mode too`, /finish_sales_first/.test((await goAway()).error ?? ""));
}
await db.query("update declutter_orders set status = 'completed' where id = $1", [O1]);
check("once it is handed over, away mode turns on", !(await goAway()).error);

// The backstop: while away, no time before back_on is open, for booking and for the sweep's open-slot check.
await db.query("update declutter_orders set status = 'paid', handover = 'pickup_home' where id = $1", [O1]);
await db.exec("update declutter_seller_away set started_at = now() - interval '1 day'");
const slot = async (dayOffset) => (await db.query(
  `select public.declutter_order_slot_in_windows($1, $2, ((now() at time zone 'America/Chicago')::date + ${dayOffset} + time '10:00') at time zone 'America/Chicago') as ok`,
  [O1, S])).rows[0].ok;
check("a usual pickup time on an away day is not open", (await slot(1)) === false);
check("the same time on the day the seller is back is open", (await slot(5)) === true);
await db.exec("delete from declutter_seller_away");
check("with no away, the usual time is open (nothing else changed)", (await slot(1)) === true);
await db.query(`insert into declutter_seller_away (seller_id, back_on, started_at) values ($1, ${backOn}, now() + interval '3 days')`, [S]);
check("days before away mode started stay open", (await slot(1)) === true);

if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("all PASS");
