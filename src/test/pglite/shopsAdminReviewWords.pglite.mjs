#!/usr/bin/env node
/**
 * PGlite proof for 20261203210504_shops_admin_review_words.sql (fix queue Q4-20).
 *   SHO-446 shops_admin_pending_items returns hold_reason, the same reason shops_publish_item held the item on.
 *   SHO-451 admin_list_category_suggestions says which rows are a test account's (is_seed).
 *   SHO-455 shop_give_strike gives a member at most one active strike per order, whatever the reason.
 *
 *   node src/test/pglite/shopsAdminReviewWords.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminReviewWords.pglite.mjs # RED: the newest CREATEs before it
 *   MIGRATION_PATH=<planted copy> node ...                                   # RED on a planted defect
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature no-op;
 * is_caller_banned false; is_test_subject / is_test_member read a test_people table; declutter_notify records.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261203210504_shops_admin_review_words.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0e-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ADMIN = U(2), TESTER = U(3), BUYER = U(4), SELLER2 = U(5), SELLER3 = U(6), SELLER4 = U(7);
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
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, name text, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, owner_id uuid, kind text DEFAULT 'craft', subtype text DEFAULT 'x',
  title text, description text DEFAULT 'd', price_cents integer DEFAULT 1000, status text, submitted_at timestamptz DEFAULT now(),
  admin_approved_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_item_private (item_id uuid, ai_checked_at timestamptz, ai_flag_reason text, text_flag_reason text, admin_rejected_at timestamptz);
CREATE TABLE public.shop_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_strikes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, offender_side text, reason text, order_id uuid,
  given_at timestamptz DEFAULT now(), expires_at timestamptz, removed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
CREATE UNIQUE INDEX ON public.shop_strikes (order_id, user_id, reason) WHERE order_id IS NOT NULL;
CREATE TABLE public.category_suggestions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, suggested_in text, suggestion text,
  normalized text, status text DEFAULT 'pending', created_at timestamptz DEFAULT now(), reviewed_at timestamptz, admin_note text);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.test_people (id uuid);
CREATE TABLE public.notices (user_id uuid, ty text, title text, message text, link text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.test_people t WHERE t.id = u) $f$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.test_people t WHERE t.id = u) $f$;
CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u AND x.role = r::text) $f$;
CREATE FUNCTION public.shop_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS
  $f$ SELECT count(*)::int FROM public.shop_strikes k WHERE k.user_id = u AND k.removed_at IS NULL AND k.expires_at > now() $f$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, ty, ti, m, l) $f$;
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.test_people VALUES ('${TESTER}');
INSERT INTO public.profiles VALUES ('${SELLER}', 'Real Person'), ('${TESTER}', 'Test Account');
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
`);
if (skip) {
  await db.exec(fnFrom("20261112194629_shops_owner_review_notices.sql", "shops_admin_pending_items"));
  await db.exec(fnFrom("20261030015205_test_data_never_counts.sql", "admin_list_category_suggestions"));
  await db.exec(fnFrom("20261112083051_shops_strike_notice_words.sql", "shop_give_strike"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
const as = async (uid, sql) => {
  await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};

// SHO-446: one held item per reason.
const SHOP = U(10);
await q(`INSERT INTO public.shops (id, name) VALUES ($1, 'Fig shop')`, [SHOP]);
const item = async (owner, title, priv) => {
  const id = (await q(`INSERT INTO public.shop_items (shop_id, owner_id, title, status) VALUES ($1, $2, $3, 'pending_review') RETURNING id`, [SHOP, owner, title]))[0].id;
  await q(`INSERT INTO public.shop_item_private (item_id, ai_checked_at, ai_flag_reason, text_flag_reason, admin_rejected_at) VALUES ($1, $2, $3, $4, $5)`,
    [id, "ai" in priv ? priv.ai : new Date().toISOString(), priv.aiFlag ?? null, priv.textFlag ?? null, priv.rejected ?? null]);
  return id;
};
const iAi = await item(SELLER, "AI flagged", { aiFlag: "Looks like a weapon" });
const iText = await item(SELLER2, "Word flagged", { textFlag: "banned word" });
const iResent = await item(SELLER3, "Resent", { rejected: new Date().toISOString() });
const iRecent = await item(SELLER, "Recent rejection", {});
const iNoAi = await item(SELLER4, "No AI", { ai: null });
// SELLER had another item rejected 3 days ago (the 30-day hold).
await q(`INSERT INTO public.admin_audit_log (admin_id, action, details, created_at) VALUES ($1, 'shop_item_rejected', jsonb_build_object('owner_id', $2::text, 'note', 'Blurry'), now() - interval '3 days')`, [ADMIN, SELLER]);
const pend = await as(ADMIN, `SELECT item_id, hold_reason, approved_items FROM public.shops_admin_pending_items()`);
const why = (id) => pend.rows?.find((r) => r.item_id === id)?.hold_reason;
check(!pend.err && pend.rows.length === 5, "SHO-446: the queue lists every held item", pend.err ?? String(pend.rows?.length));
check(why(iAi) === "ai_flag", "SHO-446: a photo-flagged item says ai_flag", String(why(iAi)));
check(why(iText) === "text_flag", "SHO-446: a word-flagged item says text_flag", String(why(iText)));
check(why(iResent) === "resent_after_rejection", "SHO-446: an item sent again after its own rejection says so", String(why(iResent)));
check(why(iRecent) === "recent_rejection", "SHO-446: an unflagged item from an owner rejected this month is the 30-day check", String(why(iRecent)));
check(why(iNoAi) === "ai_not_run", "SHO-446: an item the photo check never ran on says ai_not_run", String(why(iNoAi)));
check(!!(await as(SELLER, `SELECT * FROM public.shops_admin_pending_items()`)).err, "SHO-446: a member still cannot read the queue");

// SHO-451
await q(`INSERT INTO public.category_suggestions (user_id, suggested_in, suggestion, normalized) VALUES ($1, 'shops', 'Candles', 'candles'), ($2, 'shops', 'Test cat', 'test cat'), (NULL, 'jobs', 'Gone', 'gone')`, [SELLER, TESTER]);
const sug = await as(ADMIN, `SELECT suggestion, is_seed FROM public.admin_list_category_suggestions('pending')`);
const seedOf = (s) => sug.rows?.find((r) => r.suggestion === s)?.is_seed;
check(!sug.err && sug.rows.length === 3, "SHO-451: every pending suggestion is still listed", sug.err ?? String(sug.rows?.length));
check(seedOf("Test cat") === true, "SHO-451: a test account's suggestion is marked test", String(seedOf("Test cat")));
check(seedOf("Candles") === false, "SHO-451: a real member's suggestion is not", String(seedOf("Candles")));
check(seedOf("Gone") === false, "SHO-451: a deleted account's suggestion is not test (never null)", String(seedOf("Gone")));
check(!!(await as(SELLER, `SELECT * FROM public.admin_list_category_suggestions('pending')`)).err, "SHO-451: a member still cannot read the list");

// SHO-455
const order = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id) VALUES ($1, $2) RETURNING id`, [BUYER, SELLER]))[0].id;
const give = async (u, side, reason) => (await q(`SELECT public.shop_give_strike($1, $2, $3, $4) AS id`, [u, side, reason, order]))[0].id;
const first = await give(SELLER, "shop", "problem_shop_fault");
const second = await give(SELLER, "shop", "admin_strike");
const shopStrikes = (await q(`SELECT count(*)::int AS c FROM public.shop_strikes WHERE user_id = $1 AND order_id = $2`, [SELLER, order]))[0].c;
const shopNotices = (await q(`SELECT count(*)::int AS c FROM public.notices WHERE user_id = $1 AND title = 'Shops strike'`, [SELLER]))[0].c;
check(!!first, "SHO-455: the first strike on an order is given");
check(second === null && shopStrikes === 1, "SHO-455: a second reason on the same order gives no second strike", `${second} / ${shopStrikes}`);
check(shopNotices === 1, "SHO-455: the shop gets one notice, not two", String(shopNotices));
check(!!(await give(BUYER, "buyer", "admin_strike")), "SHO-455: the other side of the same order can still get its own strike");
await q(`UPDATE public.shop_strikes SET removed_at = now() WHERE id = $1`, [first]);
check(!!(await give(SELLER, "shop", "admin_strike")), "SHO-455: after the strike is removed, an admin can give one again");
const other = (await q(`INSERT INTO public.shop_orders (buyer_id, seller_id) VALUES ($1, $2) RETURNING id`, [BUYER, SELLER]))[0].id;
check(!!(await q(`SELECT public.shop_give_strike($1, 'shop', 'problem_shop_fault', $2) AS id`, [SELLER, other]))[0].id, "SHO-455: a different order still gives its own strike");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
