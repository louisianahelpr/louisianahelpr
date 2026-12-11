#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-53: 20261209210000_q4_53_declutter_offers_bundles_recheck.sql, applied
 * 3x for replay-safety.
 *   DEC-087  a saver offer / auto-liker offer row rings no per-saver bell; declutter_send_saver_offer rings one bell,
 *            credited to the seller; an ordinary offer still rings its buyer's bell.
 *   DEC-351  a big edit (live -> pending_review re-check) keeps the listing's open trade offer and free ask; a FLAGGED
 *            re-check closes both, with honest words; a real take-down (withdrawn) still closes them.
 *   DEC-093  accept on a listing in its re-check raises item_in_review (not item_not_available); a clean re-check gives
 *            open offers the time the check took; the "Listing updated" notice opens the offer in Buying.
 *   DEC-092  declutter_my_bundle_buyer_names gives the seller "Ann B." for each open ask, and the buyer nothing.
 *   DEC-085  pausing and blocking record close_reason ('paused', 'blocked'); declutter_my_offers returns it; a reopened
 *            offer carries none.
 *   DEC-091  a block closes the pair's open bundle ask (no notice, seller's notice retired); pausing an item marks it
 *            unavailable, and the ask closes with a notice naming the item once nothing is left; withdraw tells the
 *            seller and retires their notice; the sweep names the items and tells the seller once.
 *
 *   node src/test/pglite/fixQueueQ453.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ453.pglite.mjs  # RED: each function's previous newest CREATE
 *
 * Real (verbatim from the migration, or from its previous file with NEW_MIGRATION=skip): every function the migration
 * restates, and declutter_void_swaps (20261108195151). Stubbed, and said so: tables cut to the columns read; auth.uid
 * and declutter_assert_member from request.uid; require_feature / feature checks always on; is_caller_banned,
 * declutter_seller_out, declutter_member_out, member_under_18, are_users_blocked false; declutter_names_hidden false;
 * member_display_name returns the first word + initial; admin_activity_notice / declutter_notify record rows (notify
 * stores declutter.notice_ref, as declutter_notify_strict does). pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261209210000_q4_53_declutter_offers_bundles_recheck.sql";
const OLD = {
  admin_activity_on_declutter_offer: "20261112061000_admin_activity_bell.sql",
  declutter_send_saver_offer: "20261203181503_declutter_pay_window_and_buyer_price_notices.sql",
  declutter_edit_listing: "20261103224137_q2390_edit_manage_offer_draft_wanted_reply_not_found_is_404.sql",
  declutter_items_void_swaps: "20261108195151_declutter_trades_fixes.sql",
  declutter_free_requests_close_on_item_change: "20261030064021_declutter_free_requests.sql",
  declutter_record_ai_check: "20261207110215_declutter_check_alerts_open_admin_declutter.sql",
  declutter_respond_offer: "20261203181503_declutter_pay_window_and_buyer_price_notices.sql",
  declutter_close_offers_across_block: "20261204004921_declutter_free_items_porch_and_banned_askers.sql",
  declutter_request_bundle: "20261120184430_declutter_no_id_no_setup_fee.sql",
  declutter_withdraw_bundle: "20261104103528_declutter_bundle_request.sql",
  declutter_bundle_sweep: "20261104103528_declutter_bundle_request.sql",
  declutter_pause_listing: "20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql",
  declutter_my_offers: "20261112010100_declutter_names_hidden_across_block_or_ban.sql",
};
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: each function's previous newest CREATE (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/i)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag}`, open + tag.length + 3) + tag.length) + ";";
}
const U = (n) => `4a530000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), BUYER2 = U(3), SAVER = U(4);
const ITEM = U(11), ITEM2 = U(12), OFFERED = U(13), FREE = U(14);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.feature_enabled_for_user(p text, u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$;
  CREATE FUNCTION public.declutter_buyer_fee_cents(c integer) RETURNS integer LANGUAGE sql AS $f$ SELECT 70 $f$;
  CREATE FUNCTION public.declutter_price_text(c integer) RETURNS text LANGUAGE sql AS $f$ SELECT '$' || (c / 100)::text $f$;
  CREATE FUNCTION public.member_display_name(n text, x text DEFAULT NULL) RETURNS text LANGUAGE sql
    AS $f$ SELECT split_part(n, ' ', 1) || ' ' || left(split_part(n, ' ', 2), 1) || '.' $f$;
  CREATE FUNCTION public.admin_activity_name(u uuid) RETURNS text LANGUAGE plpgsql
    AS $f$ BEGIN RETURN COALESCE((SELECT split_part(full_name, ' ', 1) FROM public.profiles WHERE user_id = u), 'A member'); END $f$;
  CREATE FUNCTION public.admin_activity_money(c integer) RETURNS text LANGUAGE sql AS $f$ SELECT '$' || (c / 100)::text $f$;
  CREATE TABLE public.bell (actor uuid, other uuid, kind text, title text, message text, link text);
  CREATE FUNCTION public.admin_activity_notice(a uuid, o uuid, k text, t text, m text, l text, b text DEFAULT NULL) RETURNS text
    LANGUAGE sql AS $f$ INSERT INTO public.bell VALUES (a, o, k, t, m, l); SELECT 'sent' $f$;
  CREATE FUNCTION public.declutter_notice_ref(p uuid) RETURNS void LANGUAGE sql
    AS $f$ SELECT set_config('declutter.notice_ref', COALESCE(p::text, ''), true) $f$;
  CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, title text, message text, link text,
    declutter_ref uuid, read boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql AS $f$ BEGIN
      INSERT INTO public.notifications (user_id, title, message, link, declutter_ref)
      VALUES (u, ti, m, l, NULLIF(current_setting('declutter.notice_ref', true), '')::uuid);
      PERFORM set_config('declutter.notice_ref', '', true);
    END $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean DEFAULT false, ban_status text,
    auto_suspended_until timestamptz);
  INSERT INTO public.profiles (user_id, full_name) VALUES ('${SELLER}', 'Sam Seller'), ('${BUYER}', 'Ann Buyer'),
    ('${BUYER2}', 'Bea Buyer'), ('${SAVER}', 'Sue Saver');
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text, description text,
    category text, condition_stars integer, delivery_size text, handovers text[], porch_ok boolean, price_cents integer,
    current_price_cents integer, accepts_offers boolean DEFAULT true, seller_hidden boolean NOT NULL DEFAULT false,
    is_seed boolean NOT NULL DEFAULT false, live_at timestamptz, admin_approved_at timestamptz, submitted_at timestamptz,
    updated_at timestamptz);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text,
    floor_price_cents integer, updated_at timestamptz);
  CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid);
  CREATE TABLE public.declutter_tax_attestations (item_id uuid PRIMARY KEY, seller_id uuid, bought_for_personal_use boolean,
    not_in_the_business boolean, not_a_frequent_seller boolean, keeps_item_until_handover boolean, attested_at timestamptz);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    amount_cents integer, status text NOT NULL DEFAULT 'open', awaiting text, respond_by timestamptz, counter_count integer DEFAULT 0,
    wanted_id uuid, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false, is_seed boolean NOT NULL DEFAULT false,
    voided_by_line uuid, closed_at timestamptz, updated_at timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text, amount_cents integer);
  CREATE TABLE public.declutter_watchlist (item_id uuid, user_id uuid, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_saver_offer_sends (id uuid PRIMARY KEY, item_id uuid, seller_id uuid, percent_off integer,
    amount_cents integer, price_cents integer, sent_count integer, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_swap_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, offered_item_id uuid,
    buyer_id uuid, seller_id uuid, status text NOT NULL DEFAULT 'open', is_seed boolean DEFAULT false, closed_at timestamptz,
    updated_at timestamptz);
  CREATE TABLE public.declutter_free_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, requester_id uuid,
    seller_id uuid, status text NOT NULL DEFAULT 'open', closed_at timestamptz);
  CREATE TABLE public.declutter_bundle_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid,
    status text NOT NULL DEFAULT 'open', respond_by timestamptz, is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now(),
    closed_at timestamptz);
  CREATE TABLE public.declutter_bundle_request_items (request_id uuid, item_id uuid, price_cents integer, outcome text, line_id uuid,
    PRIMARY KEY (request_id, item_id));
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
  CREATE TABLE public.declutter_wanted (id uuid PRIMARY KEY, user_id uuid, status text);
  CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY); -- only its row type is read when the function is created
  CREATE TABLE public.declutter_haul_aways (id uuid PRIMARY KEY); -- only its row type is read when the function is created
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
`);
await db.exec(fnFrom("20261108195151_declutter_trades_fixes.sql", "declutter_void_swaps"));
if (skip) await db.exec("ALTER TABLE public.declutter_offers ADD COLUMN close_reason text");
if (skip) for (const [name, file] of Object.entries(OLD)) await db.exec(fnFrom(file, name));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));
// The triggers that already exist on prod (the migration restates their functions; the bundle one it creates).
await db.exec(`
  CREATE TRIGGER trg_admin_activity_declutter_offer AFTER INSERT ON public.declutter_offers
    FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_declutter_offer();
  CREATE TRIGGER declutter_items_void_swaps AFTER UPDATE OF status, seller_hidden, current_price_cents ON public.declutter_items
    FOR EACH ROW EXECUTE FUNCTION public.declutter_items_void_swaps();
  CREATE TRIGGER declutter_free_requests_close_on_item_change AFTER UPDATE OF status, current_price_cents ON public.declutter_items
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.current_price_cents IS DISTINCT FROM NEW.current_price_cents)
    EXECUTE FUNCTION public.declutter_free_requests_close_on_item_change();
  CREATE TRIGGER declutter_close_offers_across_block AFTER INSERT ON public.user_blocks
    FOR EACH ROW EXECUTE FUNCTION public.declutter_close_offers_across_block();
`);

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => {
  await db.exec(`SET request.uid = '${uid}'`);
  try { return await q(sql, p); } finally { await db.exec("RESET request.uid"); }
};
const err = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };
const told = async (user) => q("SELECT title, message, link, declutter_ref, read FROM public.notifications WHERE user_id = $1 ORDER BY id", [user]);
const clearTold = () => db.exec("DELETE FROM public.notifications; DELETE FROM public.bell");
const item = (id, title, price, extra = "") => db.exec(`INSERT INTO public.declutter_items (id, seller_id, status, title, description,
  category, condition_stars, delivery_size, handovers, porch_ok, price_cents, current_price_cents, live_at, submitted_at, updated_at)
  VALUES ('${id}', '${SELLER}', 'live', '${title}', 'Sturdy.', 'furniture', 5, 'medium', ARRAY['porch'], true, ${price}, ${price},
  now() - interval '2 days', now() - interval '2 days', now()) ${extra};
  INSERT INTO public.declutter_item_private (item_id, ai_checked_at) VALUES ('${id}', now() - interval '2 days');
  INSERT INTO public.declutter_item_photos (item_id) VALUES ('${id}');`);

// ---------- DEC-087 ----------
await item(ITEM, "Lamp", 4000);
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
  VALUES ('${ITEM}', '${BUYER}', '${SELLER}', 3000, 'seller', now() + interval '48 hours')`);
let bells = await q("SELECT * FROM public.bell");
check(bells.length === 1 && bells[0].actor === BUYER && /^Ann offered \$30 for Lamp$/.test(bells[0].message),
  "[keep] DEC-087: an ordinary offer still rings the buyer's bell", bells);
await clearTold();
await db.exec(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, auto_liker)
  VALUES ('${ITEM}', '${BUYER2}', '${SELLER}', 3600, true)`);
check((await q("SELECT * FROM public.bell")).length === 0, "[fix] DEC-087: an automatic offer to a new liker rings no bell as if they offered");
await db.exec(`DELETE FROM public.declutter_offers WHERE buyer_id = '${BUYER2}'`);
await db.exec(`INSERT INTO public.declutter_watchlist (item_id, user_id) VALUES ('${ITEM}', '${SAVER}'), ('${ITEM}', '${BUYER2}')`);
await clearTold();
const sent = await as(SELLER, `SELECT public.declutter_send_saver_offer('${ITEM}', NULL, 3600) AS r`);
check(sent[0].r.sent === 2, "[keep] DEC-087: the send reaches both savers", sent);
bells = await q("SELECT * FROM public.bell");
check(bells.length === 1 && bells[0].actor === SELLER && bells[0].kind === "declutter_saver_offer"
  && bells[0].message === "Sam offered Lamp to 2 savers at $36" && bells[0].link === `/declutter/item/${ITEM}`,
  "[fix] DEC-087: one bell for the send, credited to the seller, naming item, count and price", bells);

// ---------- DEC-351 + DEC-093: a big edit ----------
await db.exec(`DELETE FROM public.declutter_offers WHERE buyer_id IN ('${SAVER}', '${BUYER2}')`);
await item(OFFERED, "Rug", 2000);
await item(FREE, "Free crib", 0);
await db.exec(`INSERT INTO public.declutter_swap_offers (item_id, offered_item_id, buyer_id, seller_id)
  VALUES ('${ITEM}', '${OFFERED}', '${BUYER2}', '${SELLER}');
  INSERT INTO public.declutter_free_requests (item_id, requester_id, seller_id) VALUES ('${FREE}', '${BUYER2}', '${SELLER}');
  UPDATE public.declutter_offers SET respond_by = now() + interval '1 hour' WHERE item_id = '${ITEM}';`);
const offerId = (await q(`SELECT id FROM public.declutter_offers WHERE item_id = '${ITEM}' AND buyer_id = '${BUYER}'`))[0].id;
await clearTold();
const editSql = (id, title) => `SELECT public.declutter_edit_listing('${id}', '${title}', 'Sturdy.', 'furniture', 5, 'medium',
  ARRAY['porch'], true, true, true, true) AS r`;
const r1 = await as(SELLER, editSql(ITEM, "Brass lamp"));
const r2 = await as(SELLER, editSql(FREE, "Free baby crib"));
check(r1[0].r === "pending_review" && r2[0].r === "pending_review", "[keep] DEC-351: a title change sends both listings to their re-check");
const swap = await q("SELECT status FROM public.declutter_swap_offers");
const ask = await q("SELECT status FROM public.declutter_free_requests");
check(swap[0].status === "open", "[fix] DEC-351: the trade offer stays open through the re-check", swap);
check(ask[0].status === "open", "[fix] DEC-351: the free ask stays open through the re-check", ask);
const buyer2Told = await told(BUYER2);
check(buyer2Told.length === 0, "[fix] DEC-351: the trader and asker get no false 'no longer available' notice", buyer2Told);
const editTold = await told(BUYER);
check(editTold.length === 1 && editTold[0].link === "/declutter?tab=buying" && editTold[0].declutter_ref === offerId,
  "[fix] DEC-093: 'Listing updated' opens the buyer's offer in Buying (tab link + the offer's ref), not a hidden item page", editTold);

// DEC-093: accepting while it is being checked.
const accept = await err(() => as(SELLER, `SELECT public.declutter_respond_offer('${offerId}', 'accept', NULL)`));
check(accept === "item_in_review", "[fix] DEC-093: Accept during the re-check says item_in_review, not item_not_available", accept);

// DEC-093: a clean re-check gives the offers the time the check took.
await db.exec(`UPDATE public.declutter_items SET submitted_at = now() - interval '3 hours' WHERE id = '${ITEM}'`);
const before = (await q(`SELECT respond_by FROM public.declutter_offers WHERE id = '${offerId}'`))[0].respond_by;
await q(`SELECT public.declutter_record_ai_check('${ITEM}', '${SELLER}', (SELECT array_agg(id) FROM public.declutter_item_photos WHERE item_id = '${ITEM}'),
  'Brass lamp', 'Sturdy.', 'furniture', NULL)`);
const after = await q(`SELECT o.respond_by, o.status, i.status AS item_status FROM public.declutter_offers o JOIN public.declutter_items i ON i.id = o.item_id WHERE o.id = '${offerId}'`);
const gained = (new Date(after[0].respond_by) - new Date(before)) / 3600e3;
check(after[0].item_status === "live" && after[0].status === "open", "[keep] DEC-093: a clean re-check puts it back live, offer open", after);
check(gained > 2.9 && gained < 3.1, "[fix] DEC-093: the open offer gets back the ~3 hours the check took", gained);
check((await q("SELECT status FROM public.declutter_swap_offers"))[0].status === "open", "[fix] DEC-351: the trade offer is still open after a clean re-check");

// DEC-351: a FLAGGED re-check closes the free ask with the real reason.
await clearTold();
await q(`SELECT public.declutter_record_ai_check('${FREE}', '${SELLER}', (SELECT array_agg(id) FROM public.declutter_item_photos WHERE item_id = '${FREE}'),
  'Free baby crib', 'Sturdy.', 'furniture', 'recalled item')`);
const flaggedAsk = await q("SELECT status FROM public.declutter_free_requests");
const flaggedTold = await told(BUYER2);
check(flaggedAsk[0].status === "expired" && flaggedTold.length === 1 && /was taken down for a check, so your ask is closed/.test(flaggedTold[0].message),
  "[fix] DEC-351: a flagged re-check closes the free ask and says why", { flaggedAsk, flaggedTold });

// DEC-351 (keep): a real take-down still closes the trade.
await db.exec(`UPDATE public.declutter_items SET status = 'withdrawn' WHERE id = '${ITEM}'`);
check((await q("SELECT status FROM public.declutter_swap_offers"))[0].status === "voided", "[keep] DEC-351: taking the listing down still closes its trade offer");

// ---------- DEC-091: bundle asks ----------
const A = U(21), B = U(22), C = U(23);
await item(A, "Chair", 1500); await item(B, "Table", 2500); await item(C, "Mirror", 1200);
await clearTold();
const ask1 = (await as(BUYER, `SELECT public.declutter_request_bundle(ARRAY['${A}', '${B}']::uuid[]) AS id`).catch((e) => [{ id: null, e: e.message }]))[0];
// declutter_request_bundle reads more than this world has; when it cannot run here, the ask is inserted as it would be.
let req1 = ask1.id;
if (!req1) {
  req1 = (await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ('${BUYER}', '${SELLER}', now() + interval '48 hours') RETURNING id`))[0].id;
  await db.exec(`INSERT INTO public.declutter_bundle_request_items (request_id, item_id, price_cents) VALUES ('${req1}', '${A}', 1500), ('${req1}', '${B}', 2500);
    SELECT public.declutter_notice_ref('${req1}'); SELECT public.declutter_notify('${SELLER}', 'new_offers', 'Bundle request', 'Ann B. wants 2 of your items', '/declutter?tab=selling', '${BUYER}');`);
}
await db.exec(`UPDATE public.declutter_items SET status = 'paused' WHERE id = '${A}'`);
let req = await q(`SELECT r.status, array_agg(bi.outcome ORDER BY bi.item_id) AS outcomes FROM public.declutter_bundle_requests r
  JOIN public.declutter_bundle_request_items bi ON bi.request_id = r.id WHERE r.id = '${req1}' GROUP BY r.status`);
check(req[0].status === "open" && req[0].outcomes[0] === "unavailable" && req[0].outcomes[1] === null,
  "[fix] DEC-091: pausing one item marks it unavailable on the open ask; the ask stays open for the rest", req);
await db.exec(`UPDATE public.declutter_items SET status = 'sold_elsewhere' WHERE id = '${B}'`);
req = await q(`SELECT status FROM public.declutter_bundle_requests WHERE id = '${req1}'`);
const closedTold = (await told(BUYER)).filter((n) => n.title === "Bundle request closed");
check(req[0].status === "declined" && closedTold.length === 1 && /^"Table" and the other items you asked for are no longer for sale/.test(closedTold[0].message),
  "[fix] DEC-091: with nothing left the ask closes and the buyer is told, naming the item", { req, closedTold });
const sellerNotice = (await told(SELLER)).filter((n) => n.title === "Bundle request");
check(sellerNotice.length === 1 && sellerNotice[0].read === true, "[fix] DEC-091: the seller's 'Bundle request' notice retires", sellerNotice);

// Withdraw: the seller is told and their notice retires.
const req2 = (await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ('${BUYER2}', '${SELLER}', now() + interval '48 hours') RETURNING id`))[0].id;
await db.exec(`INSERT INTO public.declutter_bundle_request_items (request_id, item_id, price_cents) VALUES ('${req2}', '${C}', 1200), ('${req2}', '${OFFERED}', 2000);
  SELECT public.declutter_notice_ref('${req2}'); SELECT public.declutter_notify('${SELLER}', 'new_offers', 'Bundle request', 'Bea B. wants 2', '/declutter?tab=selling', '${BUYER2}');`);
await as(BUYER2, `SELECT public.declutter_withdraw_bundle('${req2}')`);
const wTold = await told(SELLER);
const wOrig = wTold.filter((n) => n.declutter_ref === req2 && n.title === "Bundle request");
const wNew = wTold.filter((n) => n.title === "Bundle request taken back");
check(wNew.length === 1 && wNew[0].message === "Bea B. took back their bundle request, so there is nothing to answer.",
  "[fix] DEC-091: withdrawing tells the seller, by name", wTold);
check(wOrig.length === 1 && wOrig[0].read === true, "[fix] DEC-091: the withdrawn ask's notice retires", wOrig);

// Sweep: names the items to the buyer, tells the seller once.
await clearTold();
const req3 = (await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ('${BUYER2}', '${SELLER}', now() - interval '1 minute') RETURNING id`))[0].id;
await db.exec(`INSERT INTO public.declutter_bundle_request_items (request_id, item_id, price_cents) VALUES ('${req3}', '${C}', 1200), ('${req3}', '${OFFERED}', 2000)`);
await q("SELECT public.declutter_bundle_sweep()");
const sBuyer = await told(BUYER2), sSeller = await told(SELLER);
check(sBuyer.length === 1 && /bundle request for "Mirror" and 1 more in 48 hours/.test(sBuyer[0].message), "[fix] DEC-091: the expiry notice names the items", sBuyer);
check(sSeller.length === 1 && sSeller[0].message === "The bundle request from Bea B. ran out of time. Your items are still up.",
  "[fix] DEC-091: the seller is told once that the ask expired", sSeller);

// ---------- DEC-085: why a closed offer closed ----------
const P = U(31);
await item(P, "Desk", 3000);
const pOffer = (await q(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
  VALUES ('${P}', '${BUYER}', '${SELLER}', 2500, 'seller', now() + interval '48 hours') RETURNING id`))[0].id;
await as(SELLER, `SELECT public.declutter_pause_listing('${P}')`);
const paused = await q(`SELECT status, close_reason FROM public.declutter_offers WHERE id = '${pOffer}'`);
check(paused[0].status === "voided" && paused[0].close_reason === "paused", "[fix] DEC-085: pausing records why the offer closed", paused);
const mine = await as(BUYER, "SELECT * FROM public.declutter_my_offers()");
const mineP = mine.find((o) => o.offer_id === pOffer);
check(mineP && mineP.close_reason === "paused", "[fix] DEC-085: declutter_my_offers tells the buyer it was paused", mineP);
await db.exec(`UPDATE public.declutter_offers SET status = 'open' WHERE id = '${pOffer}'`);
const reopened = await q(`SELECT close_reason FROM public.declutter_offers WHERE id = '${pOffer}'`);
check(reopened[0].close_reason === null, "[fix] DEC-085: a reopened offer carries no close reason", reopened);
await db.exec(`UPDATE public.declutter_offers SET status = 'declined' WHERE id = '${pOffer}'`);

// Block: closes the pair's open ask, no notice.
const bOffer = (await q(`INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
  VALUES ('${C}', '${BUYER2}', '${SELLER}', 1000, 'seller', now() + interval '48 hours') RETURNING id`))[0].id;
await clearTold();
const req4 = (await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ('${BUYER2}', '${SELLER}', now() + interval '48 hours') RETURNING id`))[0].id;
await db.exec(`INSERT INTO public.declutter_bundle_request_items (request_id, item_id, price_cents) VALUES ('${req4}', '${C}', 1200), ('${req4}', '${OFFERED}', 2000)`);
await db.exec(`INSERT INTO public.user_blocks VALUES ('${SELLER}', '${BUYER2}')`);
const b = await q(`SELECT r.status, bool_and(bi.outcome = 'unavailable') AS gone FROM public.declutter_bundle_requests r
  JOIN public.declutter_bundle_request_items bi ON bi.request_id = r.id WHERE r.id = '${req4}' GROUP BY r.status`);
check(b[0].status === "declined" && b[0].gone === true, "[fix] DEC-091: a block closes the pair's open bundle ask (every item unavailable)", b);
check((await q("SELECT * FROM public.notifications")).length === 0, "[keep] DEC-091: nobody is told across the block");
const bo = await q(`SELECT status, close_reason FROM public.declutter_offers WHERE id = '${bOffer}'`);
check(bo[0].status === "voided" && bo[0].close_reason === "blocked", "[fix] DEC-085: an offer closed by a block says so (never 'went to someone else')", bo);

// DEC-092: the seller's card names the buyer of each open ask; nobody else reads it.
const req5 = (await q(`INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by) VALUES ('${BUYER}', '${SELLER}', now() + interval '48 hours') RETURNING id`))[0].id;
const names = await err(() => as(SELLER, "SELECT * FROM public.declutter_my_bundle_buyer_names()")) ?? await as(SELLER, "SELECT * FROM public.declutter_my_bundle_buyer_names()");
check(Array.isArray(names) && names.length === 1 && names[0].request_id === req5 && names[0].buyer_display === "Ann B.",
  "[fix] DEC-092: the seller reads 'Ann B.' for their open bundle ask", names);
const buyerNames = await err(() => as(BUYER, "SELECT * FROM public.declutter_my_bundle_buyer_names()")) ?? await as(BUYER, "SELECT * FROM public.declutter_my_bundle_buyer_names()");
check(Array.isArray(buyerNames) && buyerNames.length === 0, "[fix] DEC-092: the buyer side reads no names", buyerNames);

const acl = await q("SELECT proname, proacl::text AS acl FROM pg_proc WHERE proname = 'declutter_items_close_bundle_asks'");
check(skip || (acl.length === 1 && !/(^|[{,])(anon|authenticated)=/.test(acl[0].acl ?? "") && !/(^|[{,])=X/.test(acl[0].acl ?? "")),
  "[fix] DEC-091: the new trigger function is nobody's to call", acl);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
