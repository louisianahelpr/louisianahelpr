#!/usr/bin/env node
/**
 * PGlite proof for 20261216021422_shops_blocked_reads_as_not_found.sql (Shops audit 12-03, SHO-159, lane ml-sho-04):
 * across a block in either direction, shops_set_follow (following) and shops_shop_items answer shop_not_found; the
 * owner and an unblocked member are unchanged; unfollow stays open. The other two restated functions (shops_get_shop,
 * shops_shop_reviews) get the same inserted check; src/test/shopsBlockedReadsNotFound.test.ts pins it in all four.
 *
 *   node src/test/pglite/shopsBlockedReadsNotFound.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsBlockedReadsNotFound.pglite.mjs # RED: the bodies before it
 *
 * Real: are_users_blocked (20260926034721, the party rule); shops_set_follow and shops_shop_items, each cut from the
 * migration's own text and run verbatim (shops_get_shop and shops_shop_reviews read tables this proof does not build;
 * the vitest guard pins their inserted check). Stubbed, and said so: auth.uid() reads a setting; require_feature,
 * is_caller_banned and is_server_context no-ops; shop_visible_to true for any existing shop.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216021422_shops_blocked_reads_as_not_found.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0f-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $f$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $f$;
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, closed_at timestamptz, offers_selling boolean NOT NULL DEFAULT true);
CREATE TABLE public.shop_follows (user_id uuid, shop_id uuid, PRIMARY KEY (user_id, shop_id));
CREATE TABLE public.shop_items (id uuid, shop_id uuid, owner_id uuid, kind text, subtype text, status text, title text,
  description text, price_cents int, lead_time_days int, stock_count int, live_at timestamptz, created_at timestamptz DEFAULT now(),
  at_buyer boolean, option_names text[] DEFAULT '{}', submitted_at timestamptz, admin_approved_at timestamptz, is_seed boolean);
CREATE TABLE public.shop_item_photos (id uuid, item_id uuid, storage_path text, position int);
CREATE FUNCTION public.shop_visible_to(p uuid, v uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p) $f$;
`);
await db.exec(fnFrom("20260926034721_are_users_blocked_party_only.sql", "are_users_blocked"));

const mig = readFileSync(THIS, "utf8");
if (skip) {
  await db.exec(fnFrom("20261103084609_shops_declutter_follow_watch_ai_check_not_found_is_404.sql", "shops_set_follow"));
  await db.exec(fnFrom("20261207114756_shops_service_at_buyer_every_service.sql", "shops_shop_items"));
} else {
  // Only the two functions this proof runs are created from the file (the other two read tables this proof does not
  // build); each is the migration's own text.
  const only = (name) => {
    const s = mig.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    const tag = mig.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
    const open = mig.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
    return mig.slice(s, mig.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
  };
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(only("shops_set_follow")); await db.exec(only("shops_shop_items")); } catch (e) { err = e.message; }
    check(!err, `the restated functions apply (run ${k})`, err ?? "");
  }
}
const OWNER = U(1), BLOCKED_BY_OWNER = U(2), BLOCKER = U(3), FRIEND = U(4), SHOP = U(10);
await db.exec(`
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', NULL);
INSERT INTO public.user_blocks VALUES ('${OWNER}', '${BLOCKED_BY_OWNER}'), ('${BLOCKER}', '${OWNER}');
INSERT INTO public.shop_items (id, shop_id, owner_id, kind, subtype, status, title, description, price_cents, lead_time_days) VALUES
  ('${U(20)}', '${SHOP}', '${OWNER}', 'made', 'candles', 'live', 'Candle', 'd', 1000, 1);
INSERT INTO public.shop_follows VALUES ('${BLOCKER}', '${SHOP}');
`);
const as = async (uid, sql, args) => {
  await db.exec(`SELECT set_config('t.uid', '${uid}', false);`);
  try { return { v: (await db.query(sql, args)).rows[0].v }; } catch (e) { return { err: e.message }; }
};
const follow = (uid, on) => as(uid, `SELECT public.shops_set_follow($1, $2) AS v`, [SHOP, on]);
const items = (uid) => as(uid, `SELECT public.shops_shop_items($1) AS v`, [SHOP]);
check((await follow(BLOCKED_BY_OWNER, true)).err?.includes("shop_not_found"), "a member the owner blocked can't follow (not found)");
check((await follow(BLOCKER, true)).err?.includes("shop_not_found"), "a member who blocked the owner can't follow (not found)");
check((await items(BLOCKED_BY_OWNER)).err?.includes("shop_not_found"), "a member the owner blocked can't read the items");
check((await items(BLOCKER)).err?.includes("shop_not_found"), "a member who blocked the owner can't read the items");
check((await follow(FRIEND, true)).v === true, "an unblocked member still follows");
const fi = await items(FRIEND);
check(!fi.err && Array.isArray(fi.v) && fi.v.length === 1, "an unblocked member still reads the items", JSON.stringify(fi));
const oi = await items(OWNER);
check(!oi.err && Array.isArray(oi.v), "the owner still reads their own items", JSON.stringify(oi));
check((await follow(BLOCKER, false)).v === false, "unfollow stays open across a block");
const left = (await db.query(`SELECT count(*)::int AS n FROM public.shop_follows WHERE user_id = '${BLOCKER}'`)).rows[0].n;
check(left === 0, "and the blocker's follow is gone");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
