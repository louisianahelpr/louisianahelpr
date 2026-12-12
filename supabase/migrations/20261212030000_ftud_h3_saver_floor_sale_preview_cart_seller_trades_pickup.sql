-- FTUD-13 / 15 / 16 / 44 (Declutter first-time-user findings 12-11, ~/.lh-shots/ftu-declutter-1211/findings.md).
-- Each function below is restated VERBATIM from its newest CREATE (file named above it); only lines marked
-- "CHANGED (FTUD-..)" differ.
--
-- FTUD-15/16  On prod (read 12-11) 306 of 339 live listings priced $2+ have drops off (drop_pct 0) and a stored lowest
--             price equal to today's price: a floor the seller never chose (the sell form shows "Lowest you'll take"
--             only with drops on). That floor refused every saver offer ("no room for a discount") and stopped every
--             shop-wide sale. declutter_saver_floor (new) reads such a floor as none; a floor under the price, or any
--             floor with drops on, still counts. Used by the seller's own tools only: Send them an offer, Auto-offer
--             new savers (setting and trigger), the shop sale and its new preview. Buyer offers, auto-accept and the
--             nightly drop keep the stored floor unchanged.
-- FTUD-15     declutter_selling_home: savers_to_offer counts a listing only when 10% off fits and a saver is still
--             without an open offer. declutter_saver_offer_floors (new): the seller's effective floor per listing, so
--             Selling shows "Send them an offer" only where it can go.
-- FTUD-16     declutter_shop_sale_preview (new): how many of the seller's listings a sale at N% would lower, before Start.
-- FTUD-13     declutter_my_cart gains seller_name ("Ann S.") on the buyer's lines (DROP + CREATE: the return type changes).
-- FTUD-44     declutter_set_trade_rules refuses trades on an item with no porch or home pickup (trade_needs_pickup);
--             declutter_trades_prompt_answer(true) skips such items; a BEFORE trigger keeps accepts_trades off on any
--             item that loses its pickup ways (prod 12-11: 0 such items today, so no data change).
-- MONEY: offer and sale prices only follow the seller's own pick; no charge, fee or payout changes. REPLAY-SAFE:
-- CREATE OR REPLACE, DROP IF EXISTS + CREATE, DROP TRIGGER IF EXISTS. Proof: src/test/pglite/ftudH3SellerTools.pglite.mjs
-- (applied 3x; NEW_MIGRATION=skip is red).

-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.declutter_saver_floor(p_floor integer, p_current integer, p_drop_pct integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN p_floor IS NULL THEN NULL
              WHEN COALESCE(p_drop_pct, 0) = 0 AND p_floor >= p_current THEN NULL
              ELSE p_floor END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_saver_floor(integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_saver_floor(integer, integer, integer) TO authenticated, service_role;
COMMENT ON FUNCTION public.declutter_saver_floor(integer, integer, integer) IS
  'FTUD-15: the lowest price the seller''s own discount tools respect. NULL when none, or when drops are off and the stored lowest is today''s price (a floor nobody chose).';


-- ---------------------------------------------------------------------------
-- Restated from 20261209210000_q4_53_declutter_offers_bundles_recheck.sql.
CREATE OR REPLACE FUNCTION public.declutter_send_saver_offer(p_item_id uuid, p_percent_off integer, p_amount_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_floor integer;
  v_amount integer;
  v_last timestamptz;
  v_test_seller boolean;
  v_seller_name text;
  v_send uuid := gen_random_uuid();
  v_offer uuid;
  v_sent integer := 0;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF (p_percent_off IS NULL) = (p_amount_cents IS NULL) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick a percent off or a price.';
  END IF;
  IF p_percent_off IS NOT NULL AND (p_percent_off < 5 OR p_percent_off > 50) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;

  -- The item row lock serializes two sends (and any offer answer) on this item.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status <> 'live' OR v_item.seller_hidden THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing that is for sale now can send an offer.';
  END IF;
  IF v_item.current_price_cents IS NULL OR v_item.current_price_cents < 200 THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'This price is too low to take anything off.';
  END IF;

  v_amount := COALESCE(p_amount_cents, round(v_item.current_price_cents * (100 - p_percent_off) / 100.0)::integer);
  IF v_amount < 100 OR v_amount >= v_item.current_price_cents THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'The offer has to be less than the price and at least $1.';
  END IF;
  IF v_amount * 2 < v_item.current_price_cents THEN
    RAISE EXCEPTION 'offer_too_low' USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
  END IF;
  -- CHANGED (FTUD-15): a lowest price the seller never chose (drops off, lowest = today's price) is not a floor here.
  SELECT public.declutter_saver_floor(p.floor_price_cents, v_item.current_price_cents, v_item.drop_pct) INTO v_floor
    FROM public.declutter_item_private p WHERE p.item_id = p_item_id;
  IF v_floor IS NOT NULL AND v_amount < v_floor THEN
    RAISE EXCEPTION 'below_your_lowest' USING ERRCODE = '22023',
      HINT = format('That is below your lowest price, %s. Pick a smaller discount or change your lowest price.',
                    public.declutter_price_text(v_floor));
  END IF;

  SELECT max(s.created_at) INTO v_last FROM public.declutter_saver_offer_sends s WHERE s.item_id = p_item_id;
  IF v_last IS NOT NULL AND v_last > now() - interval '24 hours' THEN
    RAISE EXCEPTION 'saver_offer_rate_limited' USING ERRCODE = '54000',
      HINT = 'You can send one offer a day for each item.';
  END IF;

  -- Q137 / owner rule: test data never reaches a real member.
  v_test_seller := v_item.is_seed
    OR COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = v_uid), false)
    OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = v_uid);
  SELECT public.member_display_name(pr.full_name, NULL) INTO v_seller_name FROM public.profiles pr WHERE pr.user_id = v_uid;

  -- The log row first (the offers point at it). A send that reaches nobody raises no_savers below, which rolls this
  -- row back with everything else, so the 24 hours are not spent.
  INSERT INTO public.declutter_saver_offer_sends (id, item_id, seller_id, percent_off, amount_cents, price_cents, sent_count)
  VALUES (v_send, p_item_id, v_uid, p_percent_off, v_amount, v_item.current_price_cents, 1);

  FOR r IN
    SELECT w.user_id
      FROM public.declutter_watchlist w
      LEFT JOIN public.profiles wp ON wp.user_id = w.user_id
     WHERE w.item_id = p_item_id
       AND w.user_id <> v_uid
       AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o
                        WHERE o.item_id = p_item_id AND o.buyer_id = w.user_id AND o.status = 'open')
       AND NOT public.are_users_blocked(w.user_id, v_uid)
       AND NOT public.declutter_member_out(w.user_id)
       AND public.feature_enabled_for_user('declutter', w.user_id)
       AND (NOT v_test_seller
            OR COALESCE(wp.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = w.user_id))
     ORDER BY w.created_at
     LIMIT 200
  LOOP
    INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, saver_offer_id)
    VALUES (p_item_id, r.user_id, v_uid, v_amount, 'buyer', now() + interval '48 hours', 0, v_send)
    RETURNING id INTO v_offer;
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
    VALUES (v_offer, 'seller', 'offer', v_amount);
    PERFORM public.declutter_notice_ref(v_offer); -- Q2659: the notice opens this offer and retires once it is answered
    -- CHANGED 20261203181503 (FTU-0767): both amounts are what the saver would pay (item + buyer fee).
    PERFORM public.declutter_notify(r.user_id, 'declutter_offers', 'Offer on an item you saved',
      CASE WHEN v_seller_name IS NOT NULL AND NOT public.declutter_names_hidden(r.user_id, v_uid)
        THEN format('%s offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                    v_seller_name, v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                    to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00'))
        ELSE format('The seller offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                    v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                    to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00')) END,
      '/declutter?tab=buying', v_uid);
    v_sent := v_sent + 1;
  END LOOP;

  IF v_sent = 0 THEN
    RAISE EXCEPTION 'no_savers' USING ERRCODE = '55000',
      HINT = 'Nobody who saved this can get an offer right now (they may already have one open).';
  END IF;
  UPDATE public.declutter_saver_offer_sends SET sent_count = v_sent WHERE id = v_send;
  -- CHANGED 20261209210000 (DEC-087): one owner bell for the whole send, credited to the seller who sent it. A bell
  -- that cannot be written never undoes the send.
  IF NOT v_item.is_seed THEN
    BEGIN
      PERFORM public.admin_activity_notice(v_uid, NULL, 'declutter_saver_offer', 'Offer to savers',
        public.admin_activity_name(v_uid) || ' offered ' || coalesce(v_item.title, 'an item') || ' to '
          || CASE WHEN v_sent = 1 THEN '1 saver' ELSE v_sent || ' savers' END
          || coalesce(' at ' || public.admin_activity_money(v_amount), ''),
        '/declutter/item/' || p_item_id::text, 'sent %s offers to savers');
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_send_saver_offer: admin bell not written: %', SQLERRM;
    END;
  END IF;
  RETURN jsonb_build_object('sent', v_sent, 'amount_cents', v_amount, 'next_at', now() + interval '24 hours');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_send_saver_offer(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_send_saver_offer(uuid, integer, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261126002822_declutter_auto_offer_new_likers.sql.
CREATE OR REPLACE FUNCTION public.declutter_set_auto_liker_offer(p_item_id uuid, p_percent_off integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_floor integer;
  v_amount integer;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_percent_off IS NOT NULL AND (p_percent_off < 5 OR p_percent_off > 50) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;

  IF p_percent_off IS NULL THEN
    DELETE FROM public.declutter_auto_liker_offers WHERE item_id = p_item_id AND seller_id = v_uid;
    RETURN NULL;
  END IF;

  IF v_item.status NOT IN ('live', 'paused') THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing that is for sale can send offers.';
  END IF;
  IF v_item.current_price_cents IS NULL OR v_item.current_price_cents < 200 THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'This price is too low to take anything off.';
  END IF;
  v_amount := round(v_item.current_price_cents * (100 - p_percent_off) / 100.0)::integer;
  IF v_amount < 100 OR v_amount >= v_item.current_price_cents THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'The offer has to be less than the price and at least $1.';
  END IF;
  IF v_amount * 2 < v_item.current_price_cents THEN
    RAISE EXCEPTION 'offer_too_low' USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
  END IF;
  -- CHANGED (FTUD-15): the same saver floor Send them an offer uses, so an unchosen lowest never blocks the auto offer.
  SELECT public.declutter_saver_floor(p.floor_price_cents, v_item.current_price_cents, v_item.drop_pct) INTO v_floor
    FROM public.declutter_item_private p WHERE p.item_id = p_item_id;
  IF v_floor IS NOT NULL AND v_amount < v_floor THEN
    RAISE EXCEPTION 'below_your_lowest' USING ERRCODE = '22023',
      HINT = format('That is below your lowest price, %s. Pick a smaller discount or change your lowest price.',
                    public.declutter_price_text(v_floor));
  END IF;

  INSERT INTO public.declutter_auto_liker_offers (item_id, seller_id, percent_off)
  VALUES (p_item_id, v_uid, p_percent_off)
  ON CONFLICT (item_id) DO UPDATE SET percent_off = EXCLUDED.percent_off, updated_at = now();
  RETURN jsonb_build_object('percent_off', p_percent_off, 'amount_cents', v_amount);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_set_auto_liker_offer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_set_auto_liker_offer(uuid, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261203181503_declutter_pay_window_and_buyer_price_notices.sql (its trigger is unchanged).
CREATE OR REPLACE FUNCTION public.declutter_auto_offer_new_saver()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_pct smallint;
  v_item public.declutter_items%ROWTYPE;
  v_floor integer;
  v_amount integer;
  v_test_seller boolean;
  v_seller_name text;
  v_offer uuid;
BEGIN
  SELECT a.percent_off INTO v_pct FROM public.declutter_auto_liker_offers a WHERE a.item_id = NEW.item_id;
  IF v_pct IS NULL THEN
    RETURN NEW;
  END IF;
  -- The item row lock serializes this with a saver send and any offer answer on the item.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = NEW.item_id FOR UPDATE;
  IF NOT FOUND OR v_item.status <> 'live' OR v_item.seller_hidden OR NEW.user_id = v_item.seller_id THEN
    RETURN NEW;
  END IF;
  IF v_item.current_price_cents IS NULL OR v_item.current_price_cents < 200 THEN
    RETURN NEW;
  END IF;
  v_amount := round(v_item.current_price_cents * (100 - v_pct) / 100.0)::integer;
  IF v_amount < 100 OR v_amount >= v_item.current_price_cents OR v_amount * 2 < v_item.current_price_cents THEN
    RETURN NEW;
  END IF;
  -- CHANGED (FTUD-15): a lowest price the seller never chose (drops off, lowest = today's price) is not a floor here.
  SELECT public.declutter_saver_floor(p.floor_price_cents, v_item.current_price_cents, v_item.drop_pct) INTO v_floor
    FROM public.declutter_item_private p WHERE p.item_id = NEW.item_id;
  IF v_floor IS NOT NULL AND v_amount < v_floor THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_offers o
              WHERE o.item_id = NEW.item_id AND o.buyer_id = NEW.user_id AND (o.status = 'open' OR o.auto_liker)) THEN
    RETURN NEW;
  END IF;
  -- Review (2026-11-25): a seller out of Declutter (banned, strikes, under 18, business-like) sends nothing, so a rule
  -- set before that never sends offers declutter_respond_offer would refuse to accept.
  IF public.are_users_blocked(NEW.user_id, v_item.seller_id)
     OR public.declutter_seller_out(v_item.seller_id)
     OR public.declutter_member_out(NEW.user_id)
     OR NOT public.feature_enabled_for_user('declutter', NEW.user_id) THEN
    RETURN NEW;
  END IF;
  -- Q137 / owner rule: test data never reaches a real member.
  v_test_seller := v_item.is_seed
    OR COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = v_item.seller_id), false)
    OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = v_item.seller_id);
  IF v_test_seller
     AND NOT COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = NEW.user_id), false)
     AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = NEW.user_id) THEN
    RETURN NEW;
  END IF;

  -- The save always stands: the offer and its notice are one sub-block, and any error in it (say a buyer's own offer
  -- opened in the same instant, hitting declutter_offers_one_open_per_buyer) undoes only the offer, with a warning in
  -- the database log, never the heart tap. Review 2026-11-25.
  BEGIN
  INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, auto_liker)
  VALUES (NEW.item_id, NEW.user_id, v_item.seller_id, v_amount, 'buyer', now() + interval '48 hours', 0, true)
  RETURNING id INTO v_offer;
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (v_offer, 'seller', 'offer', v_amount);
  SELECT public.member_display_name(pr.full_name, NULL) INTO v_seller_name FROM public.profiles pr WHERE pr.user_id = v_item.seller_id;
  PERFORM public.declutter_notice_ref(v_offer); -- Q2659: the notice opens this offer and retires once it is answered
  -- CHANGED 20261203181503 (FTU-0767): both amounts are what the saver would pay (item + buyer fee).
  PERFORM public.declutter_notify(NEW.user_id, 'declutter_offers', 'Offer on an item you saved',
    CASE WHEN v_seller_name IS NOT NULL AND NOT public.declutter_names_hidden(NEW.user_id, v_item.seller_id)
      THEN format('%s offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                  v_seller_name, v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                  to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00'))
      ELSE format('The seller offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                  v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                  to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00')) END,
    '/declutter?tab=buying', v_item.seller_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_auto_offer_new_saver: item % saver %: %', NEW.item_id, NEW.user_id, SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_auto_offer_new_saver() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_auto_offer_new_saver() TO service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql.
CREATE OR REPLACE FUNCTION public.declutter_shop_sale_apply(p_sale_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_sale public.declutter_shop_sales%ROWTYPE;
  r record;
  v_cents integer;
  v_n integer := 0;
BEGIN
  SELECT * INTO v_sale FROM public.declutter_shop_sales WHERE id = p_sale_id AND status = 'on';
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  PERFORM set_config('declutter.shop_sale_engine', 'on', true);
  FOR r IN
    SELECT i.id, i.current_price_cents, p.floor_price_cents, i.drop_pct  -- CHANGED (FTUD-16): drop_pct
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.seller_id = v_sale.seller_id
       AND i.status = 'live'
       AND i.current_price_cents >= 200
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x
                        WHERE x.item_id = i.id AND (x.sale_id = p_sale_id OR x.restored_at IS NULL))
     ORDER BY i.id
     FOR UPDATE OF i SKIP LOCKED
  LOOP
    -- CHANGED 20261211200000 (DEC-368): whole dollars like the nightly drop and the price nudge. Floor the cut to the dollar,
    -- and never under the lowest price (rounded up to the dollar) or $1.
    -- CHANGED (FTUD-16): a lowest price the seller never chose (declutter_saver_floor) does not stop the sale.
    v_cents := greatest(100, (ceil(COALESCE(public.declutter_saver_floor(r.floor_price_cents, r.current_price_cents, r.drop_pct), 100) / 100.0) * 100)::integer,
                        (floor(r.current_price_cents * (100 - v_sale.percent_off) / 10000.0) * 100)::integer);
    CONTINUE WHEN v_cents >= r.current_price_cents;
    UPDATE public.declutter_items SET current_price_cents = v_cents, updated_at = now()
     WHERE id = r.id AND status = 'live' AND current_price_cents = r.current_price_cents;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO public.declutter_shop_sale_items (sale_id, item_id, before_cents, sale_cents)
    VALUES (p_sale_id, r.id, r.current_price_cents, v_cents);
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('declutter.shop_sale_engine', '', true);
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_shop_sale_apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_shop_sale_apply(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- FTUD-16 (new): what a shop sale at p_percent_off would do now, before Start. The sum is declutter_shop_sale_apply's,
-- over the same listings (live, $2 or more, not in a running sale). lowered = listings whose price would go down.
CREATE OR REPLACE FUNCTION public.declutter_shop_sale_preview(p_percent_off integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  IF p_percent_off IS NULL OR p_percent_off < 5 OR p_percent_off > 50 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
             'total', count(*),
             'lowered', count(*) FILTER (WHERE
               greatest(100, (ceil(COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 100) / 100.0) * 100)::integer,
                        (floor(i.current_price_cents * (100 - p_percent_off) / 10000.0) * 100)::integer) < i.current_price_cents))
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.seller_id = v_uid
       AND i.status = 'live'
       AND i.current_price_cents >= 200
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_shop_sale_preview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_shop_sale_preview(integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- FTUD-15 (new): the seller's own listings' effective lowest price for their discount tools (NULL = none). Another
-- member's id gives no row: the floor stays private to its seller.
CREATE OR REPLACE FUNCTION public.declutter_saver_offer_floors(p_item_ids uuid[])
RETURNS TABLE(item_id uuid, floor_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  IF p_item_ids IS NULL OR cardinality(p_item_ids) > 500 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick up to 500 listings.';
  END IF;
  RETURN QUERY
    SELECT i.id, public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct)
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.id = ANY (p_item_ids) AND i.seller_id = v_uid;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_saver_offer_floors(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_saver_offer_floors(uuid[]) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261211003000_declutter_away_back_notice_and_paused_clock.sql.
CREATE OR REPLACE FUNCTION public.declutter_selling_home()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_week jsonb;
  v_last jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- CHANGED 20261209171446 (DEC-246): items_cents is already the bundle-discounted total (checkout sums the discounted line prices;
  -- bundle_discount_cents is kept for the record), so it is no longer taken off twice. A refund after the handover
  -- leaves the order 'handed_over'; what it took back is the payout's refunded_cents (declutter_rebook_payout), so it
  -- comes off the earnings, and a sale refunded in full (items and all) is no longer counted as a sale.
  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM (SELECT o2.paid_at,
                 greatest(0, o2.items_cents - least(COALESCE(p.refunded_cents, 0), o2.items_cents)) AS earned,
                 COALESCE(p.refunded_cents, 0) > 0 AND COALESCE(p.refunded_cents, 0) >= o2.items_cents AS refunded_whole
            FROM public.declutter_orders o2
            LEFT JOIN public.declutter_payouts p ON p.order_id = o2.id
           WHERE o2.seller_id = v_uid
             AND o2.status IN ('paid', 'handed_over')
             AND o2.paid_at > v_now - interval '14 days'
             -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
             AND o2.items_cents > 0) o;

  v_week := v_week || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at > v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at <= v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');

  v_week := v_week || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at > v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at <= v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');

  RETURN jsonb_build_object(
    'week', v_week,
    'last_week', v_last,
    'todo', jsonb_build_object(
      'to_relist', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'paused'),
      'price_drops', (
        SELECT count(*)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      -- CHANGED 20261209190000 (DEC-354): which listings those are, oldest live first, so Selling's "Drop prices" opens
      -- exactly the listings this count holds (the floor is private to this read; the screen cannot tell on its own).
      'price_drop_ids', (
        SELECT COALESCE(jsonb_agg(i.id ORDER BY i.live_at, i.id), '[]'::jsonb)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      -- CHANGED (FTUD-15): only listings where 10% off fits above a lowest price the seller chose (declutter_saver_floor),
      -- and only while a saver is still without an open offer (the people declutter_send_saver_offer would reach), so
      -- the to-do clears instead of coming back every day for a listing whose Send can never go.
      'savers_to_offer', (
        SELECT count(*)
          FROM public.declutter_items i
          LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents >= 200
           AND round(i.current_price_cents * 90 / 100.0)::integer
               >= COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 0)
           AND EXISTS (SELECT 1 FROM public.declutter_watchlist w WHERE w.item_id = i.id AND w.user_id <> v_uid
                          AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o
                                           WHERE o.item_id = i.id AND o.buyer_id = w.user_id AND o.status = 'open'))
           AND NOT EXISTS (SELECT 1 FROM public.declutter_saver_offer_sends s
                            WHERE s.item_id = i.id AND s.created_at > v_now - interval '24 hours'))),
    -- CHANGED 20261209083513 (FTU-1782): "items for sale, worth $X if they sell" counts priced listings only, so a
    -- free giveaway never reads as "1 item for sale, worth $0 if it sells".
    'live_count', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'live'
                     AND i.current_price_cents > 0),
    'live_value_cents', (SELECT COALESCE(sum(i.current_price_cents), 0) FROM public.declutter_items i
                          WHERE i.seller_id = v_uid AND i.status = 'live' AND i.current_price_cents > 0));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_selling_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_selling_home() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261211030100_q4_98_declutter_my_cart_pickup_booked.sql. The return type changes, so DROP + CREATE;
-- my_badge_reads reads it with to_jsonb(c), so it carries the new field with no change of its own.
DROP FUNCTION IF EXISTS public.declutter_my_cart();
CREATE FUNCTION public.declutter_my_cart()
 RETURNS TABLE(line_id uuid, item_id uuid, item_title text, my_side text, seller_id uuid, price_cents integer, status text, checkout_by timestamp with time zone, order_id uuid, order_status text, handover text, premium_cents integer, total_cents integer, porch_ok boolean, delivery_cents integer, delivery_task_id uuid, handovers text[], closed_at timestamp with time zone, source text, photo_path text, pay_until timestamp with time zone, pickup_booked boolean, book_by timestamp with time zone, pickup_at timestamp with time zone, seller_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.item_id,
         -- DC-18: the title kept on the line once the listing is gone; "former member" only when the seller's account is.
         COALESCE(i.title, c.item_title,
                  CASE WHEN c.seller_id IS NULL THEN 'An item from a former member' ELSE 'A listing that was taken down' END),
         CASE WHEN c.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         -- Q2427: a line still in the cart shows its original price (a bundle discount is applied at checkout).
         c.seller_id, CASE WHEN c.status = 'in_cart' THEN COALESCE(c.list_price_cents, c.price_cents) ELSE c.price_cents END,
         c.status, c.checkout_by, c.order_id,
         o.status, o.handover, o.premium_cents, o.total_cents,
         COALESCE(i.porch_ok, false), o.delivery_cents, od.task_id, i.handovers,
         c.closed_at,  -- DC-18: when an ended line ended
         CASE WHEN c.swap_id IS NOT NULL THEN 'swap' ELSE c.source END,  -- DB-5; CHANGED (trades #2): 'swap' = a trade line
         -- CHANGED 20261112054500 (F372): the item's first photo (storage path, the public job-photos bucket),
         -- for the line's own two sides only (the WHERE below); NULL once the listing or its photos are gone.
         (SELECT ph.storage_path FROM public.declutter_item_photos ph
           WHERE ph.item_id = c.item_id ORDER BY ph.position LIMIT 1),
         -- CHANGED 20261203181503 (DEC-122): until when Pay works for a line still in the cart. On an open order with a
         -- page: the hold (declutter_start_checkout hands that page back). Otherwise no new page starts after the
         -- line's own hold plus 10 minutes, so that, or the hold if it ends first. NULL once the line left the cart.
         CASE WHEN c.status <> 'in_cart' THEN NULL
              WHEN o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL THEN c.checkout_by
              ELSE LEAST(c.checkout_by,
                         c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') END,
         -- CHANGED (Q4-98 DEC-475): whether a paid pickup, porch or meetup order has its time booked, the time the buyer
         -- must book by, and the booked time. NULL for any other handover (Helpr delivery, seller delivery, shipping)
         -- and for a line with no paid order, so the to-dos can tell "choose a time" from "pick it up".
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start IS NOT NULL END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN o.book_by END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start END,
         -- CHANGED (FTUD-13): the seller as "Ann S." on the BUYER's own lines, so each checkout card says who it pays.
         -- NULL on the seller's side, for a deleted seller, and across a block or a ban (declutter_names_hidden).
         CASE WHEN c.seller_id IS NOT NULL AND c.seller_id <> v_uid AND NOT public.declutter_names_hidden(v_uid, c.seller_id)
              THEN (SELECT public.member_display_name(sp.full_name, NULL) FROM public.profiles sp WHERE sp.user_id = c.seller_id) END
    FROM public.declutter_cart_items c
    LEFT JOIN public.declutter_items i ON i.id = c.item_id
    LEFT JOIN public.declutter_orders o ON o.id = c.order_id
    LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
    LEFT JOIN public.declutter_bookings bk ON bk.order_id = o.id  -- CHANGED (Q4-98 DEC-475)
   WHERE (c.buyer_id = v_uid OR c.seller_id = v_uid)
     AND (c.status = 'in_cart' OR c.created_at > now() - interval '30 days')
     -- A test item stays out of a non-test viewer's cart (the items read policy's rule; its seller still sees it).
     AND (i.id IS NULL OR NOT i.is_seed OR c.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   ORDER BY (c.status = 'in_cart') DESC, c.checkout_by
   LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_my_cart() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_cart() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261106163703_declutter_trades.sql.
CREATE OR REPLACE FUNCTION public.declutter_set_trade_rules(p_item_id uuid, p_accepts_trades boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_accepts_trades IS NULL THEN
    RAISE EXCEPTION 'invalid_trade_rules' USING ERRCODE = '22023';
  END IF;
  SELECT i.status, i.price_cents, i.handovers, i.porch_ok INTO v_item FROM public.declutter_items i  -- CHANGED (FTUD-44): the ways
   WHERE i.id = p_item_id AND i.seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status NOT IN ('draft', 'live', 'paused') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  IF p_accepts_trades AND v_item.price_cents = 0 THEN
    RAISE EXCEPTION 'free_item_no_trades' USING ERRCODE = '22023', HINT = 'Free items are claimed, not traded.';
  END IF;
  -- CHANGED (FTUD-44): a trade is only ever a porch or home pickup (declutter_offer_swap refuses any other), so an item
  -- that is shipped or delivered only can't be opened to trades: every trade on it would fail at Send.
  IF p_accepts_trades AND NOT public.declutter_item_free_pickup_ok(v_item.handovers, v_item.porch_ok) THEN
    RAISE EXCEPTION 'trade_needs_pickup' USING ERRCODE = '22023',
      HINT = 'Trades are picked up from the porch or at home. Turn on porch or home pickup for this item first.';
  END IF;
  UPDATE public.declutter_items SET accepts_trades = p_accepts_trades, updated_at = now() WHERE id = p_item_id;
  -- Turning trades off closes the open trades waiting on this listing (the buyers are told).
  IF NOT p_accepts_trades THEN
    PERFORM public.declutter_void_swaps(p_item_id, 'trades_off');
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_set_trade_rules(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_set_trade_rules(uuid, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Restated from 20261108193632_declutter_trades_prompt.sql.
CREATE OR REPLACE FUNCTION public.declutter_trades_prompt_answer(p_turn_on boolean)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_n integer := 0;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_turn_on IS NULL THEN
    RAISE EXCEPTION 'invalid_trade_rules' USING ERRCODE = '22023';
  END IF;
  IF p_turn_on THEN
    UPDATE public.declutter_items i
       SET accepts_trades = true, updated_at = now()
     WHERE i.seller_id = v_uid
       AND i.status = 'live'
       AND i.price_cents > 0
       AND i.current_price_cents > 0
       AND NOT i.accepts_trades
       -- CHANGED (FTUD-44): "turn on for all" skips an item with no porch or home pickup.
       AND public.declutter_item_free_pickup_ok(i.handovers, i.porch_ok);
    GET DIAGNOSTICS v_n = ROW_COUNT;
  END IF;
  INSERT INTO public.declutter_seller_defaults AS d (member_id, accepts_trades, trades_prompt_answered_at, updated_at)
  VALUES (v_uid, p_turn_on, now(), now())
  ON CONFLICT (member_id) DO UPDATE
    SET accepts_trades = d.accepts_trades OR p_turn_on,
        trades_prompt_answered_at = now(),
        updated_at = now();
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_trades_prompt_answer(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_trades_prompt_answer(boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- FTUD-44 (new): an item whose ways lose porch and home pickup stops taking trades (the declutter_items_free_no_trades
-- pattern). An open trade offer on it is refused at accept by declutter_offer_swap's own trade_needs_pickup.
CREATE OR REPLACE FUNCTION public.declutter_items_pickup_or_no_trades()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.accepts_trades AND NOT public.declutter_item_free_pickup_ok(NEW.handovers, NEW.porch_ok) THEN
    NEW.accepts_trades := false;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_pickup_or_no_trades() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS declutter_items_pickup_or_no_trades ON public.declutter_items;
CREATE TRIGGER declutter_items_pickup_or_no_trades
  BEFORE INSERT OR UPDATE OF handovers, porch_ok, accepts_trades ON public.declutter_items
  FOR EACH ROW EXECUTE FUNCTION public.declutter_items_pickup_or_no_trades();
