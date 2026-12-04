#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q1-05 review: 20261203181503_declutter_pay_window_and_buyer_price_notices.sql
 *   DEC-122   declutter_start_checkout: Pay again at the hold + 15 min, with the order's page open and nothing changed,
 *             returns that same order and page (no cart_empty). Review 2: a changed Helpr drop-off address at the
 *             hold + 15 min is refused (new_page_too_late) and the open order and its page are left alone: the window
 *             exception reaches the idempotent return only. Inside the window a changed drop-off still supersedes the
 *             order. With no page on the order, the BUY-1 window still refuses (cart_empty).
 *             declutter_new_page_in_time: new_page_too_late for a line past its hold + 10 min; service_role only.
 *             declutter_my_cart.pay_until: the hold on an order with a page, else the hold + 10 min (or the hold).
 *   FTU-0767  the counter to the buyer, the automatic counter and both offer-to-saver notices say item + buyer fee;
 *             the seller's notices keep the item price.
 *   FTU-1760  the price-drop notice to a watcher says item + buyer fee; the alert ledger keeps the item price.
 *
 *   node src/test/pglite/fixQueueQ105Review.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ105Review.pglite.mjs  # RED: the previous definitions
 *
 * World: the PREVIOUS definitions created first, VERBATIM from their newest migrations (start_checkout 20261120184430,
 * my_cart 20261112054500, respond_offer 20261112010100, make_offer 20261112003050, send_saver_offer 20261120010630,
 * auto_offer_new_saver 20261126002822, price_drop_alert 20261028171944), with declutter_hold_length (20261101030040),
 * declutter_buyer_fee_cents (20261015023613), declutter_price_text (20261028171944), member_display_name
 * (20261021131322) and declutter_names_hidden (20261112010100) VERBATIM. Stubbed, and said so: require_feature /
 * is_caller_banned / declutter_assert_member / are_users_blocked / declutter_seller_out / declutter_member_out /
 * declutter_handover_refused / declutter_seller_delivery_rules / declutter_bundle_targets (no discount) /
 * declutter_delivery_compute (reads the test's own drop-off row) / declutter_lock_buyable_item / feature_enabled_for_user
 * / declutter_buyer_fee_cents_seller_delivery and _ship (never reached; NULL)
 * / seed_hidden_in_discovery do the minimum; declutter_notify records (user, title, message, link).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const FIX = find("_declutter_pay_window_and_buyer_price_notices.sql");
/** The LAST definition of `head` in `file`, any dollar-quote tag. */
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const fnText = {
  memberDisplayName: fnFrom("20261021131322_member_names_first_and_initial.sql", "CREATE OR REPLACE FUNCTION public.member_display_name"),
  namesHidden: fnFrom("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "CREATE OR REPLACE FUNCTION public.declutter_names_hidden("),
  buyerFee: fnFrom("20261015023613_declutter_buyer_fee_f1.sql", "CREATE OR REPLACE FUNCTION public.declutter_buyer_fee_cents("),
  holdLength: fnFrom("20261101030040_declutter_buy_now_30_minutes.sql", "CREATE OR REPLACE FUNCTION public.declutter_hold_length("),
  priceText: fnFrom("20261028171944_declutter_notice_copy.sql", "CREATE OR REPLACE FUNCTION public.declutter_price_text("),
  prevStart: fnFrom("20261120184430_declutter_no_id_no_setup_fee.sql", "CREATE OR REPLACE FUNCTION public.declutter_start_checkout("),
  prevCart: fnFrom("20261112054500_declutter_my_cart_photo_path.sql", "CREATE FUNCTION public.declutter_my_cart("),
  prevRespond: fnFrom("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "CREATE OR REPLACE FUNCTION public.declutter_respond_offer("),
  prevMake: fnFrom("20261112003050_declutter_offer_notices_name_the_buyer.sql", "CREATE OR REPLACE FUNCTION public.declutter_make_offer("),
  prevSend: fnFrom("20261120010630_declutter_offer_to_savers.sql", "CREATE OR REPLACE FUNCTION public.declutter_send_saver_offer("),
  prevAuto: fnFrom("20261126002822_declutter_auto_offer_new_likers.sql", "CREATE OR REPLACE FUNCTION public.declutter_auto_offer_new_saver("),
  prevDrop: fnFrom("20261028171944_declutter_notice_copy.sql", "CREATE OR REPLACE FUNCTION public.declutter_price_drop_alert("),
};

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const L = (n) => `44444444-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), CAL = U(3), EVE = U(4), GUS = U(5), SAL = U(6);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text, current_price_cents integer,
    accepts_offers boolean NOT NULL DEFAULT true, porch_ok boolean NOT NULL DEFAULT true, ship_preset text, handovers text[],
    is_seed boolean NOT NULL DEFAULT false, seller_hidden boolean NOT NULL DEFAULT false, updated_at timestamptz);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer, auto_offers boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    amount_cents integer, awaiting text, status text NOT NULL DEFAULT 'open', respond_by timestamptz, wanted_id uuid,
    counter_count integer NOT NULL DEFAULT 0, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
  CREATE TABLE public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text,
    action text, amount_cents integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_saver_offer_sends (id uuid PRIMARY KEY, item_id uuid, seller_id uuid, percent_off integer,
    amount_cents integer, price_cents integer, sent_count integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_auto_liker_offers (item_id uuid PRIMARY KEY, percent_off smallint);
  CREATE TABLE public.declutter_watchlist (item_id uuid, user_id uuid, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_price_alerts (item_id uuid, user_id uuid, price_cents integer, sent_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents integer, list_price_cents integer, source text, offer_id uuid, checkout_by timestamptz, status text NOT NULL DEFAULT 'in_cart',
    order_id uuid, item_title text, swap_id uuid, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, status text NOT NULL DEFAULT 'awaiting_payment',
    handover text, stripe_checkout_session_id text, items_cents integer, premium_cents integer, tax_cents integer, total_cents integer,
    delivery_cents integer NOT NULL DEFAULT 0, setup_fee_cents integer NOT NULL DEFAULT 0, bundle_discount_cents integer NOT NULL DEFAULT 0,
    shipping_cents integer NOT NULL DEFAULT 0, shipping_quote_id uuid, pickup_slot_start timestamptz, pickup_slot_end timestamptz,
    close_reason text, closed_at timestamptz);
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, dropoff_address text, dropoff_area text, dropoff_lat numeric,
    dropoff_lng numeric, road_miles numeric, size text, delivery_cents integer, task_id uuid);
  CREATE TABLE public.declutter_seller_deliveries (order_id uuid, buyer_id uuid, seller_id uuid, status text, slot_start timestamptz,
    slot_end timestamptz, held_until timestamptz, dropoff_address text, dropoff_area text, dropoff_lat numeric, dropoff_lng numeric,
    handoff text, updated_at timestamptz);
  CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_id uuid, spot_name text, spot_address text, spot_lat numeric, spot_lng numeric);
  CREATE TABLE public.declutter_meetup_spots (id uuid PRIMARY KEY, name text, address text, lat numeric, lng numeric, active boolean);
  CREATE TABLE public.declutter_meetup_choices (buyer_id uuid, seller_id uuid, spot_id uuid);
  CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY, seller_id uuid, label text, address text, area text, lat numeric,
    lng numeric, weekdays integer[], windows jsonb);
  CREATE TABLE public.declutter_porch_place_choices (buyer_id uuid, seller_id uuid, place_id uuid);
  CREATE TABLE public.declutter_order_porch_places (order_id uuid, seller_id uuid, place_id uuid, label text, address text, area text,
    lat numeric, lng numeric, weekdays integer[], windows jsonb);
  CREATE TABLE public.declutter_seller_flags (user_id uuid, business_like boolean);
  CREATE TABLE public.shipping_quotes (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, expires_at timestamptz, cart_item_ids uuid[], rate_cents integer);
  -- The test's own drop-off (declutter_delivery_compute's stub reads it).
  CREATE TABLE public.t_dropoff (address text, miles numeric, cents integer);
  INSERT INTO public.t_dropoff VALUES ('12 Oak St, Lafayette', 4, 900);
  CREATE TABLE public.notes (user_id uuid, title text, message text, link text, at serial);

  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_handover_refused(l uuid[], h text) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"hold_minutes": 31, "slot_minutes": 60}'::jsonb $f$;
  CREATE FUNCTION public.declutter_bundle_targets(p_seller uuid, p_lines uuid[])
    RETURNS TABLE (line_id uuid, target_cents integer, base_cents integer) LANGUAGE sql AS
    $f$ SELECT c.id, c.price_cents, c.price_cents FROM public.declutter_cart_items c WHERE c.id = ANY (p_lines) $f$;
  CREATE FUNCTION public.declutter_delivery_compute(p_buyer uuid, p_seller uuid, p_lines uuid[])
    RETURNS TABLE (delivery_cents integer, dropoff_address text, dropoff_area text, dropoff_lat numeric, dropoff_lng numeric,
                   road_miles numeric, size text) LANGUAGE sql AS
    $f$ SELECT d.cents, d.address, 'Lafayette', 30.2::numeric, -92.0::numeric, d.miles, 'small' FROM public.t_dropoff d $f$;
  CREATE FUNCTION public.declutter_lock_buyable_item(p_item uuid, p_uid uuid)
    RETURNS TABLE (o_seller_id uuid, o_price_cents integer, o_title text) LANGUAGE sql AS
    $f$ SELECT i.seller_id, i.current_price_cents, i.title FROM public.declutter_items i WHERE i.id = p_item $f$;
  -- Never reached (no seller delivery or shipping here); start_checkout's fee CASE names them.
  CREATE FUNCTION public.declutter_buyer_fee_cents_seller_delivery(a integer, b integer) RETURNS integer LANGUAGE sql AS $f$ SELECT NULL::integer $f$;
  CREATE FUNCTION public.declutter_buyer_fee_cents_ship(a integer, b integer) RETURNS integer LANGUAGE sql AS $f$ SELECT NULL::integer $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $f$;
  ${fnText.memberDisplayName}
  ${fnText.namesHidden}
  ${fnText.buyerFee}
  ${fnText.holdLength}
  ${fnText.priceText}
  ${fnText.prevStart}
  ${fnText.prevCart}
  ${fnText.prevRespond}
  ${fnText.prevMake}
  ${fnText.prevSend}
  ${fnText.prevAuto}
  ${fnText.prevDrop}
  CREATE TRIGGER declutter_watchlist_auto_offer AFTER INSERT ON public.declutter_watchlist
    FOR EACH ROW EXECUTE FUNCTION public.declutter_auto_offer_new_saver();
  CREATE TRIGGER declutter_price_drop AFTER UPDATE OF current_price_cents ON public.declutter_items
    FOR EACH ROW EXECUTE FUNCTION public.declutter_price_drop_alert();

  INSERT INTO public.profiles (user_id, full_name) VALUES
    ('${SAM}', 'Sam Seller'), ('${ANN}', 'Ann Savoie'), ('${CAL}', 'Cal Comeaux'), ('${EVE}', 'Eve Evans'), ('${GUS}', 'Gus Guidry'),
    ('${SAL}', 'Sal Seller');
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES
    ('${I(1)}', '${SAM}', 'reserved', 'Lamp', 2500), ('${I(2)}', '${SAM}', 'reserved', 'Rug', 4000),
    ('${I(3)}', '${SAL}', 'reserved', 'Chair', 3000),
    ('${I(4)}', '${SAM}', 'live', 'Desk', 4000), ('${I(5)}', '${SAM}', 'live', 'Mirror', 4000),
    ('${I(6)}', '${SAM}', 'live', 'Quilt', 2500), ('${I(7)}', '${SAM}', 'live', 'Bike', 2500),
    ('${I(8)}', '${SAM}', 'live', 'Table', 1500), ('${I(9)}', '${SAL}', 'reserved', 'Vase', 2500);
  INSERT INTO public.declutter_item_private (item_id, floor_price_cents, auto_offers) VALUES ('${I(5)}', 3000, true);
  INSERT INTO public.declutter_auto_liker_offers (item_id, percent_off) VALUES ('${I(7)}', 10);

  -- DEC-122. Ann's Buy now on the Lamp: made 45 min ago (30-min hold + 15), its page attached at the hold's end stretched
  -- checkout_by to the hold + 31 min (16 min from now). Helpr delivery to 12 Oak St, 4 miles, $9.
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(1)}', '${ANN}', '${SAM}', 'delivery', 'cs_test_open', 2500, 195, 0, 3595, 900);
  INSERT INTO public.declutter_order_deliveries (order_id, dropoff_address, road_miles, delivery_cents)
  VALUES ('${O(1)}', '12 Oak St, Lafayette', 4, 900);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(1)}', '${I(1)}', '${ANN}', '${SAM}', 2500, 'buy', now() + interval '16 minutes', '${O(1)}', now() - interval '45 minutes');
  -- Cal's Buy now on the Chair: the same times, but its order has NO page (the last try failed before Stripe).
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(2)}', '${CAL}', '${SAL}', 'pickup_home', NULL, 3000, 220, 0, 3220, 0);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(2)}', '${I(3)}', '${CAL}', '${SAL}', 3000, 'buy', now() + interval '16 minutes', '${O(2)}', now() - interval '45 minutes');
  -- Gus's Buy now on the Vase (review 2): 5 minutes old, its order's page open, Helpr delivery to 12 Oak St, 4 miles, $9.
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(3)}', '${GUS}', '${SAL}', 'delivery', 'cs_test_gus', 2500, 195, 0, 3595, 900);
  INSERT INTO public.declutter_order_deliveries (order_id, dropoff_address, road_miles, delivery_cents)
  VALUES ('${O(3)}', '12 Oak St, Lafayette', 4, 900);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(4)}', '${I(9)}', '${GUS}', '${SAL}', 2500, 'buy', now() + interval '25 minutes', '${O(3)}', now() - interval '5 minutes');
  -- Eve's Buy now on the Rug: 5 minutes old, no order yet (inside every window).
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, created_at)
  VALUES ('${L(3)}', '${I(2)}', '${EVE}', '${SAM}', 4000, 'buy', now() + interval '25 minutes', now() - interval '5 minutes');
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(readFileSync(MIG_DIR + FIX, "utf8")); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied ${FIX} x${runs} -> ${applyError ?? "ok"}`);

const q = async (sql) => { try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const as = async (uid, sql) => { await db.query(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return q(sql); };
const last = async (uid, title) => (await db.query(`SELECT message FROM public.notes WHERE user_id = '${uid}' AND title = '${title.replace(/'/g, "''")}' ORDER BY at DESC LIMIT 1`)).rows[0]?.message ?? null;
const start = (uid, seller, handover) => as(uid, `SELECT * FROM public.declutter_start_checkout('${seller}', '${handover}')`);

// DEC-122 (a): Pay again at the hold + 15 min, nothing changed: the same order and its page.
const a = await start(ANN, SAM, "delivery");
check(!a.error && a[0]?.order_id === O(1) && a[0]?.checkout_session_id === "cs_test_open" && a[0]?.superseded_session_id === null,
  `DEC-122 hold + 15, page open, nothing changed: the same page -> ${JSON.stringify(a)}`);
const st1 = (await q(`SELECT status FROM public.declutter_orders WHERE id = '${O(1)}'`))[0]?.status;
check(st1 === "awaiting_payment", `DEC-122 the order stays open -> ${st1}`);

// DEC-122 (b), review 2: Back, a new drop-off address at the same $9, then Pay at the hold + 15 min. A changed order would
// get a NEW page past the BUY-1 window, so it is refused, and the open order and its page are left alone.
await q(`UPDATE public.t_dropoff SET address = '400 Pine Ave, Lafayette'`);
const b = await start(ANN, SAM, "delivery");
check(b?.error === "new_page_too_late", `DEC-122 changed drop-off past the window: new_page_too_late -> ${JSON.stringify(b)}`);
const st2 = (await q(`SELECT status, stripe_checkout_session_id AS s FROM public.declutter_orders WHERE id = '${O(1)}'`))[0];
check(st2?.status === "awaiting_payment" && st2?.s === "cs_test_open", `DEC-122 changed drop-off past the window: the open order and its page stay -> ${JSON.stringify(st2)}`);
const annOrders = (await q(`SELECT count(*)::int AS n FROM public.declutter_orders WHERE buyer_id = '${ANN}'`))[0]?.n;
check(annOrders === 1, `DEC-122 changed drop-off past the window: no new order -> ${annOrders}`);
const annLine = (await q(`SELECT order_id FROM public.declutter_cart_items WHERE id = '${L(1)}'`))[0]?.order_id;
check(annLine === O(1), `DEC-122 changed drop-off past the window: the line stays on the open order -> ${annLine}`);

// DEC-122 (b2): the same change for Gus, 5 minutes into his hold: the old order is superseded and a new one made.
const b2 = await start(GUS, SAL, "delivery");
check(!b2.error && b2[0]?.order_id && b2[0].order_id !== O(3) && b2[0]?.superseded_session_id === "cs_test_gus" && b2[0]?.checkout_session_id === null,
  `DEC-122 changed drop-off inside the window: a new order, the old page superseded -> ${JSON.stringify(b2)}`);
const st3 = (await q(`SELECT status FROM public.declutter_orders WHERE id = '${O(3)}'`))[0]?.status;
check(st3 === "superseded", `DEC-122 changed drop-off inside the window: the old order -> ${st3}`);
const addr = (await q(`SELECT dropoff_address FROM public.declutter_order_deliveries WHERE order_id = '${b2[0]?.order_id}'`))[0]?.dropoff_address;
check(addr === "400 Pine Ave, Lafayette", `DEC-122 the new order holds the new address -> ${addr}`);

// DEC-122 (c): an order with no page keeps the BUY-1 window: no new page after the hold + 10 min.
const c = await start(CAL, SAL, "pickup_home");
check(c?.error === "cart_empty", `DEC-122 no page on the order: still cart_empty -> ${JSON.stringify(c)}`);

// declutter_new_page_in_time: refuses Cal (past the window), lets Eve through (5 minutes in).
const late = await q(`SELECT public.declutter_new_page_in_time('${CAL}', '${SAL}')`);
check(late?.error === "new_page_too_late", `DEC-122 new_page_in_time, past the window -> ${JSON.stringify(late)}`);
const fresh = await q(`SELECT public.declutter_new_page_in_time('${EVE}', '${SAM}')`);
check(!fresh?.error, `DEC-122 new_page_in_time, inside the window -> ${JSON.stringify(fresh)}`);
const priv = await q(`SELECT has_function_privilege('authenticated', 'public.declutter_new_page_in_time(uuid,uuid)', 'EXECUTE') a,
                             has_function_privilege('anon', 'public.declutter_new_page_in_time(uuid,uuid)', 'EXECUTE') b,
                             has_function_privilege('service_role', 'public.declutter_new_page_in_time(uuid,uuid)', 'EXECUTE') s`);
check(priv?.[0]?.a === false && priv?.[0]?.b === false && priv?.[0]?.s === true, `DEC-122 new_page_in_time is service_role only -> ${JSON.stringify(priv)}`);

// declutter_my_cart.pay_until. Ann's line is on her open order with a page; Cal's order has none; Eve has no order.
const cartOf = async (uid) => as(uid, `SELECT line_id, checkout_by, pay_until,
  extract(epoch FROM (pay_until - checkout_by))::integer AS d FROM public.declutter_my_cart() WHERE status = 'in_cart'`);
const annCart = await cartOf(ANN);
check(!annCart.error && annCart[0]?.d === 0, `DEC-122 pay_until, order with a page: the hold -> ${JSON.stringify(annCart)}`);
const calCart = await cartOf(CAL);
// Cal: hold + 10 min = 5 minutes ago, 21 minutes before checkout_by.
check(!calCart.error && calCart[0]?.d <= -21 * 60 + 2 && calCart[0]?.d >= -21 * 60 - 2, `DEC-122 pay_until, order with no page: hold + 10 min -> ${JSON.stringify(calCart)}`);
const eveCart = await cartOf(EVE);
check(!eveCart.error && eveCart[0]?.d === 0, `DEC-122 pay_until, the hold ends first: the hold -> ${JSON.stringify(eveCart)}`);
const cartPriv = await q(`SELECT has_function_privilege('anon', 'public.declutter_my_cart()', 'EXECUTE') a,
                                 has_function_privilege('authenticated', 'public.declutter_my_cart()', 'EXECUTE') b`);
check(cartPriv?.[0]?.a === false && cartPriv?.[0]?.b === true, `my_cart grants -> ${JSON.stringify(cartPriv)}`);

// FTU-0767. The seller counters Gus's $35 offer on the Desk with $38: Gus would pay 3800 + 190 + 70 = $40.60.
await q(`INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
         VALUES ('${O(5)}', '${I(4)}', '${GUS}', '${SAM}', 3500, 'seller', now() + interval '1 day')`);
const r1 = await as(SAM, `SELECT public.declutter_respond_offer('${O(5)}', 'counter', 3800)`);
check(!r1.error, `FTU-0767 seller counter ran -> ${JSON.stringify(r1)}`);
check((await last(GUS, "New counteroffer"))?.startsWith(`You got a $40.60 counteroffer on "Desk".`), `FTU-0767 counter to the buyer -> ${await last(GUS, "New counteroffer")}`);
// Gus counters back at $36: the seller's notice keeps the item price.
const r2 = await as(GUS, `SELECT public.declutter_respond_offer('${O(5)}', 'counter', 3600)`);
check(!r2.error && (await last(SAM, "New counteroffer"))?.startsWith(`Gus G. sent a $36.00 counteroffer on "Desk".`), `FTU-0767 counter to the seller (named) -> ${await last(SAM, "New counteroffer")}`);
// A Wanted reply (no buyer name): the ELSE words reach the seller, still the item price.
await q(`INSERT INTO public.declutter_offers (id, item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, wanted_id)
         VALUES ('${O(6)}', '${I(8)}', '${GUS}', '${SAM}', 1200, 'buyer', now() + interval '1 day', '${O(9)}')`);
const r3 = await as(GUS, `SELECT public.declutter_respond_offer('${O(6)}', 'counter', 1000)`);
check(!r3.error && (await last(SAM, "New counteroffer"))?.startsWith(`You got a $10.00 counteroffer on "Table".`), `FTU-0767 counter to the seller (no name) -> ${await last(SAM, "New counteroffer")}`);

// FTU-0767. Auto answers on the Mirror (lowest $30): Eve offers $25, the automatic counter is $30 = 3000 + 150 + 70 = $32.20.
const m = await as(EVE, `SELECT public.declutter_make_offer('${I(5)}', 2500)`);
check(!m.error, `FTU-0767 make_offer ran -> ${JSON.stringify(m)}`);
check((await last(EVE, "New counteroffer"))?.startsWith(`You got a $32.20 counteroffer on "Mirror".`), `FTU-0767 auto counter to the buyer -> ${await last(EVE, "New counteroffer")}`);
check((await last(SAM, "Offer answered automatically"))?.includes("your lowest price, $30.00."), `FTU-0767 auto counter: the seller -> ${await last(SAM, "Offer answered automatically")}`);

// FTU-0767. Offer to savers on the Quilt ($25): 10% off = $22.50; Cal would pay 2250 + 113 + 70 = $24.33 (was 2500 + 125 + 70 = $26.95).
await q(`INSERT INTO public.declutter_watchlist (item_id, user_id) VALUES ('${I(6)}', '${CAL}')`);
const s = await as(SAM, `SELECT public.declutter_send_saver_offer('${I(6)}', 10, NULL)`);
check(!s.error, `FTU-0767 send_saver_offer ran -> ${JSON.stringify(s)}`);
check((await last(CAL, "Offer on an item you saved"))?.startsWith(`Sam S. offered you "Quilt" for $24.33 (was $26.95).`), `FTU-0767 saver offer -> ${await last(CAL, "Offer on an item you saved")}`);
// Auto-offer to a new saver on the Bike ($25, 10% off): the same amounts.
await q(`INSERT INTO public.declutter_watchlist (item_id, user_id) VALUES ('${I(7)}', '${ANN}')`);
check((await last(ANN, "Offer on an item you saved"))?.startsWith(`Sam S. offered you "Bike" for $24.33 (was $26.95).`), `FTU-0767 auto offer to a new saver -> ${await last(ANN, "Offer on an item you saved")}`);

// FTU-1760. The Table drops from $15 to $13 for its watcher: 1300 + 65 + 70 = $14.35. The ledger keeps $13.
await q(`INSERT INTO public.declutter_watchlist (item_id, user_id) VALUES ('${I(8)}', '${EVE}')`);
await q(`UPDATE public.declutter_items SET current_price_cents = 1300 WHERE id = '${I(8)}'`);
const drop = (await q(`SELECT message FROM public.notifications WHERE user_id = '${EVE}' AND title = 'Price dropped'`))[0]?.message;
check(drop === `"Table" dropped to $14.35.`, `FTU-1760 price drop to a watcher -> ${drop}`);
const ledger = (await q(`SELECT price_cents FROM public.declutter_price_alerts WHERE user_id = '${EVE}'`))[0]?.price_cents;
check(ledger === 1300, `FTU-1760 the alert ledger keeps the item price -> ${ledger}`);

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
