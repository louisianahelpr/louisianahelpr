#!/usr/bin/env node
/**
 * PGlite proof for 20261221210906_shops_unread_chats_in_the_badge_read.sql (Shops deep audit 12-03, SHO-405).
 *
 *   my_badge_reads 'shop_talks_unread' is [{"unread": n}], and n is exactly what the real shops_my_talks marks unread,
 *   for the shopper's side and the shop's side; read, own-last and other people's chats never count; with Shops off it
 *   is 0 unless the member has an open order; absent when not asked; anon cannot run the count; the patch keeps the
 *   rest of my_badge_reads, whichever version is live (a planted later section stays), and runs 3x.
 * Run: node src/test/pglite/shopsUnreadInBadge.pglite.mjs  (NEW_MIGRATION=skip: expect FAILs)
 */
import os from "node:os";
import { readdirSync, readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const MIG = process.env.MIGRATION_PATH ?? `${DIR}20261221210906_shops_unread_chats_in_the_badge_read.sql`;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let fail = 0;
const check = (ok, name, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`);
};
/** The newest CREATE FUNCTION of `name` in the migrations before this one. */
function newestFn(name) {
  let found = null;
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql") && x < "20261221210906").sort()) {
    const t = readFileSync(DIR + f, "utf8");
    const m = [...t.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`, "g"))].pop();
    if (!m) continue;
    const rest = t.slice(m.index);
    const tag = /AS\s+(\$\w*\$)/.exec(rest);
    found = rest.slice(0, rest.indexOf(tag[1], tag.index + tag[0].length) + tag[1].length) + ";";
  }
  if (!found) throw new Error(`no definition of ${name}`);
  return found;
}

const A = "aaaaaaaa-0000-4000-8000-000000000001"; // shop owner
const B = "bbbbbbbb-0000-4000-8000-000000000002"; // shopper
const C = "cccccccc-0000-4000-8000-000000000003"; // another shop owner
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
SET check_function_bodies = off;
CREATE FUNCTION public.feature_enabled_for(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('t.shops', true), 'on') = 'on' $$;
CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE plpgsql STABLE AS $$ BEGIN IF NOT public.feature_enabled_for(p) THEN RAISE EXCEPTION 'feature_off'; END IF; END $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_orders (id uuid DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, status text);
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, buyer_read_at timestamptz, shop_read_at timestamptz);
CREATE TABLE public.shop_talk_messages (id uuid DEFAULT gen_random_uuid(), talk_id uuid, sender_side text, created_at timestamptz, body text, about_order_id uuid, about_request_id uuid, removed_at timestamptz);
INSERT INTO public.shops VALUES ('5a000000-0000-4000-8000-000000000001', '${A}', 'A bakery'), ('5c000000-0000-4000-8000-000000000003', '${C}', 'C crafts');
INSERT INTO public.shop_talks VALUES
  ('10000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000001', '${B}', now() - interval '1 hour', now() - interval '3 hours'),
  ('10000000-0000-4000-8000-000000000002', '5c000000-0000-4000-8000-000000000003', '${B}', NULL, NULL),
  ('10000000-0000-4000-8000-000000000003', '5c000000-0000-4000-8000-000000000003', '${A}', now(), NULL);
INSERT INTO public.shop_talk_messages (talk_id, sender_side, created_at) VALUES
  ('10000000-0000-4000-8000-000000000001', 'shop', now() - interval '4 hours'),
  ('10000000-0000-4000-8000-000000000001', 'buyer', now() - interval '2 hours'),
  ('10000000-0000-4000-8000-000000000002', 'buyer', now() - interval '2 hours'),
  ('10000000-0000-4000-8000-000000000002', 'shop', now() - interval '1 hour'),
  ('10000000-0000-4000-8000-000000000003', 'shop', now() - interval '1 hour');
`);
await db.exec(newestFn("shops_my_talks"));
await db.exec(newestFn("my_badge_reads"));
// A section another migration adds first (as Shops steps do): the patch must keep it.
await db.exec(`DO $p$ DECLARE d text; BEGIN
  SELECT pg_get_functiondef('public.my_badge_reads(text[])'::regprocedure) INTO d;
  EXECUTE replace(d, '  RETURN v_out;', '  IF ''planted'' = ANY (p_keys) THEN v_out := v_out || jsonb_build_object(''planted'', 7); END IF;' || chr(10) || '  RETURN v_out;');
END $p$;
GRANT EXECUTE ON FUNCTION public.my_badge_reads(text[]), public.shops_my_talks TO authenticated;`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG, "utf8"));
check(!skip, "the migration ran 3x");

async function as(uid, sql, shops = "on") {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false), set_config('t.shops', '${shops}', false); SET ROLE authenticated;`);
  try {
    return (await db.query(sql)).rows[0].j;
  } catch (e) {
    return `error: ${e.message}`;
  } finally {
    await db.exec("RESET ROLE;");
  }
}
const badge = async (uid, shops) => (await as(uid, "SELECT public.my_badge_reads(ARRAY['shop_talks_unread']) AS j", shops))?.shop_talks_unread?.[0]?.unread;
const list = async (uid) => (await as(uid, "SELECT public.shops_my_talks() AS j")).filter((r) => r.unread).length;

for (const [who, uid, want] of [["the shopper", B, 1], ["the shop owner", A, 1], ["another shop owner", C, 0]]) {
  // B: talk 2 unread, talk 1 ends with their own message. A: talk 1 unread as the shop, talk 3 read. C: both end with their own.
  const [n, l] = [await badge(uid), await list(uid)];
  check(n === want && l === want, `${who}: ${want} unread, the same as the chat list says`, `badge ${n}, list ${l}`);
}
check((await badge(B, "off")) === 0, "Shops off and no open order: 0", String(await badge(B, "off")));
await db.exec(`INSERT INTO public.shop_orders (buyer_id, seller_id, status) VALUES ('${B}', '${A}', 'accepted')`);
check((await badge(B, "off")) === 1, "Shops off with an open order: still counted");
await db.exec("UPDATE public.shop_orders SET status = 'closed'");
check((await badge(B, "off")) === 0, "Shops off once the order is finished: 0");
const both = await as(B, "SELECT public.my_badge_reads(ARRAY['planted']) AS j");
check(both?.planted === 7 && !("shop_talks_unread" in both), "sections already there stay, and the count is absent when not asked", JSON.stringify(both));
const def = (await db.query("SELECT pg_get_functiondef('public.my_badge_reads(text[])'::regprocedure) AS d")).rows[0].d;
check(def.split("'shop_talks_unread' = ANY (p_keys)").length === 2, "the section is there once after 3 runs");
await db.exec("SELECT set_config('request.jwt.claim.sub', '', false)");
const out = (await db.query("SELECT to_regprocedure('public.shop_talks_unread_count()') IS NOT NULL AS has")).rows[0].has;
check(out && (await db.query("SELECT public.shop_talks_unread_count() AS n")).rows[0].n === 0, "signed out: 0");
check(out && (await db.query("SELECT NOT has_function_privilege('anon', 'public.shop_talks_unread_count()', 'EXECUTE') AS x")).rows[0].x, "anon cannot run the count");
console.log(fail ? `${fail} FAIL` : "ALL PASS");
process.exit(fail ? 1 : 0);
