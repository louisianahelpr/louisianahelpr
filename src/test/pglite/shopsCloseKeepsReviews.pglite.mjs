#!/usr/bin/env node
/**
 * PGlite proof for 20261207103734_shops_close_keeps_reviews.sql (SHO-036, fix queue 12-03 Q1-08).
 *
 *   node src/test/pglite/shopsCloseKeepsReviews.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsCloseKeepsReviews.pglite.mjs # RED: the definitions before it
 *   OWNER_FIX=skip node src/test/pglite/shopsCloseKeepsReviews.pglite.mjs     # RED: without 20261207111018 the owner
 *                                                                             # still browses and opens a closed shop
 *   REASON_FIX=skip node src/test/pglite/shopsCloseKeepsReviews.pglite.mjs    # RED: without 20261207112408 a request the
 *                                                                             # close withdrew reads as the buyer's own
 *
 * Close then open again keeps the same shop id, its reviews and its buyer chats. The closed shop shows to no one
 * but its owner (shop_state_ok, shop_state_ok_for, shop_visible_to) and shops_my_shop_id answers NULL. Open custom
 * requests close as 'withdrawn' and each buyer is told. The owner too no longer finds it: shops_browse leaves it out and
 * shops_get_shop refuses it (20261207111018, the review's fix); live items come down as 'withdrawn'; photos and followers are
 * removed as before. Open orders, an open problem report and a pending payout each refuse the close.
 * 20261207112408 (the second review): the close marks its requests closed_reason = 'shop_closed' and
 * shops_my_custom_requests returns it on both sides, so the list never says the buyer withdrew it; live_at clears.
 *
 * Stubbed, and said so: tables cut to the columns read (with the real ON DELETE CASCADE / SET NULL foreign keys, so
 * the "before" run shows the cascade); auth.uid() from a setting; require_feature, is_caller_banned,
 * shops_assert_owner_eligible, declutter_area_label_problem, are_users_blocked, seed rules, standing and the feature
 * switches are fixed stubs; declutter_notify writes to a table. The "before" definitions are read out of the
 * migrations that last defined them.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261207103734_shops_close_keeps_reviews.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const OWNER_FIX = MIG_DIR + "20261207111018_shops_closed_left_out_for_owner.sql";
const skipOwnerFix = skip || process.env.OWNER_FIX === "skip";
const REASON_FIX = MIG_DIR + "20261207112408_shops_close_request_reason.sql";
const skipReasonFix = skip || process.env.REASON_FIX === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0d-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BUYER = U(2), BUYER2 = U(3), SHOP = U(10);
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
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL UNIQUE, name text, about text,
  category text, parishes_served text[], area_label text, storefront boolean, pin_lat numeric, pin_lng numeric,
  offers_selling boolean, offers_quotes boolean, sos_number text, sos_verified_at timestamptz, sos_verified_by uuid,
  is_seed boolean NOT NULL DEFAULT false, hidden_at timestamptz, paused boolean NOT NULL DEFAULT false,
  sos_check_result text, hidden_reason text, instagram_url text, facebook_url text, tiktok_url text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_categories (slug text PRIMARY KEY, label text, group_slug text);
INSERT INTO public.shop_categories VALUES ('bakery', 'Bakery', 'food');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE, stars int);
CREATE TABLE public.shop_talks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE, buyer_id uuid);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE, buyer_id uuid, status text,
  closed_at timestamptz, updated_at timestamptz, description text DEFAULT 'A cake', wanted_date date,
  payment_plan text DEFAULT 'full_hold', quote_cents int, quote_note text, ready_from date, quoted_at timestamptz,
  expires_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE, owner_id uuid, status text, updated_at timestamptz, title text,
  live_at timestamptz);
CREATE TABLE public.shop_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE, owner_id uuid, storage_path text,
  photo_kind text DEFAULT 'logo', position int DEFAULT 0);
CREATE TABLE public.shop_hours (shop_id uuid REFERENCES public.shops(id) ON DELETE CASCADE, weekday int, opens_local time, closes_local time);
CREATE TABLE public.shop_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.shop_items(id) ON DELETE CASCADE, owner_id uuid, storage_path text);
CREATE TABLE public.shop_follows (user_id uuid, shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid REFERENCES public.shops(id) ON DELETE SET NULL, status text);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  problem_at timestamptz, confirmed_at timestamptz);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid REFERENCES public.shop_orders(id), status text);
CREATE TABLE public.notes (user_id uuid, title text, body text, link text, actor uuid);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.declutter_area_label_problem(text, text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.seed_hidden_for(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owner_in_good_standing(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.feature_enabled_for(text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '[]'::jsonb $f$;
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql
  AS $f$ SELECT NULL::numeric, 0 $f$;
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_takes_orders(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_actor uuid)
  RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_user, p_title, p_body, p_link, p_actor) $f$;
`);
// The definitions before this migration (each one's newest CREATE before it).
await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shop_state_ok"));
await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shop_publicly_visible"));
await db.exec(fnFrom("20261203181624_shop_state_ok_for_no_viewer_refuses.sql", "shop_state_ok_for"));
await db.exec(fnFrom("20261114233422_shops_test_accounts_see_test_shops.sql", "shop_visible_to"));
await db.exec(fnFrom("20261017061155_shops_profiles.sql", "shops_my_shop_id"));
await db.exec(fnFrom("20261017061155_shops_profiles.sql", "shops_save_my_shop"));
await db.exec(fnFrom("20261103083559_shops_declutter_owner_actions_not_found_is_404.sql", "shops_close_my_shop"));
await db.exec(fnFrom("20261018164442_shops_orders_checkout.sql", "shops_refuse_delete_with_open_orders"));
await db.exec(fnFrom("20261112203620_shops_browse_searches_item_titles.sql", "shops_browse"));
await db.exec(fnFrom("20261206213619_shops_get_shop_category_label.sql", "shops_get_shop"));
await db.exec(fnFrom("20261206213618_shops_custom_price_ready_from.sql", "shops_my_custom_requests"));
await db.exec(`CREATE TRIGGER trg_shops_refuse_delete_with_open_orders BEFORE DELETE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.shops_refuse_delete_with_open_orders();`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
if (!skipOwnerFix) {
  const fix = readFileSync(OWNER_FIX, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(fix);
}
if (!skipReasonFix) {
  const fix = readFileSync(REASON_FIX, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(fix);
}
const as = async (uid, sql) => {
  await db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; }
};
const one = async (uid, sql) => { const r = await as(uid, sql); return r.error ? { error: r.error } : Object.values(r.rows[0] ?? {})[0]; };
const n = async (sql) => Number(Object.values((await db.query(sql)).rows[0])[0]);
const save = (name) => one(OWNER, `SELECT public.shops_save_my_shop('${name}', 'Pies', 'bakery', ARRAY['Lafayette'], 'Broussard',
  false, 30.15, -91.96, true, false, NULL)`);
try {
  await db.exec(`INSERT INTO public.shops (id, owner_id, name, category, area_label, pin_lat, pin_lng, offers_selling)
    VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes', 'bakery', 'Broussard', 30.15, -91.96, true);
  INSERT INTO public.shop_reviews (shop_id, stars) VALUES ('${SHOP}', 1), ('${SHOP}', 2), ('${SHOP}', 5);
  INSERT INTO public.shop_talks (shop_id, buyer_id) VALUES ('${SHOP}', '${BUYER}');
  INSERT INTO public.shop_custom_requests (shop_id, buyer_id, status) VALUES
    ('${SHOP}', '${BUYER}', 'requested'), ('${SHOP}', '${BUYER2}', 'quoted'), ('${SHOP}', '${BUYER}', 'declined');
  INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status, closed_at) VALUES
    ('${U(40)}', '${SHOP}', '${BUYER2}', 'withdrawn', now());
  INSERT INTO public.shop_items (id, shop_id, owner_id, status) VALUES
    ('${U(20)}', '${SHOP}', '${OWNER}', 'live'), ('${U(21)}', '${SHOP}', '${OWNER}', 'draft'), ('${U(22)}', '${SHOP}', '${OWNER}', 'pending_review');
  UPDATE public.shop_items SET live_at = now() WHERE id = '${U(20)}';
  INSERT INTO public.shop_photos (shop_id, owner_id, storage_path) VALUES ('${SHOP}', '${OWNER}', '${OWNER}/shops/logo.jpg');
  INSERT INTO public.shop_item_photos (item_id, owner_id, storage_path) VALUES ('${U(20)}', '${OWNER}', '${OWNER}/shops/pie.jpg');
  INSERT INTO public.shop_follows VALUES ('${BUYER}', '${SHOP}');`);

  // Refusals first: an open order, an open problem report, a pending payout.
  await db.exec(`INSERT INTO public.shop_orders (id, shop_id, status) VALUES ('${U(30)}', '${SHOP}', 'held')`);
  const r1 = await one(OWNER, `SELECT public.shops_close_my_shop()`);
  check(/shop_has_open_orders/.test(r1?.error ?? ""), "SHO-036 an open order refuses the close (shop_has_open_orders)", JSON.stringify(r1));
  await db.exec(`UPDATE public.shop_orders SET status = 'handed_over' WHERE id = '${U(30)}';
    INSERT INTO public.shop_handovers VALUES ('${U(30)}', now(), NULL)`);
  const r2 = await one(OWNER, `SELECT public.shops_close_my_shop()`);
  check(/shop_has_unsettled_orders/.test(r2?.error ?? ""), "SHO-036 a buyer's open problem report refuses the close", JSON.stringify(r2));
  await db.exec(`UPDATE public.shop_handovers SET confirmed_at = now(); INSERT INTO public.shop_payouts (order_id, status) VALUES ('${U(30)}', 'pending')`);
  const r3 = await one(OWNER, `SELECT public.shops_close_my_shop()`);
  check(/shop_has_unsettled_orders/.test(r3?.error ?? ""), "SHO-036 a payout still pending refuses the close", JSON.stringify(r3));
  await db.exec(`UPDATE public.shop_payouts SET status = 'succeeded'`);

  // Before the close the owner finds their own shop (so the checks after it are not vacuous).
  const browseIds = async (uid) => { const r = await as(uid, `SELECT id::text FROM public.shops_browse(NULL, NULL)`); return r.error ? r : r.rows.map((x) => x.id); };
  const ownBefore = await browseIds(OWNER);
  check(Array.isArray(ownBefore) && ownBefore.includes(SHOP), "before the close the owner's shops_browse lists their shop", JSON.stringify(ownBefore));
  const getBefore = await one(OWNER, `SELECT public.shops_get_shop('${SHOP}')`);
  check(getBefore?.id === SHOP && getBefore?.mine === true, "before the close shops_get_shop opens it for the owner (mine)", JSON.stringify(getBefore));

  // The close.
  const paths = await one(OWNER, `SELECT public.shops_close_my_shop() AS p`);
  check(Array.isArray(paths) && paths.length === 2, "the close returns the page photo and item photo paths for removal", JSON.stringify(paths));
  check(await n(`SELECT count(*) FROM public.shops WHERE id = '${SHOP}' AND closed_at IS NOT NULL AND paused`) === 1,
    "SHO-036 the shop row is kept, closed and paused (no DELETE)");
  check(await n(`SELECT count(*) FROM public.shop_reviews WHERE shop_id = '${SHOP}'`) === 3, "SHO-036 its 3 reviews are kept");
  check(await n(`SELECT count(*) FROM public.shop_talks WHERE shop_id = '${SHOP}'`) === 1, "SHO-036 the buyer's chat is kept");
  check(await n(`SELECT count(*) FROM public.shop_orders WHERE shop_id = '${SHOP}'`) === 1, "SHO-036 the old order still points at the shop");
  check(await n(`SELECT count(*) FROM public.shop_custom_requests WHERE shop_id = '${SHOP}' AND status = 'withdrawn' AND closed_at IS NOT NULL`) === 3
     && await n(`SELECT count(*) FROM public.shop_custom_requests WHERE status = 'declined'`) === 1,
    "SHO-036 the two open custom requests close as withdrawn; a finished one is left alone");
  const notes = (await db.query(`SELECT user_id::text u, title, body FROM public.notes ORDER BY u`)).rows;
  check(notes.length === 2 && notes.every((x) => x.title === "Custom order request closed" && /Bayou Bakes closed its shop/.test(x.body) && /Nothing was charged\./.test(x.body)),
    "SHO-036 each buyer with an open request is told, once", JSON.stringify(notes));
  const items = Object.fromEntries((await db.query(`SELECT id::text, status FROM public.shop_items`)).rows.map((x) => [x.id, x.status]));
  check(items[U(20)] === "withdrawn" && items[U(22)] === "withdrawn" && items[U(21)] === "draft",
    "SHO-036 live and in-review items come down as withdrawn (kept); a draft stays a draft", JSON.stringify(items));
  check(await n(`SELECT count(*) FROM public.shop_items WHERE live_at IS NOT NULL`) === 0,
    "SHO-036 review: the items the close withdrew lose live_at, as shops_withdraw_item does");
  // The second review's blocking finding: each side's list must say the shop closed it, never "you withdrew it".
  const reasons = async (uid) => {
    const r = await one(uid, `SELECT public.shops_my_custom_requests()`);
    return Array.isArray(r) ? Object.fromEntries(r.map((x) => [`${x.role}:${x.status}:${x.id === U(40) ? "own" : "close"}`, x.closed_reason ?? null])) : r;
  };
  const buyerSees = (await one(BUYER2, `SELECT public.shops_my_custom_requests()`)) ?? [];
  const closedByShop = Array.isArray(buyerSees) ? buyerSees.filter((x) => x.status === "withdrawn" && x.id !== U(40)) : [];
  const ownWithdraw = Array.isArray(buyerSees) ? buyerSees.find((x) => x.id === U(40)) : undefined;
  check(closedByShop.length === 1 && closedByShop[0].closed_reason === "shop_closed",
    "SHO-036 review: the buyer's list marks the request the close withdrew closed_reason = shop_closed", JSON.stringify(buyerSees));
  check(ownWithdraw !== undefined && (ownWithdraw.closed_reason ?? null) === null,
    "a request the buyer withdrew themselves has no closed_reason (still reads as theirs)", JSON.stringify(ownWithdraw));
  const r1Buyer = await reasons(BUYER);
  check(r1Buyer["buyer:withdrawn:close"] === "shop_closed" && r1Buyer["buyer:declined:close"] === null,
    "SHO-036 review: the first buyer's withdrawn row says shop_closed; the declined one has no reason", JSON.stringify(r1Buyer));
  check(await n(`SELECT count(*) FROM public.shop_photos`) === 0 && await n(`SELECT count(*) FROM public.shop_item_photos`) === 0,
    "photos are removed, as before");
  check(await n(`SELECT count(*) FROM public.shop_follows`) === 0, "followers are removed, as before");

  // Nobody else sees it; the owner has no shop.
  check((await one(BUYER, `SELECT public.shop_state_ok('${SHOP}')`)) === false, "SHO-036 shop_state_ok: a closed shop is not shown (members, REST, link page)");
  check((await one(BUYER, `SELECT public.shop_publicly_visible('${SHOP}')`)) === false, "SHO-036 shop_publicly_visible is false");
  check((await one(BUYER, `SELECT public.shop_visible_to('${SHOP}', '${BUYER}')`)) === false, "SHO-036 shop_visible_to: a member does not see it (browse)");
  check((await one(BUYER, `SELECT public.shop_state_ok_for('${SHOP}', '${BUYER}')`)) === false, "SHO-036 shop_state_ok_for: its chats are closed to new messages");
  check((await one(OWNER, `SELECT public.shop_visible_to('${SHOP}', '${OWNER}')`)) === true, "the owner still reads their own row");
  check((await one(OWNER, `SELECT public.shops_my_shop_id()`)) === null, "SHO-036 shops_my_shop_id answers NULL, so the app offers Open a shop");
  // The review's finding: the owner as viewer. shop_visible_to's owner branch still answers true, so each read checks.
  const ownAfter = await browseIds(OWNER);
  check(Array.isArray(ownAfter) && !ownAfter.includes(SHOP), "SHO-036 shops_browse leaves the closed shop out of its owner's own list", JSON.stringify(ownAfter));
  const getAfter = await one(OWNER, `SELECT public.shops_get_shop('${SHOP}')`);
  check(/shop_not_found/.test(getAfter?.error ?? ""), "SHO-036 shops_get_shop refuses the closed shop to its owner (shop_not_found)", JSON.stringify(getAfter));
  const again = await one(OWNER, `SELECT public.shops_close_my_shop()`);
  check(/shop_not_found/.test(again?.error ?? ""), "closing twice reads as not found", JSON.stringify(again));

  // Open again: the same shop, with its reviews.
  const reopened = await save("Bayou Bakes");
  check(reopened === SHOP, "SHO-036 opening again keeps the same shop id", JSON.stringify(reopened));
  check(await n(`SELECT count(*) FROM public.shop_reviews WHERE shop_id = '${SHOP}'`) === 3, "SHO-036 after reopening, the review count is still 3");
  check(await n(`SELECT count(*) FROM public.shops WHERE id = '${SHOP}' AND closed_at IS NULL AND NOT paused`) === 1,
    "SHO-036 reopening clears closed_at and the pause the close set");
  check((await one(BUYER, `SELECT public.shop_state_ok('${SHOP}')`)) === true, "the reopened shop shows again");
  check((await one(OWNER, `SELECT public.shops_my_shop_id()`)) === SHOP, "shops_my_shop_id answers the same id");
  const ownReopened = await browseIds(OWNER);
  check(Array.isArray(ownReopened) && ownReopened.includes(SHOP), "the reopened shop is back in its owner's shops_browse", JSON.stringify(ownReopened));
  check((await one(OWNER, `SELECT public.shops_get_shop('${SHOP}')`))?.mine === true, "the reopened shop opens for its owner again");
  const ownerSees = (await one(OWNER, `SELECT public.shops_my_custom_requests()`)) ?? [];
  const ownerClosed = Array.isArray(ownerSees) ? ownerSees.filter((x) => x.role === "shop" && x.status === "withdrawn") : [];
  check(ownerClosed.length === 3 && ownerClosed.filter((x) => x.closed_reason === "shop_closed").length === 2
     && (ownerClosed.find((x) => x.id === U(40))?.closed_reason ?? null) === null,
    "SHO-036 review: after reopening, the owner's list marks the two the close withdrew shop_closed, not the buyer's own",
    JSON.stringify(ownerClosed.map((x) => [x.id, x.closed_reason])));
  // An open shop's own pause is left as it is by a save.
  await db.exec(`UPDATE public.shops SET paused = true WHERE id = '${SHOP}'`);
  await save("Bayou Bakes");
  check(await n(`SELECT count(*) FROM public.shops WHERE id = '${SHOP}' AND paused`) === 1, "a save of an open, paused shop keeps it paused");

  const acl = Object.fromEntries((await db.query(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN
    ('shops_close_my_shop','shops_my_shop_id','shops_save_my_shop','shop_state_ok','shop_state_ok_for','shop_visible_to',
     'shops_browse','shops_get_shop','shops_my_custom_requests')`)).rows.map((x) => [x.proname, x.a]));
  check(["shops_close_my_shop", "shops_my_shop_id", "shops_save_my_shop", "shops_browse", "shops_get_shop", "shops_my_custom_requests"].every((f) => /authenticated=X/.test(acl[f]) && !/anon=/.test(acl[f])),
    "grants: the six RPCs run for authenticated, never anon", JSON.stringify(acl));
  check(["shop_state_ok", "shop_state_ok_for", "shop_visible_to"].every((f) => !/authenticated=X/.test(acl[f]) && !/anon=/.test(acl[f]) && /service_role=X/.test(acl[f])),
    "grants: the three helpers stay service_role only", JSON.stringify(acl));
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
