-- FTU-1062: tapping Buy now by mistake pinged the seller and the buyer right away ("Someone's buying your item",
-- "Reserved: check out within 30 minutes"), and backing out pinged them again ("Back on sale", "Buyer did not check out").
--   * declutter_take_item: a Buy now tells nobody by itself. Accepted offers and free claims are unchanged.
--   * declutter_attach_checkout_session (declutter-checkout calls it once the payment page exists): tells the seller, once
--     per line, in the same words as before.
--   * declutter_deadline_sweep and declutter_remove_cart_item: say a Buy now fell through only to a seller who was told.
-- Unchanged: the 30 minute hold, strikes, prices, orders, who may call each function. A line already in a cart when this
-- ships has its notice, so its seller is still told how it ends.

-- Was this line's seller told that someone is paying for it? (The notice carries the line in declutter_ref.)
CREATE OR REPLACE FUNCTION public.declutter_seller_told_of_checkout(p_line_id uuid, p_seller uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.notifications n
                  WHERE n.user_id = p_seller AND n.declutter_ref = p_line_id AND n.title = 'Someone''s buying your item');
$fn$;
REVOKE ALL ON FUNCTION public.declutter_seller_told_of_checkout(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_seller_told_of_checkout(uuid, uuid) TO service_role;

-- declutter_take_item: restated from its newest definition (20261211200400); changes marked FTU-1062.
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
       SET status = 'voided', close_reason = 'hold', closed_at = now(), updated_at = now(), voided_by_line = v_line
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    -- BUY-1: if this hold runs out unpaid the offer opens again (declutter_reopen_voided_offers).
    -- CHANGED (DEC-088): the taker's own open offer (Buy now, a bundle or a trade accept pass p_offer_id NULL) closes
    -- with the others and keeps voided_by_line, so it reopens if this hold lapses, but its buyer is not told the item
    -- is "on hold for another buyer": they are that buyer. declutter_my_offers reads it as 'own_hold'.
    IF r.buyer_id IS DISTINCT FROM p_buyer THEN
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item on hold for another buyer',
      format('"%s" is on hold for another buyer, so your offer is closed for now. If they don''t pay in time, it opens again. Nothing was charged.', v_title),
      '/declutter/item/' || p_item_id::text, v_seller);
    END IF;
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
      -- CHANGED (FTU-1062): nobody is told here. The buyer is already on the checkout page, and a Buy now they back out of
      -- before opening the payment page should not ping two phones. The seller is told when the payment page opens
      -- (declutter_attach_checkout_session), and both when it is paid (declutter_mark_order_paid).
      NULL;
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
    -- DEC-099: an offer the seller's own auto answer accepted is told to her once, by "Offer accepted automatically"
    -- (declutter_make_offer / declutter_respond_offer set declutter.auto_accept around this call), not twice.
    IF coalesce(current_setting('declutter.auto_accept', true), '') <> 'on' THEN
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
  END IF;
  RETURN v_line;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) TO service_role;

-- declutter_attach_checkout_session: restated from its newest definition (20261101030040); changes marked FTU-1062.
CREATE OR REPLACE FUNCTION public.declutter_attach_checkout_session(p_order_id uuid, p_session_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  l record; -- FTU-1062
  v_buyer text;
BEGIN
  IF p_session_id IS NULL OR p_session_id !~ '^cs_(test|live)_' THEN
    RAISE EXCEPTION 'invalid_session' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_orders SET stripe_checkout_session_id = p_session_id
   WHERE id = p_order_id AND status = 'awaiting_payment'
     AND (stripe_checkout_session_id IS NULL OR stripe_checkout_session_id = p_session_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_payable' USING ERRCODE = '55000';
  END IF;
  -- BUY-1 (lead 10-31, the payment race): a Stripe page lives 31 minutes (PAGE_LIFETIME_S in declutter-checkout;
  -- Stripe's minimum is 30), longer than a 30-minute Buy now hold. Starting checkout stretches the order's lines to
  -- the page's end, so the item is never back on sale while its page can still be paid. The edge creates the page
  -- (expires_at = then + 31 min) before it calls this, so now() + 31 min is never earlier than the page's end. The
  -- stretch never goes past the line's own hold plus one page, so reopening checkout cannot keep an item forever; a
  -- page opened after that is covered by the full refund in declutter_mark_order_paid.
  UPDATE public.declutter_cart_items c
     SET checkout_by = GREATEST(c.checkout_by,
           LEAST(now() + interval '31 minutes',
                 c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '31 minutes'))
   WHERE c.order_id = p_order_id AND c.status = 'in_cart';
  -- FTU-1062: the payment page is open, so the seller hears it now, once per Buy now line. A page opened again, or a new
  -- order for the same line, says nothing more. declutter_notify never raises, so a notice cannot stop a checkout.
  FOR l IN
    SELECT c.id, c.buyer_id, c.seller_id, c.price_cents, i.title
      FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.order_id = p_order_id AND c.status = 'in_cart' AND c.source = 'buy' AND c.price_cents > 0
       AND c.swap_id IS NULL
     ORDER BY c.id
  LOOP
    CONTINUE WHEN public.declutter_seller_told_of_checkout(l.id, l.seller_id);
    v_buyer := NULL;
    IF NOT public.declutter_names_hidden(l.buyer_id, l.seller_id) THEN
      SELECT NULLIF(public.member_display_name(p.full_name, NULL), '') INTO v_buyer
        FROM public.profiles p WHERE p.user_id = l.buyer_id;
    END IF;
    PERFORM public.declutter_notice_ref(l.id);
    PERFORM public.declutter_notify(l.seller_id, 'declutter_sales', 'Someone''s buying your item',
      format('%s is checking out "%s" for %s. It''s held for them for 30 minutes. We''ll tell you when they pay.',
             COALESCE(v_buyer, 'Someone'), l.title, public.declutter_price_text(l.price_cents)),
      '/declutter?tab=selling', l.buyer_id);
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_attach_checkout_session(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_attach_checkout_session(uuid, text) TO service_role;

-- declutter_deadline_sweep: restated from its newest definition (20261215194349); changes marked FTU-1062.
CREATE OR REPLACE FUNCTION public.declutter_deadline_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_expired integer := 0;
  v_r24 integer := 0;
  v_r2 integer := 0;
  v_missed integer := 0;
  v_unstruck integer := 0;
  v_talked integer := 0;
  v_free_missed integer := 0;
  v_buy_missed integer := 0;  -- DB-5
  v_reopened integer := 0;  -- BUY-1
  v_blocked integer := 0;  -- CHANGED (DEC-501)
  v_review_asks integer := 0;  -- CHANGED (DEC-496)
  v_buyer_out integer := 0;  -- CHANGED (DEC-500)
  v_one_checkout integer := 0;  -- CHANGED (DEC-081)
  v_struck text[] := '{}';  -- CHANGED (DEC-081): buyer:seller:deadline checkouts already struck this run
  v_checkout text;  -- CHANGED (DEC-081)
  v_more integer;  -- CHANGED (DEC-081)
  r record;
  v_line record;
BEGIN
  FOR r IN
    UPDATE public.declutter_offers o
       SET status = 'expired', closed_at = now(), updated_at = now()
     WHERE o.status = 'open' AND o.respond_by <= now()
    RETURNING o.id, o.buyer_id, o.seller_id, o.awaiting, o.item_id,
      -- CHANGED (DEC-086): the seller's offer to savers (saver_offer_id) or to a new liker (auto_liker) is not a counteroffer.
      (o.saver_offer_id IS NOT NULL OR coalesce(o.auto_liker, false)) AS seller_sent,
      (SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id) AS title,
      -- CHANGED 20261112004748: the buyer's "Ann S." for the seller's notice; NULL on a Wanted thread (wanted_id set) or with no name.
      -- CHANGED 20261112010100: and NULL across a block or a ban (either side), so the seller reads "The buyer".
      CASE WHEN o.wanted_id IS NULL AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id)
           THEN (SELECT public.member_display_name(bp.full_name, NULL) FROM public.profiles bp WHERE bp.user_id = o.buyer_id) END AS buyer_name
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    v_expired := v_expired + 1;
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'expire');
    -- E2-7: both sides are told which item. The old words stay only for an offer whose item row is gone.
    -- CHANGED (DEC-086): a saver or new liker who let the seller's offer run out is told it ended (they made no offer and
    -- were sent no counter), and the seller gets no notice per saver: one send to 30 savers was up to 30 "did not answer
    -- your counteroffer" notices 48 hours later.
    IF r.seller_sent AND r.awaiting = 'buyer' THEN
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Offer ended',
        CASE WHEN r.title IS NULL THEN 'The seller''s offer ended. Nothing was charged.'
             ELSE format('The seller''s offer on "%s" ended. Nothing was charged.', r.title) END,
        '/declutter/item/' || r.item_id::text, r.seller_id);
      CONTINUE;
    END IF;
    PERFORM public.declutter_notify(r.buyer_id, 'expired', 'Offer expired',
      CASE WHEN r.title IS NULL THEN
             CASE WHEN r.awaiting = 'seller' THEN 'The seller did not answer your offer within 48 hours, so it closed. Nothing was charged.'
                  ELSE 'You did not answer the counteroffer within 48 hours, so it closed.' END
           WHEN r.awaiting = 'seller' THEN format('The seller did not answer your offer on "%s" within 48 hours, so it closed. Nothing was charged.', r.title)
           ELSE format('You did not answer the counteroffer on "%s" within 48 hours, so it closed.', r.title) END,
      '/declutter/item/' || r.item_id::text, r.seller_id);
    PERFORM public.declutter_notify(r.seller_id, 'expired', 'Offer expired',
      CASE WHEN r.title IS NULL THEN
             CASE WHEN r.awaiting = 'seller' THEN 'You did not answer an offer within 48 hours, so it closed.'
                  ELSE 'The buyer did not answer your counteroffer within 48 hours, so it closed.' END
           -- CHANGED 20261112004748 (owner 11-11): with a name, the seller reads who it was.
           WHEN r.awaiting = 'seller' AND r.buyer_name IS NOT NULL
             THEN format('You did not answer %s''s offer on "%s" within 48 hours, so it closed.', r.buyer_name, r.title)
           WHEN r.awaiting = 'seller' THEN format('You did not answer an offer on "%s" within 48 hours, so it closed.', r.title)
           ELSE format('%s did not answer your counteroffer on "%s" within 48 hours, so it closed.', COALESCE(r.buyer_name, 'The buyer'), r.title) END,
      '/declutter?tab=selling', r.buyer_id);
  END LOOP;

  FOR r IN
    UPDATE public.declutter_cart_items c SET reminded_24h_at = now()
     WHERE c.status = 'in_cart' AND c.reminded_24h_at IS NULL
       AND c.checkout_by > now() + interval '2 hours'
       AND c.checkout_by <= now() + interval '24 hours'
       -- BUY-1: only a hold longer than 24 hours (a free claim's 48) gets the 24-hour reminder; a 24-hour offer hold
       -- was told at the start, and a 30-minute Buy now hold has no time for it.
       AND c.checkout_by - c.created_at > interval '24 hours'
       -- 20261028235249: not while the buyer and seller are talking the handover through.
       AND NOT public.declutter_pair_talking(c.buyer_id, c.seller_id)
    RETURNING c.id, c.buyer_id, c.price_cents, c.source, (SELECT i.title FROM public.declutter_items i WHERE i.id = c.item_id) AS title
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
   -- Q2465: the reminder IS this step: sent strict; a failure clears this line's claim so the next run retries it.
   BEGIN
    -- 20261029025838: the reminder names its item and opens the buyer's own tab.
    IF r.price_cents = 0 THEN
      -- DA-12: a free item has no strike to threaten.
      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
      PERFORM public.declutter_notify_strict(r.buyer_id, 'declutter_sales', 'Choose a pickup within 24 hours',
        CASE WHEN r.title IS NULL THEN 'Your free item is held for you. Choose how you''ll pick it up within 24 hours or it goes back up.'
             ELSE format('"%s" is held for you. Choose how you''ll pick it up within 24 hours or it goes back up.', r.title) END,
        '/declutter?tab=buying');
    ELSIF r.source = 'buy' THEN
      -- DB-5: a Buy now line has no strike to threaten either.
      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Check out within 24 hours',
        CASE WHEN r.title IS NULL THEN 'You have an item waiting at checkout. Pay within 24 hours or it goes back up for sale.'
             ELSE format('"%s" is waiting at checkout. Pay within 24 hours or it goes back up for sale.', r.title) END,
        '/declutter?tab=buying');
    ELSE
    PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
    PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Check out within 24 hours',
      CASE WHEN r.title IS NULL THEN 'You have an item waiting in your cart. Check out within 24 hours or you get a strike.'
           ELSE format('"%s" is waiting in your cart. Check out within 24 hours or you get a strike.', r.title) END,
      '/declutter?tab=buying');
    END IF;
    v_r24 := v_r24 + 1;
   EXCEPTION WHEN OTHERS THEN
    -- The block's own savepoint undid the reminder; the claim is cleared here, outside it, so the next run sends it.
    UPDATE public.declutter_cart_items SET reminded_24h_at = NULL WHERE id = r.id;
    PERFORM public.log_cron_defect('declutter_deadline_sweep', 'reminder_24h:' || r.id::text, SQLERRM);
   END;
  END LOOP;
  FOR r IN
    UPDATE public.declutter_cart_items c SET reminded_2h_at = now()
     WHERE c.status = 'in_cart' AND c.reminded_2h_at IS NULL
       AND c.checkout_by > now() AND c.checkout_by <= now() + interval '2 hours'
       -- BUY-1: a 30-minute Buy now hold (even one checkout stretched to its Stripe page) gets no 2-hour reminder.
       AND c.checkout_by - c.created_at > interval '2 hours'
       -- 20261028235249: not while the buyer and seller are talking the handover through.
       AND NOT public.declutter_pair_talking(c.buyer_id, c.seller_id)
    RETURNING c.id, c.buyer_id, c.price_cents, c.source, (SELECT i.title FROM public.declutter_items i WHERE i.id = c.item_id) AS title
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
   -- Q2465: the reminder IS this step: sent strict; a failure clears this line's claim so the next run retries it.
   BEGIN
    -- 20261029025838: the reminder names its item and opens the buyer's own tab.
    IF r.price_cents = 0 THEN
      -- DA-12: a free item has no strike to threaten.
      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
      PERFORM public.declutter_notify_strict(r.buyer_id, 'declutter_sales', '2 hours left to choose a pickup',
        CASE WHEN r.title IS NULL THEN 'Choose how you''ll pick up your free item in the next 2 hours or it goes back up.'
             ELSE format('Choose how you''ll pick up "%s" in the next 2 hours or it goes back up.', r.title) END,
        '/declutter?tab=buying');
    ELSIF r.source = 'buy' THEN
      -- DB-5: a Buy now line has no strike to threaten either.
      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out',
        CASE WHEN r.title IS NULL THEN 'Pay in the next 2 hours or the item goes back up for sale.'
             ELSE format('Pay for "%s" in the next 2 hours or it goes back up for sale.', r.title) END,
        '/declutter?tab=buying');
    ELSE
    PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed
    PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out',
      CASE WHEN r.title IS NULL THEN 'Check out in the next 2 hours or you get a strike and the item goes back up for sale.'
           ELSE format('Check out "%s" in the next 2 hours or you get a strike and it goes back up for sale.', r.title) END,
      '/declutter?tab=buying');
    END IF;
    v_r2 := v_r2 + 1;
   EXCEPTION WHEN OTHERS THEN
    -- The block's own savepoint undid the reminder; the claim is cleared here, outside it, so the next run sends it.
    UPDATE public.declutter_cart_items SET reminded_2h_at = NULL WHERE id = r.id;
    PERFORM public.log_cron_defect('declutter_deadline_sweep', 'reminder_2h:' || r.id::text, SQLERRM);
   END;
  END LOOP;

  -- Missed checkouts. Lock order items -> orders -> lines, one line at a time.
  FOR r IN
    SELECT c.id, c.item_id
      FROM public.declutter_cart_items c
     WHERE c.status = 'in_cart' AND c.checkout_by <= now()
     ORDER BY c.item_id
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    PERFORM 1 FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
    SELECT c.*, i.title INTO v_line
      FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.id = r.id;
    IF v_line.status <> 'in_cart' THEN CONTINUE; END IF;
    -- Grace (BUY-1): starting checkout stretches the hold to its Stripe page's end
    -- (declutter_attach_checkout_session), so a payable order only gets 10 min
    -- past the deadline for Stripe's paid event to arrive. A payment that lands
    -- after the hold is released is refunded in full (declutter_mark_order_paid).
    IF v_line.order_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.declutter_orders o
                    WHERE o.id = v_line.order_id AND o.status = 'awaiting_payment'
                      AND v_line.checkout_by > now() - interval '10 minutes') THEN
      CONTINUE;
    END IF;
    BEGIN
      -- Who stopped this checkout? A seller who blocked the buyer backed out
      -- (row 19: seller strike); a seller who can no longer sell ends it with
      -- no strike for the buyer; otherwise the buyer missed it (rows 7, 59).
      -- user_blocks is read directly: are_users_blocked() answers only for
      -- parties or server context.
      IF EXISTS (SELECT 1 FROM public.user_blocks b
                  WHERE b.blocker_id = v_line.seller_id AND b.blocked_id = v_line.buyer_id) THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'seller_blocked', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'cancelled_by_seller', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        UPDATE public.declutter_items SET status = 'withdrawn', updated_at = now()
         WHERE id = v_line.item_id AND status = 'reserved';
        PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'The seller cancelled',
          format('The seller cancelled the sale of "%s". You were not charged and you get no strike.', v_line.title),
          '/declutter?tab=buying', v_line.seller_id);
        PERFORM public.declutter_give_strike(v_line.seller_id, 'seller', 'cancelled_after_offers', v_line.item_id,
          format('You blocked the buyer of "%s" after the sale, which cancels it.', v_line.title), v_line.id);
      -- CHANGED (DEC-501): the buyer blocked the seller. Checkout was refused across the block, so this is not a
      -- missed checkout: the line comes out of the cart with no strike for anyone (declutter_end_line_across_block).
      -- A trade line (swap_id set) is not ended here: it falls through to the $0 branch below, which puts the item
      -- back up and ends the whole trade (declutter_end_swap).
      ELSIF v_line.swap_id IS NULL AND EXISTS (SELECT 1 FROM public.user_blocks b
                     WHERE b.blocker_id = v_line.buyer_id AND b.blocked_id = v_line.seller_id) THEN
        IF public.declutter_end_line_across_block(r.id) THEN
          v_blocked := v_blocked + 1;
        END IF;
      ELSIF public.declutter_seller_out(v_line.seller_id) THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'seller_out', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'cancelled_by_seller', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        UPDATE public.declutter_items SET status = 'ended', updated_at = now()
         WHERE id = v_line.item_id AND status = 'reserved';
        PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'This sale was cancelled',
          format('"%s" can''t be sold right now, so the sale is cancelled. You were not charged and you get no strike.', v_line.title),
          '/declutter?tab=buying');
      -- 20261028235249 (owner 2026-10-28, Q2462 #3730): the two talked about the handover and no way that always
      -- works was shared, so the buyer could not check out: the sale ends with no strike for anyone.
      ELSIF public.declutter_pair_needs_talk(v_line.buyer_id, v_line.seller_id)
            AND EXISTS (SELECT 1 FROM public.declutter_handover_talks t
                         WHERE t.buyer_id = v_line.buyer_id AND t.seller_id = v_line.seller_id
                           AND t.opened_at >= v_line.created_at) THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'not_payable', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'missed', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        IF FOUND THEN
          v_talked := v_talked + 1;
          UPDATE public.declutter_items SET status = 'live', updated_at = now()
           WHERE id = v_line.item_id AND status = 'reserved';
          v_reopened := v_reopened + public.declutter_reopen_voided_offers(v_line.id);  -- BUY-1
          PERFORM public.declutter_notify(v_line.buyer_id, 'declutter_sales', 'Sale ended, no strike',
            format('You and the seller didn''t find a way to hand over "%s", so the sale ended. You were not charged and nobody gets a strike.', v_line.title),
            '/declutter?tab=buying', v_line.seller_id);
          PERFORM public.declutter_notify(v_line.seller_id, 'declutter_sales', 'Sale ended, no strike',
            format('You and the buyer didn''t find a way to hand over "%s", so the sale ended and it is back up for sale. Nobody gets a strike.', v_line.title),
            '/declutter?tab=selling', v_line.buyer_id);
        END IF;
      -- DA-12 (owner 2026-10-29): a free item whose 48 hours ran out goes back up with no strike for anyone.
      ELSIF v_line.price_cents = 0 THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'missed_checkout', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'missed', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        IF FOUND THEN
          v_free_missed := v_free_missed + 1;
          UPDATE public.declutter_items SET status = 'live', updated_at = now()
           WHERE id = v_line.item_id AND status = 'reserved';
          -- CHANGED (trades #4): money offers a $0 hold voided (a trade line's) reopen; a no-op for a real free item.
          v_reopened := v_reopened + public.declutter_reopen_voided_offers(v_line.id);
          -- CHANGED (trades #2): a trade line sends no free-item notice; the whole trade ends now, told once.
          IF v_line.swap_id IS NOT NULL THEN
            PERFORM public.declutter_end_swap(v_line.swap_id, NULL);
          ELSE
          PERFORM public.declutter_notify(v_line.buyer_id, 'declutter_sales', 'Free item went back up',
            format('You didn''t choose a pickup for "%s" within 48 hours, so it went back up. You get no strike.', v_line.title),
            '/declutter?tab=buying', v_line.seller_id);
          PERFORM public.declutter_notify(v_line.seller_id, 'declutter_sales', 'Free item is back up',
            format('The person getting "%s" didn''t choose a pickup within 48 hours, so it is back up. Nobody gets a strike.', v_line.title),
            '/declutter?tab=selling', v_line.buyer_id);
          END IF;
        END IF;
      -- DB-5 (owner 2026-10-30): Buy now goes straight to checkout, and backing out before paying is no strike.
      -- An accepted offer (source 'offer') still falls through to the strike below.
      ELSIF v_line.source = 'buy' THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'missed_checkout', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'missed', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        IF FOUND THEN
          v_buy_missed := v_buy_missed + 1;
          UPDATE public.declutter_items SET status = 'live', updated_at = now()
           WHERE id = v_line.item_id AND status = 'reserved';
          v_reopened := v_reopened + public.declutter_reopen_voided_offers(v_line.id);  -- BUY-1
          -- CHANGED (FTU-1062): told only when the payment page was opened; a Buy now left before that is quiet for both.
          IF public.declutter_seller_told_of_checkout(v_line.id, v_line.seller_id) THEN
          PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'Checkout closed',
            format('You didn''t pay for "%s" in time, so it went back up for sale. You were not charged and you get no strike.', v_line.title),
            '/declutter?tab=buying', v_line.seller_id);
          PERFORM public.declutter_notify(v_line.seller_id, 'new_offers', 'Buyer did not check out',
            format('The buyer did not pay for "%s" in time, so it is back up for sale.', v_line.title), '/declutter?tab=selling', v_line.buyer_id);
          END IF;
        END IF;
      -- CHANGED (DEC-500): a buyer at 3 strikes or suspended could not check out (declutter_start_checkout refuses them
      -- through declutter_assert_member), so this is not a missed checkout: the sale closes with no strike, the item goes
      -- back up, and both sides are told. The seller is not told why (the buyer's strikes or ban are theirs).
      ELSIF public.declutter_member_out(v_line.buyer_id) THEN
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'missed_checkout', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'missed', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        IF FOUND THEN
          v_buyer_out := v_buyer_out + 1;
          UPDATE public.declutter_items SET status = 'live', updated_at = now()
           WHERE id = v_line.item_id AND status = 'reserved';
          v_reopened := v_reopened + public.declutter_reopen_voided_offers(v_line.id);
          PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'Checkout closed',
            format('Declutter is paused on your account, so checkout for "%s" closed. You were not charged and this adds no strike.', v_line.title),
            '/declutter?tab=buying', v_line.seller_id);
          PERFORM public.declutter_notify(v_line.seller_id, 'declutter_sales', 'Sale closed',
            format('The buyer can''t check out right now, so "%s" is back up for sale.', v_line.title), '/declutter?tab=selling', v_line.buyer_id);
        END IF;
      ELSE
        UPDATE public.declutter_orders SET status = 'expired', close_reason = 'missed_checkout', closed_at = now()
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET status = 'missed', closed_at = now()
         WHERE id = r.id AND status = 'in_cart';
        IF FOUND THEN
          v_missed := v_missed + 1;
          -- Back on sale (rows 13/59).
          UPDATE public.declutter_items SET status = 'live', updated_at = now()
           WHERE id = v_line.item_id AND status = 'reserved';
          v_reopened := v_reopened + public.declutter_reopen_voided_offers(v_line.id);  -- BUY-1
          -- CHANGED (DEC-081, owner 2026-12-15 Q3 "A"): one seller's lines with one deadline are ONE checkout (a bundle
          -- the seller accepted, or several accepted offers taken together), so missing it is ONE strike, never one per
          -- item. A checkout already struck, in this run or an earlier one (a line retried after an error), adds none.
          v_checkout := v_line.buyer_id::text || ':' || v_line.seller_id::text || ':' || v_line.checkout_by::text;
          IF public.feature_enabled_for_user('declutter', v_line.buyer_id)
             AND (v_checkout = ANY (v_struck)
                  OR EXISTS (SELECT 1 FROM public.declutter_strikes s
                               JOIN public.declutter_cart_items c2 ON c2.id = s.cart_line_id
                              WHERE s.user_id = v_line.buyer_id AND s.reason = 'missed_checkout'
                                AND c2.seller_id = v_line.seller_id AND c2.checkout_by = v_line.checkout_by)) THEN
            v_one_checkout := v_one_checkout + 1;
            PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'Checkout closed',
              format('You didn''t pay for "%s" in time, so it went back up for sale. It was part of the same checkout as your strike, so it adds no other strike.', v_line.title),
              '/declutter?tab=buying', v_line.seller_id);
          ELSIF public.feature_enabled_for_user('declutter', v_line.buyer_id) THEN
            v_struck := v_struck || v_checkout;
            -- The other lines of this checkout that are missed now too (they come next in this run).
            SELECT count(*) INTO v_more FROM public.declutter_cart_items c2
             WHERE c2.buyer_id = v_line.buyer_id AND c2.seller_id = v_line.seller_id AND c2.id <> v_line.id
               AND c2.status = 'in_cart' AND c2.source = 'offer' AND c2.price_cents > 0
               AND c2.checkout_by = v_line.checkout_by;
            -- BUY-1: "in time", since an accepted offer now has 24 hours (a line made before this has 48).
            PERFORM public.declutter_give_strike(v_line.buyer_id, 'buyer', 'missed_checkout', v_line.item_id,
              CASE WHEN v_more > 0
                   THEN format('You did not check out "%s" and %s more from the same seller in time. It was one checkout, so it is one strike.', v_line.title, v_more)
                   ELSE format('You did not check out "%s" in time.', v_line.title) END, v_line.id);
          ELSE
            -- Row 62: the switch was turned off for this buyer mid-sale.
            v_unstruck := v_unstruck + 1;
            PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'Checkout closed',
              format('Checkout for "%s" closed. You were not charged and you get no strike.', v_line.title),
              '/declutter?tab=buying', v_line.seller_id);
          END IF;
          PERFORM public.declutter_notify(v_line.seller_id, 'new_offers', 'Buyer did not check out',
            format('The buyer did not pay for "%s" in time, so it is back up for sale.', v_line.title), '/declutter?tab=selling', v_line.buyer_id);
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad line never stops every other missed checkout; it is retried
      -- on the next run (the line is still in_cart) and filed where ops reads it.
      PERFORM public.log_cron_defect('declutter_deadline_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;

  -- 20261028235249: talks past their 72 hours close (after the lines above were judged with them).
  UPDATE public.declutter_handover_talks SET closed_at = now()
   WHERE closed_at IS NULL AND expires_at <= now();

  -- CHANGED (DEC-496): one review ask, 7 days after the handover, to a side that hasn't reviewed. Never stops the sweep.
  BEGIN
    v_review_asks := public.declutter_review_reminders();
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.log_cron_defect('declutter_deadline_sweep', 'review_reminders', SQLERRM);
  END;

  RETURN jsonb_build_object('offers_expired', v_expired, 'reminded_24h', v_r24,
                            'reminded_2h', v_r2, 'checkouts_missed', v_missed, 'missed_without_strike', v_unstruck,
                            'ended_after_talk', v_talked, 'free_missed_without_strike', v_free_missed,
                            'buy_missed_without_strike', v_buy_missed,  -- DB-5
                            'offers_reopened', v_reopened,  -- BUY-1
                            'ended_across_block', v_blocked, 'review_reminders', v_review_asks,  -- DEC-501, DEC-496
                            'buyer_out_without_strike', v_buyer_out,  -- CHANGED (DEC-500)
                            'same_checkout_without_strike', v_one_checkout);  -- CHANGED (DEC-081)
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_deadline_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_deadline_sweep() TO service_role;

-- declutter_remove_cart_item: restated from its newest definition (20261209140000); changes marked FTU-1062.
CREATE OR REPLACE FUNCTION public.declutter_remove_cart_item(p_line_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item uuid;
  v_swap uuid;
  l record;
  o public.declutter_orders;  -- a row type, so o.id reads NULL when the line has no order
  v_status text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT c.item_id, c.swap_id INTO v_item, v_swap FROM public.declutter_cart_items c WHERE c.id = p_line_id AND c.buyer_id = v_uid;
  IF v_item IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Lock order: items (id order; a trade line takes both of the trade's items, end_swap's order) -> orders -> lines.
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id = v_item
      OR i.id IN (SELECT f.item_id FROM public.declutter_swap_offers f WHERE f.id = v_swap
                  UNION ALL SELECT f.offered_item_id FROM public.declutter_swap_offers f WHERE f.id = v_swap)
   ORDER BY i.id FOR UPDATE;
  SELECT c.*, i.title INTO l
    FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
   WHERE c.id = p_line_id AND c.buyer_id = v_uid;
  IF l.order_id IS NOT NULL THEN
    SELECT x.* INTO o FROM public.declutter_orders x WHERE x.id = l.order_id FOR UPDATE;
  END IF;
  PERFORM 1 FROM public.declutter_cart_items c WHERE c.id = p_line_id FOR UPDATE;
  SELECT c.status INTO v_status FROM public.declutter_cart_items c WHERE c.id = p_line_id;
  IF v_status = 'removed' THEN
    RETURN 'already';
  END IF;
  IF v_status <> 'in_cart' THEN
    RAISE EXCEPTION 'not_in_cart' USING ERRCODE = '55000', HINT = 'This item is not in your cart any more.';
  END IF;
  -- CHANGED (DEC-129): the page's own window, ended early once declutter-checkout closed the page on Stripe. An order
  -- attached before 20261209140000 has no window and keeps the old order-age rule.
  IF o.id IS NOT NULL AND o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL
     AND COALESCE(o.checkout_page_open_until, o.created_at + interval '35 minutes') > now() THEN
    RAISE EXCEPTION 'checkout_open' USING ERRCODE = '55000',
      HINT = 'You opened checkout for this. Close the payment page, then try again in a few minutes.';
  END IF;

  UPDATE public.declutter_cart_items SET status = 'removed', closed_at = now()
   WHERE id = p_line_id AND status = 'in_cart';
  IF o.id IS NOT NULL AND o.status = 'awaiting_payment' THEN
    UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
     WHERE id = o.id AND status = 'awaiting_payment';
    UPDATE public.declutter_cart_items SET order_id = NULL
     WHERE order_id = o.id AND status = 'in_cart';
  END IF;
  IF public.declutter_seller_out(l.seller_id) THEN
    UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = l.item_id AND status = 'reserved';
  ELSE
    UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = l.item_id AND status = 'reserved';
    -- CHANGED (FTU-1062): a Buy now the seller was never told about goes back on sale without a word.
    IF l.swap_id IS NULL
       AND (l.source <> 'buy' OR l.price_cents = 0 OR public.declutter_seller_told_of_checkout(l.id, l.seller_id)) THEN
      PERFORM public.declutter_notify(l.seller_id, 'new_offers', 'Back on sale',
        format('The buyer let "%s" go before checking out. It''s back on sale.', l.title),
        '/declutter?tab=selling', v_uid);
    END IF;
  END IF;
  -- CHANGED (trades, lead 11-08): removing a trade line backs out of the whole trade now: the other side's line is
  -- released, money offers the holds voided reopen on both items, and both sides get one "Trade cancelled" notice.
  IF l.swap_id IS NOT NULL THEN
    PERFORM public.declutter_end_swap(l.swap_id, v_uid);
  END IF;
  RETURN 'removed';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_remove_cart_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_remove_cart_item(uuid) TO authenticated, service_role;
