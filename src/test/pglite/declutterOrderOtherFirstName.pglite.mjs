#!/usr/bin/env node
/**
 * PGlite proof for 20261208010200_declutter_order_other_first_name.sql (fix queue 12-03 Q4-18, DEC-172): a paid
 * order's card names the other party only while neither side blocked the other and neither is banned.
 *
 *   node src/test/pglite/declutterOrderOtherFirstName.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterOrderOtherFirstName.pglite.mjs  # RED: no such read
 *
 * declutter_names_hidden is its repo body (20261112010100, read from the file); member_display_name is its shape
 * ("First L."). auth.uid() reads a setting.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261208010200_declutter_order_other_first_name.sql"), "utf8");
const hiddenSrc = readFileSync(url("20261112010100_declutter_names_hidden_across_block_or_ban.sql"), "utf8");
const HIDDEN = hiddenSrc.match(/CREATE OR REPLACE FUNCTION public\.declutter_names_hidden[\s\S]*?\n\$fn\$;/)[0];
const skip = process.env.NEW_MIGRATION === "skip";
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, STRANGER] = [1, 2, 3].map(id);
const ORDER = id(50);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(btrim(split_part(btrim(p_full), ' ', 1) || ' ' || left(split_part(btrim(p_full), ' ', 2), 1) || '.'), '.'), p_fallback) $$;
INSERT INTO public.profiles (user_id, full_name) VALUES ('${BUYER}', 'Dana Robichaux'), ('${SELLER}', 'Ann Simoneaux'), ('${STRANGER}', 'Zed Z');
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}');
`);
await db.exec(HIDDEN);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const asUser = async (uid) => {
  try {
    await db.exec(`SELECT set_config('t.uid', '${uid ?? ""}', false)`);
    return (await db.query(`SELECT public.declutter_order_other_first_name('${ORDER}') AS n`)).rows[0].n;
  } catch (e) { return { error: e.message }; }
};
ok((await asUser(BUYER)) === "Ann", `the buyer sees the seller's first name (${JSON.stringify(await asUser(BUYER))})`);
ok((await asUser(SELLER)) === "Dana", `the seller sees the buyer's first name (${JSON.stringify(await asUser(SELLER))})`);
ok((await asUser(STRANGER)) === null, "a member who is not a party gets nothing");
await db.exec(`INSERT INTO public.user_blocks VALUES ('${BUYER}', '${SELLER}')`);
ok((await asUser(BUYER)) === null && (await asUser(SELLER)) === null, "DEC-172 after the buyer blocks the seller, neither side is named");
await db.exec(`DELETE FROM public.user_blocks; INSERT INTO public.user_blocks VALUES ('${SELLER}', '${BUYER}')`);
ok((await asUser(BUYER)) === null, "DEC-172 a block the other way hides the name too");
await db.exec(`DELETE FROM public.user_blocks`);
for (const ban of ["banned", "temp_banned", "permanently_banned"]) {
  await db.exec(`UPDATE public.profiles SET ban_status = '${ban}' WHERE user_id = '${SELLER}'`);
  ok((await asUser(BUYER)) === null, `DEC-172 a ${ban} seller is not named`);
}
await db.exec(`UPDATE public.profiles SET ban_status = 'temp_banned', auto_suspended_until = now() - interval '1 day' WHERE user_id = '${SELLER}'`);
ok((await asUser(BUYER)) === "Ann", "a temp ban that ended brings the name back");
const anonRes = await asUser(null);
ok(!!anonRes?.error && /not_authenticated/.test(anonRes.error), "no signed-in caller is refused");
const anon = (await db.query(`SELECT has_function_privilege('anon', 'public.declutter_order_other_first_name(uuid)', 'execute') AS v`).catch(() => ({ rows: [{ v: true }] }))).rows[0].v;
ok(anon === false, "anon cannot execute it");
console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
