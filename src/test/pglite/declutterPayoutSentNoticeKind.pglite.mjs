#!/usr/bin/env node
/**
 * PGlite proof for 20261206124327_declutter_payout_sent_notice_kind.sql (fix queue 12-03, Q4-31 review, DEC-294).
 * declutter_notice_type now lists 'Your payout was sent' under declutter_sales and 'Someone wants your free item' under
 * declutter_listings, explicitly. Both already reached those kinds by the fallback on their old type, so what a member
 * receives must not change at all:
 *   1. the migration applies 3x (replay-safe) and keeps the grants (service_role only);
 *   2. the two titles are listed explicitly (with a type whose fallback differs, the title still decides);
 *   3. the new function answers EXACTLY as the old one (cut verbatim from 20261203234500) over every title either
 *      lists, plus the two titles, each with every old type and a spread of links (Declutter, deliver, Shops, profile,
 *      null): only the two titles answer differently, and only for a type they are never sent with, so no notice
 *      as it is actually sent moves switch;
 *   4. the hand-settled payout notice: a seller's /declutter link -> declutter_sales; a manager / Helpr task / shop
 *      payout's /profile link keeps 'payment'.
 *
 *   node src/test/pglite/declutterPayoutSentNoticeKind.pglite.mjs                    # ALL PASS
 *   MIGRATION_PATH=<a copy without the title> node src/test/pglite/declutterPayoutSentNoticeKind.pglite.mjs  # RED (step 2)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261206124327_declutter_payout_sent_notice_kind.sql"), "utf8");

function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}
const OLD = cutFn("20261203234500_declutter_notice_kinds_free_pickup_and_no_open_times.sql", "declutter_notice_type")
  .replace("FUNCTION public.declutter_notice_type(", "FUNCTION public.old_notice_type(");

let pass = 0;
let fail = 0;
const check = (cond, msg) => {
  if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); }
};

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;`);
await db.exec(OLD);
for (let i = 0; i < 3; i++) await db.exec(MIGRATION);
check(true, "the migration applies 3x");

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_notice_type'`)).rows[0].a;
check(/service_role=X/.test(acl) && !/anon=X/.test(acl) && !/authenticated=X/.test(acl) && !/(?:^\{|,)=X/.test(acl), `grants: service_role only (${acl})`);

const def = (await db.query(`SELECT pg_get_functiondef('public.declutter_notice_type(text,text,text)'::regprocedure) AS d`)).rows[0].d;
// Listed explicitly: with a type whose fallback would pick ANOTHER kind, the title still decides.
const kindOf = async (ty, t, l) => (await db.query(`SELECT public.declutter_notice_type($1, $2, $3) AS k`, [ty, t, l])).rows[0].k;
check(await kindOf("warning", "Your payout was sent", "/declutter?tab=selling&order=o1") === "declutter_sales", "'Your payout was sent' is listed under declutter_sales (a 'warning' would fall back to declutter_refunds)");
check(await kindOf("payment", "Someone wants your free item", "/declutter/settings") === "declutter_listings", "'Someone wants your free item' is listed under declutter_listings (a 'payment' would fall back to declutter_sales)");

// Every title the function lists, plus the two, against every type and a spread of links.
const titles = new Set(["Your payout was sent", "Someone wants your free item", "A title nobody listed"]);
for (const m of def.matchAll(/'((?:[^']|'')*)'/g)) titles.add(m[1].replace(/''/g, "'"));
const types = ["payment", "info", "warning", "new_offers", "job_updates", "success", "financial_alerts", "system_alert",
  "expired", "job_match", "declutter_offers", "shops_orders", "transit_updates", "work_status"];
const links = ["/declutter?tab=selling&order=o1", "/declutter/settings", "/declutter?tab=deliver", "/declutter?view=deliver&task=t1",
  "/shops/mine", "/shops/o/1?talk=1", "/shops/order/1", "/profile?tab=earnings", "/jobs/1", null];
const rows = (await db.query(
  `SELECT t, ty, l, public.old_notice_type(ty, t, l) AS o, public.declutter_notice_type(ty, t, l) AS n
     FROM unnest($1::text[]) t, unnest($2::text[]) ty, unnest($3::text[]) l`,
  [[...titles], types, links],
)).rows;
// The two titles are sent with one type each ('payment' and 'info'); only those answers must stay as they were.
const SENT_AS = { "Your payout was sent": "payment", "Someone wants your free item": "info" };
const moved = rows.filter((r) => r.o !== r.n && (!(r.t in SENT_AS) || SENT_AS[r.t] === r.ty));
const changedOnlyThere = rows.filter((r) => r.o !== r.n).every((r) => r.t in SENT_AS);
check(rows.length > 10000, `compared ${rows.length} title x type x link answers (floor 10000)`);
check(changedOnlyThere, "only the two titles answer differently, and only for a type they are never sent with");
check(moved.length === 0, `no notice moves switch (${moved.length} differ${moved.length ? `: ${JSON.stringify(moved.slice(0, 3))}` : ""})`);

check(await kindOf("payment", "Your payout was sent", "/declutter?tab=selling&order=o1") === "declutter_sales", "a seller's hand-settled payout -> declutter_sales");
check(await kindOf("payment", "Your payout was sent", "/profile?tab=earnings") === "payment", "a manager / Helpr task / shop payout (/profile) keeps 'payment'");
check(await kindOf("info", "Someone wants your free item", "/declutter/settings") === "declutter_listings", "the giver's no-times notice -> declutter_listings");

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
