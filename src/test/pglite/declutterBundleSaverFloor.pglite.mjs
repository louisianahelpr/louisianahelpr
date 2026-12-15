#!/usr/bin/env node
/**
 * DEC-080 (owner Q2 pick A, 2026-12-15): a lowest price the seller never chose (drops off, lowest = price) does not
 * block their bundle discount, and Browse lists a seller as a bundle deal only when the discount takes money off.
 *   (1) drops off, lowest = price ($20), 10% rule, two lines: each line is $18 (it was $20: $0 off).
 *   (2) a lowest the seller typed under the price ($19) still holds: $19, never $18.
 *   (3) drops on with lowest = price: that lowest counts (no discount).
 *   (4) declutter_bundle_applies follows the same floor.
 *   (5) declutter_bundle_sellers lists a seller only with a live listing the discount can lower; a seller whose every
 *       listing is at a lowest they chose with drops on (or $1) is left out; a seller with no rule is never listed.
 *   (6) declutter_bundle_coverage counts the caller's live listings and those the discount can lower.
 *
 *   node src/test/pglite/declutterBundleSaverFloor.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterBundleSaverFloor.pglite.mjs  # RED: the previous definitions
 *
 * Real: declutter_saver_floor (20261212030000), declutter_bundle_targets/applies/sellers (newest; skip = before this
 * file) and declutter_bundle_coverage. Stubbed, said so: tables reduced to the columns read; require_feature and
 * seed_hidden_for are no-ops. pglite from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261215200747_declutter_bundle_discount_follows_saver_floor.sql";
const skip = process.env.NEW_MIGRATION === "skip";

function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `dec08000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(f text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, is_seed boolean DEFAULT false,
  current_price_cents integer, drop_pct integer DEFAULT 0);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, item_id uuid, seller_id uuid, price_cents integer, list_price_cents integer);
CREATE TABLE public.declutter_bundle_rules (seller_id uuid PRIMARY KEY, percent integer);
`);
await db.exec(definitionBefore("declutter_saver_floor", "99999999"));
if (skip) {
  for (const fn of ["declutter_bundle_targets", "declutter_bundle_applies", "declutter_bundle_sellers"]) await db.exec(definitionBefore(fn, THIS));
} else {
  for (let k = 1; k <= 3; k++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8"));
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
const sq = async (s, p = []) => { try { return (await q(s, p))[0]; } catch (e) { return { error: e.message }; } };
const VIEWER = U(999);
await db.exec(`SET request.jwt.claim.sub = '${VIEWER}'`);

let n = 0;
async function item(seller, price, floor, drop = 0, status = "live") {
  n += 1;
  const id = U(n);
  await q(`INSERT INTO public.declutter_items (id, seller_id, status, current_price_cents, drop_pct) VALUES ($1, $2, $3, $4, $5)`, [id, seller, status, price, drop]);
  await q(`INSERT INTO public.declutter_item_private VALUES ($1, $2)`, [id, floor]);
  return id;
}
async function line(itemId, seller, price) {
  n += 1;
  const id = U(n);
  await q(`INSERT INTO public.declutter_cart_items VALUES ($1, $2, $3, $4, NULL)`, [id, itemId, seller, price]);
  return id;
}
const targets = async (seller, lines) => (await q(`SELECT line_id, target_cents FROM public.declutter_bundle_targets($1, $2) ORDER BY line_id`, [seller, lines])).map((r) => r.target_cents);

// (1)
const S1 = U(101);
await q(`INSERT INTO public.declutter_bundle_rules VALUES ($1, 10)`, [S1]);
const a1 = await item(S1, 2000, 2000), a2 = await item(S1, 2000, 2000);
const t1 = await targets(S1, [await line(a1, S1, 2000), await line(a2, S1, 2000)]);
check(JSON.stringify(t1) === "[1800,1800]", "(1) a lowest nobody chose: 10% comes off ($18 each)", JSON.stringify(t1));
// (2)
const S2 = U(102);
await q(`INSERT INTO public.declutter_bundle_rules VALUES ($1, 10)`, [S2]);
const b1 = await item(S2, 2000, 1900), b2 = await item(S2, 2000, 1900);
const t2 = await targets(S2, [await line(b1, S2, 2000), await line(b2, S2, 2000)]);
check(JSON.stringify(t2) === "[1900,1900]", "(2) a lowest the seller typed still holds ($19)", JSON.stringify(t2));
// (3)
const S3 = U(103);
await q(`INSERT INTO public.declutter_bundle_rules VALUES ($1, 10)`, [S3]);
const c1 = await item(S3, 2000, 2000, 5), c2 = await item(S3, 2000, 2000, 5);
const t3 = await targets(S3, [await line(c1, S3, 2000), await line(c2, S3, 2000)]);
check(JSON.stringify(t3) === "[2000,2000]", "(3) drops on: the stored lowest counts", JSON.stringify(t3));
// (4)
const ap = (await sq(`SELECT public.declutter_bundle_applies($1) AS v`, [[a1, b1, c1]]))?.v ?? [];
check(JSON.stringify(ap) === JSON.stringify([a1, b1].sort()), "(4) the item page's bundle box uses the same floor (a $19 lowest still leaves $1 off; drops-on lowest = price none)", JSON.stringify(ap));
// (5)
const S4 = U(104), S5 = U(105);
await item(S4, 2000, 2000);
await q(`INSERT INTO public.declutter_bundle_rules VALUES ($1, 10)`, [U(106)]);
await item(U(106), 100, 100); // $1 listings never go lower
const sellers = (await sq(`SELECT public.declutter_bundle_sellers($1) AS v`, [[S1, S2, S3, S4, S5, U(106)]]))?.v ?? [];
check(JSON.stringify(sellers) === JSON.stringify([S1, S2].sort()), "(5) only a seller whose discount takes money off gets the Browse chip (not drops-on lowest = price, not $1, not without a rule)", JSON.stringify(sellers));
// (6)
await db.exec(`SET request.jwt.claim.sub = '${S2}'`);
await item(S2, 2000, 2000, 5);
const cov = (await sq(`SELECT public.declutter_bundle_coverage() AS v`))?.v;
check(cov?.live === 3 && cov?.applies === 2, "(6) the seller's count: 2 of 3 live listings", JSON.stringify(cov));

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
