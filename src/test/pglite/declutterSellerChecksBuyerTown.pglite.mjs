#!/usr/bin/env node
/**
 * PGlite proof for 20261212054844_declutter_seller_checks_and_buyer_town.sql (Vinted vs Declutter part 2, items 9 and
 * 17): the seller card's real account checks (email, phone; never ID) and the buyer's town for the order chat, to the
 * order's seller only, never the address.
 *
 *   node src/test/pglite/declutterSellerChecksBuyerTown.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSellerChecksBuyerTown.pglite.mjs  # RED: no such reads
 *
 * declutter_names_hidden is its repo body (20261112010100, read from the file). auth.uid() reads a setting.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261212054844_declutter_seller_checks_and_buyer_town.sql"), "utf8");
const hiddenSrc = readFileSync(url("20261112010100_declutter_names_hidden_across_block_or_ban.sql"), "utf8");
const HIDDEN = hiddenSrc.match(/CREATE OR REPLACE FUNCTION public\.declutter_names_hidden[\s\S]*?\n\$fn\$;/)[0];
const skip = process.env.NEW_MIGRATION === "skip";
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, STRANGER] = [1, 2, 3].map(id);
const [ORDER, UNPAID, REFUNDED, RETURNED, HANDED, KEPT] = [50, 51, 52, 53, 54, 55].map(id);
const [BYHAND, HELD] = [56, 57].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('t.uid', true), '')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text, phone_confirmed_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz,
  email_verified boolean, location text, zip_code text, id_verification_status text);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, paid_at timestamptz, status text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text);
CREATE TABLE public.declutter_hand_refunds (stripe_refund_id text PRIMARY KEY, order_id uuid, refund_row_id uuid, failed_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text);
INSERT INTO auth.users VALUES ('${BUYER}', 'b@x.test', '5550001111', NULL), ('${SELLER}', 's@x.test', '5550002222', now()), ('${STRANGER}', 'z@x.test', NULL, NULL);
INSERT INTO public.profiles (user_id, full_name, email_verified, location, zip_code, id_verification_status) VALUES
  ('${BUYER}', 'Dana R', true, 'Lafayette, LA', '70501', 'verified'),
  ('${SELLER}', 'Ann S', true, 'Broussard', '70518', 'verified'),
  ('${STRANGER}', 'Zed Z', false, NULL, NULL, NULL);
INSERT INTO public.declutter_items VALUES ('${id(70)}', '${SELLER}', 'live'), ('${id(71)}', '${STRANGER}', 'sold'), ('${id(72)}', '${BUYER}', 'draft');
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}', now(), 'paid'), ('${UNPAID}', '${BUYER}', '${SELLER}', NULL, 'awaiting_payment'),
  ('${REFUNDED}', '${BUYER}', '${SELLER}', now(), 'refunded'), ('${RETURNED}', '${BUYER}', '${SELLER}', now(), 'handed_over'),
  ('${HANDED}', '${BUYER}', '${SELLER}', now(), 'handed_over'), ('${KEPT}', '${BUYER}', '${SELLER}', now(), 'handed_over');
-- A refund after handover (a refund request) leaves the order handed_over; only the refund row says so.
INSERT INTO public.declutter_refunds (order_id, status) VALUES ('${RETURNED}', 'succeeded'), ('${KEPT}', 'failed'), ('${HELD}', 'held_for_review');
INSERT INTO public.declutter_orders VALUES ('${BYHAND}', '${BUYER}', '${SELLER}', now(), 'paid'), ('${HELD}', '${BUYER}', '${SELLER}', now(), 'paid');
-- A refund made in Stripe by hand, recorded with no declutter_refunds row; a failed hand refund does not count.
INSERT INTO public.declutter_hand_refunds VALUES ('re_1', '${BYHAND}', NULL, NULL), ('re_2', '${KEPT}', NULL, now());
`);
await db.exec(HIDDEN);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const as = async (uid, sql) => {
  try {
    await db.exec(`SELECT set_config('t.uid', '${uid ?? ""}', false)`);
    return (await db.query(sql)).rows[0].v;
  } catch (e) { return { error: e.message }; }
};
const checks = (uid, who) => as(uid, `SELECT public.declutter_seller_checks('${who}') AS v`);
const town = (uid, order = ORDER) => as(uid, `SELECT public.declutter_order_buyer_town('${order}') AS v`);

// Item 9.
const c = await checks(BUYER, SELLER);
ok(c && c.email === true && c.phone === true, `a member sees the seller's real checks (${JSON.stringify(c)})`);
ok(c && Object.keys(c).sort().join(",") === "email,phone", "the answer holds only the two booleans: no id check, no address, no number");
const s = await checks(BUYER, STRANGER);
ok(s && s.email === false && s.phone === false, `a member with no checks gets false for both (${JSON.stringify(s)})`);
ok((await checks(BUYER, id(99))) === null, "an unknown member gets nothing");
ok((await checks(SELLER, BUYER)) === null, "a member with only a draft listing is not a seller: nothing (review note)");
await db.exec(`INSERT INTO public.user_blocks VALUES ('${SELLER}', '${BUYER}')`);
ok((await checks(BUYER, SELLER)) === null, "a block between them hides the checks");
// Item 17 under the same block.
ok((await town(SELLER)) === null, "a block hides the buyer's town too");
await db.exec(`DELETE FROM public.user_blocks`);
const anonC = await checks(null, SELLER);
ok(!!anonC?.error && /not_authenticated/.test(anonC.error), "no signed-in caller is refused (checks)");

// Item 17.
ok((await town(SELLER)) === "Lafayette", `the seller sees the buyer's town only (${JSON.stringify(await town(SELLER))})`);
ok((await town(BUYER)) === null, "the buyer does not get their own town back through it");
ok((await town(STRANGER)) === null, "a member who is not a party gets nothing");
ok((await town(SELLER, UNPAID)) === null, "an unpaid order gives no town");
// Lead 12-12 (6to10 review note 8): paid AND not refunded.
ok((await town(SELLER, REFUNDED)) === null, "a refunded order gives no town, though it was paid");
ok((await town(SELLER, RETURNED)) === null, "a handed-over order with a refund after it gives no town");
ok((await town(SELLER, HANDED)) === "Lafayette", "a handed-over order with no refund still shows the town");
ok((await town(SELLER, KEPT)) === "Lafayette", "a failed refund attempt (and a failed hand refund) does not hide the town");
ok((await town(SELLER, BYHAND)) === null, "a refund recorded by hand, with no refund row, gives no town (authz review note 7)");
ok((await town(SELLER, HELD)) === null, "a refund held for review already hides the town");
await db.exec(`UPDATE public.profiles SET location = '12 Oak St, Lafayette' WHERE user_id = '${BUYER}'`);
ok((await town(SELLER)) === null, "a place with a street number is never shown");
await db.exec(`UPDATE public.profiles SET location = 'Lafayette, LA', ban_status = 'banned' WHERE user_id = '${BUYER}'`);
ok((await town(SELLER)) === null, "a banned buyer's town is not shown");
const anonT = await town(null);
ok(!!anonT?.error && /not_authenticated/.test(anonT.error), "no signed-in caller is refused (town)");
for (const fn of ["declutter_seller_checks(uuid)", "declutter_order_buyer_town(uuid)"]) {
  const v = (await db.query(`SELECT has_function_privilege('anon', 'public.${fn}', 'execute') AS v`).catch(() => ({ rows: [{ v: true }] }))).rows[0].v;
  ok(v === false, `anon cannot execute ${fn}`);
}
console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
