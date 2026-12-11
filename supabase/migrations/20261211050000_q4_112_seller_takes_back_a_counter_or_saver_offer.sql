-- Fix queue 12-03, packet Q4-112, DEC-089 / DEC-098: a seller could not take back a counter, a Wanted reply or an offer
-- to savers. declutter_respond_offer allowed 'withdraw' only for the buyer, so a typo'd counter, or a 50%-off offer sent
-- to 200 savers by mistake, stayed acceptable for 48 hours; the only way out was pausing the whole listing, which voids
-- every buyer's offer.
--
-- 1. declutter_respond_offer, restated VERBATIM from 20261209210000_q4_53_declutter_offers_bundles_recheck.sql; the only
--    change (marked CHANGED (Q4-112)) lets the seller 'withdraw' while the offer awaits the buyer, and tells that buyer
--    "The seller took back their $X price on "Y". Nothing was charged." with the price the buyer would pay (item plus
--    buyer fee, as every buyer-facing figure). On the seller's turn it still raises invalid_action (Say no is theirs).
-- 2. declutter_cancel_saver_offer(p_item_id, p_amount_cents): the seller's own open offers to savers on that item at that
--    price (saver_offer_id set, no counter yet, waiting on the buyer) are withdrawn in one go and each saver is told
--    once. Returns how many ended. Another seller's rows, answered rows and counters are never touched.
-- MONEY: none moves (nothing was charged on an open offer). REPLAY-SAFE: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/q4112SellerTakesBack.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_respond_offer(p_offer_id uuid, p_action text, p_amount_cents integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item_id uuid;
  v_side text;
  o record;
  v_item record;
  v_other uuid;
  v_rules record;
  v_buyer text; -- CHANGED 20261112003050: "Ann S." on a seller's notice about a buyer's move; NULL on a Wanted reply.
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_action IS NULL OR p_action NOT IN ('accept', 'decline', 'counter', 'withdraw') THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;

  -- Learn the item, then lock ITEM before the thread (lock order item ->
  -- offer): two answers on one item serialize on the item row.
  SELECT f.item_id INTO v_item_id FROM public.declutter_offers f
   WHERE f.id = p_offer_id AND (f.buyer_id = v_uid OR f.seller_id = v_uid);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT i.id, i.status, i.title, i.current_price_cents, i.accepts_offers INTO v_item
    FROM public.declutter_items i WHERE i.id = v_item_id FOR UPDATE;
  SELECT * INTO o FROM public.declutter_offers f WHERE f.id = p_offer_id FOR UPDATE;
  IF o.status <> 'open' THEN
    RAISE EXCEPTION 'offer_not_open' USING ERRCODE = '55000', HINT = 'This offer is already closed.';
  END IF;
  v_side := CASE WHEN o.buyer_id = v_uid THEN 'buyer' ELSE 'seller' END;
  v_other := CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END;
  -- CHANGED 20261112003050 (owner 11-11): the buyer's first name + last initial, as declutter_my_offers.buyer_display
  -- shows it on the seller's offer card. Never on a Wanted reply (o.wanted_id set: that buyer is the Wanted poster).
  -- CHANGED 20261112010100: and never across a block or a ban (either side): the old words, "The buyer".
  IF o.wanted_id IS NULL AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id) THEN
    SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = o.buyer_id;
  END IF;

  IF p_action = 'withdraw' THEN
    -- CHANGED (Q4-112 DEC-089 DEC-098): the SELLER may also take back their own price, but only while it waits on the
    -- buyer (a counter, a Wanted reply or an offer to savers). Their turn to answer is Say no, as before.
    IF v_side = 'seller' THEN
      IF o.awaiting <> 'buyer' THEN
        RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
      END IF;
      UPDATE public.declutter_offers SET status = 'withdrawn', closed_at = now(), updated_at = now()
       WHERE id = p_offer_id AND status = 'open';
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (p_offer_id, 'seller', 'withdraw');
      PERFORM public.declutter_notify(o.buyer_id, 'new_offers', 'Offer withdrawn',
        format('The seller took back their $%s price on "%s". Nothing was charged.',
               to_char((o.amount_cents + public.declutter_buyer_fee_cents(o.amount_cents)) / 100.0, 'FM999990.00'), v_item.title),
        '/declutter/item/' || o.item_id::text, v_uid);
      RETURN 'withdrawn';
    END IF;
    UPDATE public.declutter_offers SET status = 'withdrawn', closed_at = now(), updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (p_offer_id, 'buyer', 'withdraw');
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'Offer withdrawn',
      CASE WHEN v_buyer IS NOT NULL THEN format('%s took back their offer on "%s".', v_buyer, v_item.title)
           ELSE format('The buyer took back their offer on "%s".', v_item.title) END,
      '/declutter?tab=selling', o.buyer_id);
    RETURN 'withdrawn';
  END IF;

  IF o.awaiting <> v_side THEN
    RAISE EXCEPTION 'not_your_turn' USING ERRCODE = '55000', HINT = 'Waiting for the other side to answer.';
  END IF;
  IF o.respond_by <= now() THEN
    RAISE EXCEPTION 'offer_expired' USING ERRCODE = '55000', HINT = 'This offer ran out of time.';
  END IF;

  IF p_action = 'decline' THEN
    UPDATE public.declutter_offers SET status = 'declined', closed_at = now(), updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (p_offer_id, v_side, 'decline');
    -- One wording for every decline (B26): never says why. F359m (audit 11-10): when the buyer says no to the
    -- seller's price, the seller made no offer and nothing could be charged to them, so their words say what happened.
    PERFORM public.declutter_notify(v_other, 'new_offers', 'Offer declined',
      CASE WHEN v_side = 'buyer'
        THEN format('%s said no to your $%s price on "%s".%s', COALESCE(v_buyer, 'The buyer'),
               to_char(o.amount_cents / 100.0, 'FM999990.00'),
               v_item.title, CASE WHEN v_item.status = 'live' THEN ' Your listing is still up.' ELSE '' END)
        ELSE format('Your offer on "%s" was declined. Nothing was charged.', v_item.title) END,
      CASE WHEN v_side = 'seller' THEN '/declutter/item/' || o.item_id::text ELSE '/declutter?tab=selling' END, v_uid);
    RETURN 'declined';
  END IF;

  -- accept / counter: the item must still be for sale, both sides still in.
  -- CHANGED 20261209210000 (DEC-093): a listing in its re-check after an edit is not gone; say so.
  IF v_item.status = 'pending_review' THEN
    RAISE EXCEPTION 'item_in_review' USING ERRCODE = '55000', HINT = 'This listing is being checked. Try again in a few minutes.';
  END IF;
  IF v_item.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'This item is no longer for sale.';
  END IF;
  IF public.declutter_seller_out(o.seller_id) OR public.are_users_blocked(o.seller_id, o.buyer_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF public.declutter_member_out(v_other) THEN
    RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
  END IF;

  IF p_action = 'counter' THEN
    -- Smart offers (owner 2026-10-29): with offers off the seller takes Buy only; a buyer's counter is refused,
    -- open threads stay and the seller may still answer them.
    IF v_side = 'buyer' AND NOT v_item.accepts_offers THEN
      RAISE EXCEPTION 'offers_off' USING ERRCODE = '55000', HINT = 'This seller is not taking offers. You can still buy it.';
    END IF;
    IF p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents > v_item.current_price_cents THEN
      RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023';
    END IF;
    IF v_side = 'buyer' AND p_amount_cents * 2 < v_item.current_price_cents THEN
      RAISE EXCEPTION 'offer_too_low' USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
    END IF;
    IF p_amount_cents = o.amount_cents THEN
      RAISE EXCEPTION 'counter_same_amount' USING ERRCODE = '22023', HINT = 'To agree to this amount, accept it.';
    END IF;
    -- Smart offers: the seller's automatic answer. A buyer's counter at or above the seller's lowest price, with
    -- auto on and that price below today's, is accepted at once below, exactly as the seller tapping Accept.
    IF v_side = 'buyer' THEN
      SELECT p.auto_offers, p.floor_price_cents INTO v_rules FROM public.declutter_item_private p WHERE p.item_id = o.item_id;
      IF COALESCE(v_rules.auto_offers, false) AND v_rules.floor_price_cents < v_item.current_price_cents
         AND p_amount_cents >= v_rules.floor_price_cents THEN
        UPDATE public.declutter_offers SET amount_cents = p_amount_cents, updated_at = now()
         WHERE id = p_offer_id AND status = 'open';
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
        VALUES (p_offer_id, 'buyer', 'counter', p_amount_cents);
        o.amount_cents := p_amount_cents;
        v_side := 'seller';
        p_action := 'accept';
      END IF;
    END IF;
  END IF;

  IF p_action = 'counter' THEN
    UPDATE public.declutter_offers
       SET amount_cents = p_amount_cents,
           awaiting = CASE WHEN v_side = 'buyer' THEN 'seller' ELSE 'buyer' END,
           respond_by = now() + interval '48 hours',
           counter_count = counter_count + 1,
           updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
    VALUES (p_offer_id, v_side, 'counter', p_amount_cents);
    PERFORM public.declutter_notice_ref(p_offer_id); -- Q2659
    PERFORM public.declutter_notify(v_other, 'new_offers', 'New counteroffer',
      CASE WHEN v_side = 'buyer' AND v_buyer IS NOT NULL
        THEN format('%s sent a $%s counteroffer on "%s". Accept, decline or send a different price within 48 hours.',
                    v_buyer, to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.title)
        -- CHANGED 20261203181503 (FTU-0767): a counter TO the buyer says the price they would pay (item + buyer fee,
        -- declutter_buyer_fee_cents), the figure the counter sheet shows; one to the seller keeps the item price.
        ELSE format('You got a $%s counteroffer on "%s". Accept, decline or send a different price within 48 hours.',
                    to_char(CASE WHEN v_side = 'seller' THEN p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)
                                 ELSE p_amount_cents END / 100.0, 'FM999990.00'), v_item.title) END,
      '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);
    RETURN 'countered';
  END IF;

  -- accept. The buyer pays, so the buyer needs a card on file and to be 18+
  -- (row 53) even when it is the seller who accepts.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_buyer_cards c WHERE c.user_id = o.buyer_id) THEN
    RAISE EXCEPTION 'card_required' USING ERRCODE = '42501',
      HINT = 'The buyer needs a saved card. It is never charged until checkout.';
  END IF;
  IF public.member_under_18(o.buyer_id) THEN
    RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
  END IF;
  -- B28: an agreed amount above today's price (the price dropped since the
  -- counter) is charged at today's price: accepting never costs more than Buy.
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (p_offer_id, v_side, 'accept', least(o.amount_cents, v_item.current_price_cents));
  PERFORM public.declutter_take_item(o.item_id, o.buyer_id, least(o.amount_cents, v_item.current_price_cents), 'offer', p_offer_id);
  IF v_side = 'seller' AND v_uid = o.buyer_id THEN
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'Offer accepted automatically',
      CASE WHEN v_buyer IS NOT NULL
        THEN format('%s''s $%s offer on "%s" was accepted automatically (at or above your lowest price).',
                    v_buyer, to_char(least(o.amount_cents, v_item.current_price_cents) / 100.0, 'FM999990.00'), v_item.title)
        ELSE format('Accepted automatically at or above your lowest price: $%s for "%s".',
                    to_char(least(o.amount_cents, v_item.current_price_cents) / 100.0, 'FM999990.00'), v_item.title) END,
      '/declutter?tab=selling', o.buyer_id);
  END IF;
  RETURN 'accepted';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_respond_offer(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_respond_offer(uuid, text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_cancel_saver_offer(p_item_id uuid, p_amount_cents integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_title text;
  v_n integer := 0;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_item_id IS NULL OR p_amount_cents IS NULL THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;
  -- Lock the item first (lock order item -> offer), as declutter_respond_offer does.
  SELECT i.title INTO v_title FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'PT404';
  END IF;
  FOR r IN
    UPDATE public.declutter_offers f SET status = 'withdrawn', closed_at = now(), updated_at = now()
     WHERE f.item_id = p_item_id AND f.seller_id = v_uid AND f.status = 'open' AND f.awaiting = 'buyer'
       AND f.saver_offer_id IS NOT NULL AND f.counter_count = 0 AND f.amount_cents = p_amount_cents
    RETURNING f.id, f.buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'seller', 'withdraw');
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Offer withdrawn',
      format('The seller took back their $%s price on "%s". Nothing was charged.',
             to_char((p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)) / 100.0, 'FM999990.00'), v_title),
      '/declutter/item/' || p_item_id::text, v_uid);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_cancel_saver_offer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_cancel_saver_offer(uuid, integer) TO authenticated, service_role;
