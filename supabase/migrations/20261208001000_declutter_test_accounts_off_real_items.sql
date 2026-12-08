-- Fix queue 1203 Q4-10, DEC-127 (security): a test account (Stripe test key) could Buy now, offer on, trade for or
-- be handed a real seller's item. The real item came off sale for 30 minutes (24 hours on an accepted offer), real
-- buyers' open offers were voided and told "on hold for another buyer", and then Pay failed with
-- stripe_mode_refused (mixed_parties). Jobs already keeps test accounts off real jobs (Q1755).
--
-- The rule, the same in each place: public.is_test_subject(buyer) must equal public.is_test_subject(seller), else
-- 'item_not_found' (PT404), the answer a hidden item already gets.
--   * declutter_lock_buyable_item(uuid, uuid, boolean): restated VERBATIM from 20261107174801_declutter_buy_now_one_page.sql
--     with one added OR. The 2-argument form calls this one, so declutter_buy_now, declutter_make_offer and
--     declutter_request_bundle are all covered.
--   * declutter_take_item: restated VERBATIM from 20261204001900_declutter_free_pick_fallback_notices.sql with one added
--     IF (an accepted offer, a free claim and every other take go through it).
--   * declutter_offer_swap: restated VERBATIM from 20261120184430_declutter_no_id_no_setup_fee.sql with one added IF.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of the same signatures; grants restated as they were.
-- Proof: src/test/pglite/declutterTestRealSplit.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_lock_buyable_item(p_item_id uuid, p_buyer uuid, p_need_card boolean, OUT o_seller_id uuid, OUT o_price_cents integer, OUT o_title text)
 RETURNS record
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  v_mode text;
  v_seed boolean;
BEGIN
  SELECT i.seller_id, i.current_price_cents, i.title, i.status, i.sale_mode, i.is_seed
    INTO o_seller_id, o_price_cents, o_title, v_status, v_mode, v_seed
    FROM public.declutter_items i
   WHERE i.id = p_item_id
   FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('live', 'reserved')
     OR public.are_users_blocked(o_seller_id, p_buyer)
     OR public.declutter_seller_out(o_seller_id)
     OR (v_seed AND public.seed_hidden_for(p_buyer))
     -- CHANGED (DEC-127): a test account never holds a real member's item, and a real member never a test one.
     OR public.is_test_subject(p_buyer) IS DISTINCT FROM public.is_test_subject(o_seller_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o_seller_id = p_buyer THEN
    RAISE EXCEPTION 'own_item' USING ERRCODE = '22023';
  END IF;
  IF v_mode <> 'offers' THEN
    RAISE EXCEPTION 'sale_mode_unavailable' USING ERRCODE = '22023';
  END IF;
  IF v_status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available'
      USING ERRCODE = '55000', HINT = 'Someone else got this item first.';
  END IF;
  -- Owner 11-07: only Buy now passes false (its pay page saves the card). NULL counts as true (fail closed).
  IF p_need_card IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.declutter_buyer_cards c WHERE c.user_id = p_buyer) THEN
    RAISE EXCEPTION 'card_required'
      USING ERRCODE = '42501', HINT = 'Save a card first. It is never charged until you check out.';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.declutter_take_item(p_item_id uuid, p_buyer uuid, p_price integer, p_source text, p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_seller uuid;
  v_title text;
  v_line uuid;
  v_price text := public.declutter_price_text(p_price);
  -- CHANGED 20261203173255 (DEC-124, owner 11-27 "one price, fee included"): what the BUYER pays for this one item,
  -- the same figure the item page, Buy now, the cart line and Pay show (price + declutter_buyer_fee_cents). The
  -- seller's notices keep v_price, the item price.
  v_buyer_price text := public.declutter_price_text(p_price + public.declutter_buyer_fee_cents(p_price));
  r record;
  -- F481 (audit 11-10 W6): the hold's deadline, said as a clock time ("Wed, Nov 11 at 2:00 PM").
  v_by timestamptz;
  v_by_words text;
  v_buyer text; -- CHANGED 20261112004748: "Ann S." on the seller's notice; NULL with no name or for an offer answering a Wanted post.
  -- CHANGED 20261112022921: true when the buyer's notice must not name the seller: a block either way or a ban on either
  -- side (declutter_names_hidden). A Wanted thread names the seller again (lead 11-11 ~8:00 PM), as My Wanted does.
  v_seller_anon boolean;
  -- CHANGED 20261112023602: which side tapped Accept on p_offer_id ('buyer' when the buyer accepted the seller's counter, as a
  -- Wanted poster always does); read from the accept event the caller wrote just before calling take_item.
  v_accepted_by text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.declutter_items WHERE id = p_item_id AND is_seed)
     AND public.seed_hidden_for(p_buyer) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (DEC-127): an accepted offer or a free claim takes the item too, so the same test-vs-real rule as the lock.
  IF EXISTS (SELECT 1 FROM public.declutter_items i
              WHERE i.id = p_item_id
                AND public.is_test_subject(p_buyer) IS DISTINCT FROM public.is_test_subject(i.seller_id)) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;

  UPDATE public.declutter_items
     SET status = 'reserved', updated_at = now()
   WHERE id = p_item_id AND status = 'live'
  RETURNING seller_id, title INTO v_seller, v_title;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_available'
      USING ERRCODE = '55000', HINT = 'Someone else got this item first.';
  END IF;

  IF p_offer_id IS NOT NULL THEN
    UPDATE public.declutter_offers
       SET status = 'accepted', closed_at = now(), updated_at = now()
     WHERE id = p_offer_id AND item_id = p_item_id AND status = 'open';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'offer_not_open' USING ERRCODE = '55000';
    END IF;
  END IF;

  -- BUY-1 (owner 10-31): Buy now holds 30 minutes, an accepted offer 24 hours to pay; a free claim keeps its 48 hours.
  -- The line is made BEFORE the other offers are voided, so each voided offer records the hold that voided it.
  INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, price_cents, source, offer_id, checkout_by)
  VALUES (p_item_id, p_buyer, v_seller, p_price, p_source, p_offer_id, now() + public.declutter_hold_length(p_price, p_source))
  RETURNING id, checkout_by INTO v_line, v_by;
  v_by_words := public.continue_day_label((v_by AT TIME ZONE 'America/Chicago')::date, (v_by AT TIME ZONE 'America/Chicago')::time);

  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', closed_at = now(), updated_at = now(), voided_by_line = v_line
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    -- BUY-1: if this hold runs out unpaid the offer opens again (declutter_reopen_voided_offers).
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item on hold for another buyer',
      format('"%s" is on hold for another buyer, so your offer is closed for now. If they don''t pay in time, it opens again. Nothing was charged.', v_title),
      '/declutter/item/' || p_item_id::text, v_seller);
  END LOOP;

  -- Q2731 (Q2268 money review 11-04): a bundle answer (declutter_answer_bundle) sends ONE notice to each side for the
  -- whole bundle, so these per-item "reserved" / "sold" notices are skipped while it takes its items (the
  -- transaction-local setting declutter.bundle_take, which only that function sets). The voided-offer notices above
  -- still go to every other buyer.
  IF coalesce(current_setting('declutter.bundle_take', true), '') <> 'on' THEN
    -- CHANGED 20261112004748 (owner 11-11 "everywhere"): the seller's notice names the buyer, except on a Wanted thread.
    -- CHANGED 20261112010200: and never across a block or a ban (either side): the old words.
    IF (p_offer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.declutter_offers wo WHERE wo.id = p_offer_id AND wo.wanted_id IS NOT NULL))
       AND NOT public.declutter_names_hidden(p_buyer, v_seller) THEN
      SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = p_buyer;
    END IF;
    -- CHANGED 20261112022921: the buyer's notice names the seller unless a block or a ban hides them (a Wanted thread too).
    v_seller_anon := public.declutter_names_hidden(p_buyer, v_seller);
    IF p_offer_id IS NOT NULL THEN
      SELECT e.actor_side INTO v_accepted_by FROM public.declutter_offer_events e
       WHERE e.offer_id = p_offer_id AND e.action = 'accept' ORDER BY e.created_at DESC LIMIT 1;
    END IF;
    IF p_price = 0 THEN
      -- A free claim (20261027170717): the same 48 hours, nothing to pay.
      -- DA-12: no strike for letting the 48 hours run out on a free item; it just goes back up.
      -- CHANGED 20261204001900 (FTU-1335): the giver's own pick (declutter_pick_free_request's fallback, so auth.uid()
      -- is the giver) tells the asker why they choose again, and sends the giver nothing about their own action.
      IF auth.uid() IS NOT NULL AND auth.uid() = v_seller THEN
        PERFORM public.declutter_notice_ref(v_line); -- Q2659
        PERFORM public.declutter_notify(p_buyer, 'payment', 'It''s yours: pick a pickup time',
          format('"%s" is yours, but we couldn''t book a pickup from your request. Choose a pickup within 48 hours or it goes back up. %s',
                 v_title, public.declutter_free_hold_charge_words(p_buyer)),
          '/declutter?view=cart', v_seller);
      ELSE
      PERFORM public.declutter_notice_ref(v_line); -- Q2659
      PERFORM public.declutter_notify(p_buyer, 'payment', 'It''s yours: pick a pickup time',
        format('"%s" is free and held for you. Choose how you''ll pick it up within 48 hours or it goes back up. %s',
               v_title, public.declutter_free_hold_charge_words(p_buyer)),
        '/declutter?view=cart', v_seller);
      PERFORM public.declutter_notify(v_seller, 'new_offers', 'Someone claimed your free item',
        CASE WHEN v_buyer IS NOT NULL
          THEN format('%s claimed "%s". They have 48 hours to choose a pickup.', v_buyer, v_title)
          ELSE format('"%s" was claimed. The buyer has 48 hours to choose a pickup.', v_title) END,
        '/declutter?view=selling', p_buyer);
      END IF;
    ELSIF p_source = 'buy' THEN
      -- DB-5 (owner 2026-10-30): Buy now goes straight to checkout; not paying is no strike, the item just goes back up.
      PERFORM public.declutter_notice_ref(v_line); -- Q2659
      PERFORM public.declutter_notify(p_buyer, 'declutter_sales', 'Reserved: check out within 30 minutes',
        format('"%s" is held for you at checkout for %s. Pay within 30 minutes or it goes back up for sale. Your card is not charged until you pay.',
               v_title, v_buyer_price), -- CHANGED 20261203173255 (DEC-124)
        '/declutter?view=cart', v_seller);
      PERFORM public.declutter_notice_ref(v_line); -- Q2659
      -- M1 (audit 11-08): not "Sold" until the payment lands; the buyer can still back out with no strike.
      PERFORM public.declutter_notify(v_seller, 'declutter_sales', 'Someone''s buying your item',
        format('%s is checking out "%s" for %s. It''s held for them for 30 minutes. We''ll tell you when they pay.',
               COALESCE(v_buyer, 'Someone'), v_title, v_price),
        '/declutter?view=selling', p_buyer);
    ELSE
    -- Owner's wording (2026-10-28, via the lead): reserved, not paid yet.
    -- B110 (owner 11-01, lead copy): an accepted offer says who accepted it and what to do next.
    PERFORM public.declutter_notice_ref(v_line); -- Q2659
    PERFORM public.declutter_notify(p_buyer, 'declutter_sales', 'Reserved for you: check out in 24 hours',
      -- CHANGED 20261112023602: the buyer accepted the seller's price (a counter, or a Wanted reply): "You accepted Sam S.'s $35.00
      -- price ...", not "Sam S. accepted your offer" (they made no offer and nobody else accepted).
      CASE WHEN p_offer_id IS NOT NULL AND v_accepted_by = 'buyer' THEN
        format('You accepted %s %s price for "%s". Check out by %s to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.',
               CASE WHEN v_seller_anon THEN 'the seller''s'
                    ELSE COALESCE((SELECT public.member_display_name(p.full_name, NULL) || '''s' FROM public.profiles p WHERE p.user_id = v_seller), 'the seller''s') END,
               v_buyer_price, v_title, v_by_words) -- CHANGED 20261203173255 (DEC-124)
      WHEN p_offer_id IS NOT NULL THEN
        format('%s accepted your %s offer for "%s". Check out by %s to keep it: choose pickup or delivery, pick a day and time, and pay. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.',
               -- CHANGED 20261112022921: "The seller" only across a block or a ban.
               CASE WHEN v_seller_anon THEN 'The seller'
                    ELSE COALESCE((SELECT public.member_display_name(p.full_name, 'The seller') FROM public.profiles p WHERE p.user_id = v_seller), 'The seller') END,
               v_buyer_price, v_title, v_by_words) -- CHANGED 20261203173255 (DEC-124)
      ELSE
      format('"%s" is in your cart for %s. Check out by %s to keep it. Your card is not charged until you check out. If you miss it, the item goes back up for sale and that counts as a strike.',
             v_title, v_buyer_price, v_by_words) END, -- CHANGED 20261203173255 (DEC-124)
      '/declutter?view=cart', v_seller);
    PERFORM public.declutter_notice_ref(v_line); -- Q2659
    -- M1 (audit 11-08): not "Sold" until the payment lands.
    PERFORM public.declutter_notify(v_seller, 'declutter_sales', 'Someone''s buying your item',
      -- CHANGED 20261112023602: when the buyer accepted the seller's price, the seller's notice says so.
      CASE WHEN p_offer_id IS NOT NULL AND v_accepted_by = 'buyer' THEN
        format('%s accepted your %s price for "%s". They have 24 hours to check out and pay. We''ll tell you when they pay.',
               COALESCE(v_buyer, 'The buyer'), v_price, v_title)
      ELSE
      format('"%s" is held for %s at %s. They have 24 hours to check out and pay. We''ll tell you when they pay.',
             v_title, COALESCE(v_buyer, 'the buyer'), v_price) END,
      '/declutter?view=selling', p_buyer);
    END IF;
  END IF;
  RETURN v_line;
END;
$function$;

CREATE OR REPLACE FUNCTION public.declutter_offer_swap(p_item_id uuid, p_offered_item_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_ok record;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_item_id IS NULL OR p_offered_item_id IS NULL OR p_item_id = p_offered_item_id THEN
    RAISE EXCEPTION 'invalid_trade' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (owner 2026-11-20): no ID check for a trade offer.
  SELECT * INTO v_ok FROM public.declutter_swap_items_ok(p_item_id, p_offered_item_id, v_uid);
  -- CHANGED (DEC-127): a trade between a test account and a real member is refused as if the item were not there.
  IF public.is_test_subject(v_uid) IS DISTINCT FROM public.is_test_subject(v_ok.o_seller_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;

  -- Unswept past-due offers never block a new one.
  UPDATE public.declutter_swap_offers SET status = 'expired', closed_at = now(), updated_at = now()
   WHERE status = 'open' AND respond_by <= now()
     AND ((item_id = p_item_id AND buyer_id = v_uid) OR offered_item_id = p_offered_item_id);
  IF EXISTS (SELECT 1 FROM public.declutter_swap_offers s
              WHERE s.status = 'open' AND s.item_id = p_item_id AND s.buyer_id = v_uid) THEN
    RAISE EXCEPTION 'trade_already_open' USING ERRCODE = '55000',
      HINT = 'You already offered a trade for this item. Wait for the answer or take it back.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_swap_offers s
              WHERE s.status = 'open' AND s.offered_item_id = p_offered_item_id) THEN
    RAISE EXCEPTION 'offered_item_in_trade' USING ERRCODE = '55000',
      HINT = 'That item is already offered in another trade. Take that offer back first, or pick another item.';
  END IF;
  IF (SELECT count(*) FROM public.declutter_swap_offers s
       WHERE s.buyer_id = v_uid AND s.created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'trade_rate_limited' USING ERRCODE = '54000', HINT = 'You can offer 10 trades a day.';
  END IF;

  INSERT INTO public.declutter_swap_offers (item_id, offered_item_id, buyer_id, seller_id, respond_by, is_seed)
  VALUES (p_item_id, p_offered_item_id, v_uid, v_ok.o_seller_id, now() + interval '48 hours', coalesce(v_ok.o_seed, false))
  RETURNING id INTO v_id;
  -- CHANGED (#11): bell and email.
  PERFORM public.declutter_notify(v_ok.o_seller_id, 'declutter_offers', 'New trade offer',
    -- CHANGED 20261111201159 (F482): "No money changes hands." leads.
    format('No money changes hands. %s offered "%s" in trade for "%s". Accept or decline within 48 hours.',
           coalesce((SELECT public.member_display_name(p.full_name, 'A buyer') FROM public.profiles p WHERE p.user_id = v_uid), 'A buyer'),
           v_ok.o_offered_title, v_ok.o_title),
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_lock_buyable_item(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_lock_buyable_item(uuid, uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.declutter_offer_swap(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_offer_swap(uuid, uuid) TO authenticated, service_role;
