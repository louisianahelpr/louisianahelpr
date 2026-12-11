#!/usr/bin/env node
/**
 * PGlite proof for 20261211005000_q4_80_ftu1763_free_picked_for_giver.sql (fix queue 1203 Q4-80, FTU-1763 review):
 * the giver of a free item that is 'reserved' (picked with no booked time) reads who they picked and when that
 * person's 48 hours end; nobody else does, and no name crosses a block.
 *
 *   node src/test/pglite/q4-80FreePickedForGiver.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q4-80FreePickedForGiver.pglite.mjs  # RED: no such read
 *
 * declutter_names_hidden is its repo body (20261112010100, read from the file); member_display_name is its shape
 * ("First L."). auth.uid() reads a setting.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(url("20261211005000_q4_80_ftu1763_free_picked_for_giver.sql"), "utf8");
const hiddenSrc = readFileSync(url("20261112010100_declutter_names_hidden_across_block_or_ban.sql"), "utf8");
const HIDDEN = hiddenSrc.match(/CREATE OR REPLACE FUNCTION public\.declutter_names_hidden[\s\S]*?\n\$fn\$;/)[0];
const skip = process.env.NEW_MIGRATION === "skip";
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [GIVER, ASKER, STRANGER] = [1, 2, 3].map(id);
const [FREE, PRICED, LIVE] = [50, 51, 52].map(id);
const BY = "2026-12-12 16:00:00+00";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, current_price_cents integer);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
  status text, checkout_by timestamptz, created_at timestamptz DEFAULT now());
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(btrim(split_part(btrim(p_full), ' ', 1) || ' ' || left(split_part(btrim(p_full), ' ', 2), 1) || '.'), '.'), p_fallback) $$;
INSERT INTO public.profiles (user_id, full_name) VALUES ('${GIVER}', 'Ann Simoneaux'), ('${ASKER}', 'Eli Broussard'), ('${STRANGER}', 'Zed Z');
INSERT INTO public.declutter_items VALUES ('${FREE}', '${GIVER}', 'reserved', 0), ('${PRICED}', '${GIVER}', 'reserved', 2500),
  ('${LIVE}', '${GIVER}', 'live', 0);
INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, status, checkout_by) VALUES
  ('${FREE}', '${ASKER}', '${GIVER}', 'in_cart', '${BY}'), ('${PRICED}', '${ASKER}', '${GIVER}', 'in_cart', '${BY}');
`);
await db.exec(HIDDEN);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const asUser = async (uid, item = FREE) => {
  try {
    await db.exec(`SELECT set_config('t.uid', '${uid ?? ""}', false)`);
    return (await db.query(`SELECT first_name, choose_by FROM public.declutter_free_picked_for_item('${item}')`)).rows;
  } catch (e) { return { error: e.message }; }
};

const g = await asUser(GIVER);
ok(Array.isArray(g) && g.length === 1 && g[0].first_name === "Eli" && new Date(g[0].choose_by).toISOString() === new Date(BY).toISOString(),
  `FTU-1763 the giver of the reserved free item reads who they picked and when their 48 hours end (${JSON.stringify(g)})`);
const s = await asUser(STRANGER);
ok(Array.isArray(s) && s.length === 0, `another member gets no row (${JSON.stringify(s)})`);
const a = await asUser(ASKER);
ok(Array.isArray(a) && a.length === 0, `the picked person gets no row from the giver's read (${JSON.stringify(a)})`);
const p = await asUser(GIVER, PRICED);
ok(Array.isArray(p) && p.length === 0, `a priced item's waiting buyer is not read here (${JSON.stringify(p)})`);
const l = await asUser(GIVER, LIVE);
ok(Array.isArray(l) && l.length === 0, `a free item still live has no picked person (${JSON.stringify(l)})`);
const n = await asUser("");
ok(!Array.isArray(n) && /not_authenticated/.test(n.error ?? ""), `signed out is refused (${JSON.stringify(n)})`);
await db.exec(`INSERT INTO public.user_blocks VALUES ('${ASKER}', '${GIVER}')`);
const b = await asUser(GIVER);
ok(Array.isArray(b) && b.length === 1 && b[0].first_name === null, `after a block the row stays but the name is hidden (${JSON.stringify(b)})`);
await db.exec(`DELETE FROM public.user_blocks; UPDATE public.declutter_cart_items SET status = 'cancelled_by_seller' WHERE item_id = '${FREE}'`);
const c = await asUser(GIVER);
ok(Array.isArray(c) && c.length === 0, `a cancelled claim has no picked person (${JSON.stringify(c)})`);

const acl = (await db.query(`SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'declutter_free_picked_for_item'`)).rows[0];
ok(!!acl && !/(^|[{,])anon=X\//.test(acl.acl ?? "") && !/(^|[{,])=X\//.test(acl.acl ?? "") && /authenticated=X\//.test(acl.acl ?? ""),
  `grants: authenticated, never anon or PUBLIC (${acl?.acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
