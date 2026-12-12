-- FTUD-H7 (Declutter first-time-user findings 12-11): listing lifecycle and free picks.
--   declutter_pick_free_request (20261211235500, FTUD-309, which restated 20261211230000): FTUD-48 a pick less than 2 hours before the asked pickup time
--     is refused (request_time_too_soon), so the asker is never picked minutes before a time they then can't cancel.
--   declutter_reopen_listing (20261103044956): FTUD-50 a 'rejected' listing goes back to her draft with its photos
--     ("Fix and send again"); 'removed' still never does. FTUD-49 a listing the four-round rule ended (no haul-away
--     holds it) goes back to her draft with its rounds reset ("List it again").
--   declutter_withdraw_item (20261209210000, Q4-53): FTUD-49 "Take down" on an ended listing no haul-away holds makes it
--     'withdrawn' (before, it stayed 'ended' with its photos deleted).
--   declutter_admin_review_item (20261103221614): FTUD-50 the rejection notice is titled "Your listing wasn't approved"
--     and says the next step.
--   declutter_notice_type (20261211230000): lists the new title beside the old one (rows already sent keep their kind).
--   trg_email_declutter_notice (20261211190000, Q4-48): the new title is emailed like the old one (DROP + CREATE).
-- Each function is restated from its newest definition; changes marked CHANGED FTUD-4x. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/ftudH7ListingLifecycle.pglite.mjs (3 replays).


CREATE OR REPLACE FUNCTION public.declutter_pick_free_request(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_req record;
  v_item record;
  v_line uuid;
  r record;
  v_handover text;
  v_place public.declutter_porch_places%ROWTYPE;
  v_local timestamp;
  v_has_places boolean;
  v_order uuid;
  v_title text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  SELECT * INTO v_req FROM public.declutter_free_requests WHERE id = p_request_id;
  IF NOT FOUND OR v_req.seller_id <> v_uid THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT i.id, i.status, i.current_price_cents, i.title INTO v_item
    FROM public.declutter_items i WHERE i.id = v_req.item_id AND i.seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Re-read under the item lock: a withdraw or a second pick may have landed first.
  SELECT * INTO v_req FROM public.declutter_free_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req.status <> 'open' THEN
    RAISE EXCEPTION 'request_not_open' USING ERRCODE = '55000', HINT = 'That person took back their ask.';
  END IF;
  -- ── A3-57: an ask whose own pickup time has passed can't be picked (the sweep closes it and tells the asker). ──
  IF v_req.pickup_at IS NOT NULL AND v_req.pickup_at <= now() THEN
    RAISE EXCEPTION 'request_time_passed' USING ERRCODE = '55000',
      HINT = 'Their pickup time has passed. Pick someone else.';
  END IF;
  -- CHANGED FTUD-48: a pick needs at least 2 hours before the asked time, so the asker has time to plan (and to cancel
  -- before the time comes instead of a no-show). The asker can move their ask to a later time; the giver can pick someone else.
  IF v_req.pickup_at IS NOT NULL AND v_req.pickup_at < now() + interval '2 hours' THEN
    RAISE EXCEPTION 'request_time_too_soon' USING ERRCODE = '55000',
      HINT = 'Their pickup is less than 2 hours away, too soon to plan. Pick someone else, or wait for them to pick a later time.';
  END IF;
  IF v_item.status <> 'live' OR v_item.current_price_cents <> 0 THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000';
  END IF;
  IF public.are_users_blocked(v_uid, v_req.requester_id) OR public.declutter_member_out(v_req.requester_id) THEN
    RAISE EXCEPTION 'requester_unavailable' USING ERRCODE = '55000', HINT = 'That person can''t take items right now. Pick someone else.';
  END IF;
  -- Close the asks first, so the item-left-live trigger finds none open.
  UPDATE public.declutter_free_requests SET status = 'picked', closed_at = now() WHERE id = p_request_id;
  FOR r IN
    UPDATE public.declutter_free_requests SET status = 'not_picked', closed_at = now()
     WHERE item_id = v_item.id AND status = 'open'
    RETURNING requester_id
  LOOP
    PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'It went to someone else',
      -- CHANGED Q5-31 (DEC-410): the item is gone for them, so the link is the free items.
      format('"%s" went to someone else. Thanks for asking. Here are other free things near you.', v_item.title),
      '/declutter?tab=free', v_uid);
  END LOOP;

  -- ── Owner 11-01: the asked time becomes the confirmed pickup, when it still can (header). ──
  IF v_req.pickup_at IS NOT NULL
     AND v_req.pickup_at > now()
     AND v_req.pickup_at + interval '30 minutes' <= now() + interval '7 days'
     -- CHANGED (owner 2026-11-20): no ID check for a free claimer, so the asked time is booked for everyone.
     -- CHANGED (FTU-1761): a checkout of theirs with this giver waiting on its payment page no longer throws the time
     -- away; the free order below is made already paid, so it never meets declutter_orders_one_awaiting.
     AND NOT EXISTS (SELECT 1 FROM public.declutter_items i
                      WHERE i.id = v_item.id AND i.is_seed AND public.seed_hidden_for(v_req.requester_id))
  THEN
    v_local := v_req.pickup_at AT TIME ZONE 'America/Chicago';
    v_has_places := EXISTS (SELECT 1 FROM public.declutter_porch_places pl WHERE pl.seller_id = v_uid);
    IF v_has_places THEN
      -- The picked person's saved place first, else the first place by position; only a place open at that time.
      SELECT pl.* INTO v_place
        FROM public.declutter_porch_places pl
        LEFT JOIN public.declutter_porch_place_choices ch
          ON ch.place_id = pl.id AND ch.buyer_id = v_req.requester_id AND ch.seller_id = v_uid
       WHERE pl.seller_id = v_uid
         AND EXISTS (
           SELECT 1 FROM jsonb_array_elements(
                    coalesce(pl.windows, public.declutter_place_windows_fill(NULL, pl.seller_id, pl.weekdays))) e
            WHERE (e ->> 'weekday')::int = extract(dow FROM v_local)::int
              AND v_local::time >= (e ->> 'starts')::time
              AND (e ->> 'ends')::time >= (e ->> 'starts')::time + interval '30 minutes'
              AND v_local::time <= (e ->> 'ends')::time - interval '30 minutes')
       ORDER BY (ch.place_id IS NULL), pl.position
       LIMIT 1
       FOR SHARE OF pl;
    END IF;
    -- A way this item allows, by declutter_handover_refused's rule for one line (its ticks; an older item with none,
    -- every way but porch when porch_ok is off): porch when it takes porch pickup, else the giver's home.
    -- A giver with no places keeps porch pickups to their porch days (declutter_order_slot_in_windows' rule).
    SELECT CASE WHEN i.porch_ok AND (i.handovers IS NULL OR 'porch' = ANY (i.handovers))
                     AND (v_has_places OR COALESCE(public.declutter_is_porch_day(v_uid, extract(dow FROM v_local)::smallint), false))
                  THEN 'porch'
                WHEN i.handovers IS NULL OR 'pickup_home' = ANY (i.handovers) THEN 'pickup_home'
           END INTO v_handover
      FROM public.declutter_items i WHERE i.id = v_item.id;
    IF NOT ((v_has_places AND v_place.id IS NOT NULL)
            OR (NOT v_has_places AND public.declutter_slot_in_windows(v_uid, v_req.pickup_at))) THEN
      v_handover := NULL;
    END IF;
    IF v_handover IS NOT NULL THEN
    BEGIN
      -- The item set aside for them, as declutter_take_item does for a free claim, without its 48-hour notices.
      UPDATE public.declutter_items SET status = 'reserved', updated_at = now()
       WHERE id = v_item.id AND status = 'live'
      RETURNING title INTO v_title;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Someone else got this item first.';
      END IF;
      INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, price_cents, source, offer_id, checkout_by)
      VALUES (v_item.id, v_req.requester_id, v_uid, 0, 'buy', NULL, now() + public.declutter_hold_length(0, 'buy'))
      RETURNING id INTO v_line;
      FOR r IN
        UPDATE public.declutter_offers
           SET status = 'voided', close_reason = 'hold', closed_at = now(), updated_at = now(), voided_by_line = v_line
         WHERE item_id = v_item.id AND status = 'open'
        RETURNING id
      LOOP
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      END LOOP;
      -- The order, exactly as declutter_checkout_free makes it: $0 everywhere, paid_with 'free', paid at once.
      -- CHANGED (FTU-1761): made with status 'paid' (and card_fee_cents 0), so it never meets declutter_orders_one_awaiting
      -- beside a checkout of theirs that waits on its payment page. paid_at is set after the hours check, as before.
      INSERT INTO public.declutter_orders (buyer_id, seller_id, handover, items_cents, premium_cents, tax_cents,
                                           delivery_cents, total_cents, setup_fee_cents, paid_with,
                                           status, card_fee_cents)
      VALUES (v_req.requester_id, v_uid, v_handover, 0, 0, 0, 0, 0, 0, 'free', 'paid', 0)
      RETURNING id INTO v_order;
      UPDATE public.declutter_cart_items c SET order_id = v_order WHERE c.id = v_line;
      IF v_place.id IS NOT NULL THEN
        INSERT INTO public.declutter_order_porch_places (order_id, seller_id, place_id, label, address, area, lat, lng, weekdays)
        VALUES (v_order, v_uid, v_place.id, v_place.label, v_place.address, v_place.area, v_place.lat, v_place.lng, v_place.weekdays);
      END IF;
      -- The time must pass the order's own check, as declutter_book_pickup would make the picked person pass it;
      -- when it does not, everything since BEGIN is undone and the old path runs.
      IF NOT public.declutter_order_slot_in_windows(v_order, v_uid, v_req.pickup_at) THEN
        RAISE EXCEPTION 'free_pick_time_unusable' USING ERRCODE = 'LHFP1';
      END IF;
      -- CHANGED (FTU-1761): paid_at alone now (the status is already 'paid'); the admin activity bell's "Order paid"
      -- still fires on it (admin_activity_on_declutter_order: paid_at from NULL to set).
      UPDATE public.declutter_orders SET paid_at = now() WHERE id = v_order AND paid_at IS NULL;
      UPDATE public.declutter_cart_items c SET status = 'paid', closed_at = now()
       WHERE c.id = v_line AND c.status = 'in_cart';
      UPDATE public.declutter_items SET status = 'sold', updated_at = now() WHERE id = v_item.id AND status = 'reserved';
      -- The booking, as declutter_book_pickup's first booking makes it.
      INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
      VALUES (v_order, v_req.requester_id, v_uid, v_req.pickup_at, v_req.pickup_at + interval '30 minutes');
      -- CHANGED Q5-31 (DEC-395): the order's own pickup window, as declutter_book_pickup sets it (the porch window for a
      -- porch pickup), so declutter_pickup_when has a time.
      UPDATE public.declutter_orders
         SET pickup_slot_start = v_req.pickup_at,
             pickup_slot_end = COALESCE(public.declutter_checkout_pickup_end(v_order, v_uid, v_handover, v_req.pickup_at),
                                        v_req.pickup_at + interval '30 minutes')
       WHERE id = v_order;
      INSERT INTO public.declutter_handovers (order_id, code) VALUES (v_order, public.declutter_new_handover_code())
      ON CONFLICT (order_id) DO NOTHING;
      -- CHANGED FTUD-309: names porch or door, says "in Buying" (not "in your order"), and opens this order.
      PERFORM public.declutter_notify(v_req.requester_id, 'payment', 'It''s yours',
        format('"%s" is yours. %s %s; the address is in Buying. Nothing is charged.', v_title,
               CASE WHEN v_handover = 'porch' THEN 'Porch pickup is' ELSE 'Pickup at their door is' END,
               replace(to_char(v_req.pickup_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD, FMHH12:MI AM'), ':00 ', ' ')),  -- CHANGED Q5-31 (DEC-405)
        format('/declutter?tab=buying&order=%s', v_order), v_uid);
      RETURN v_line;
    EXCEPTION WHEN SQLSTATE 'LHFP1' THEN
      v_line := NULL;
    END;
    END IF;
  END IF;

  v_line := public.declutter_take_item(v_item.id, v_req.requester_id, 0, 'buy', NULL);
  RETURN v_line;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_pick_free_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_pick_free_request(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_reopen_listing(p_item_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED FTUD-50: a listing that wasn't approved ('rejected') comes back to her draft with its photos ("Fix and send
  -- again"); one removed by the team ('removed') never comes back.
  -- CHANGED FTUD-49: a listing ended by the four-round rule (no haul-away holds it) comes back to her draft as a fresh
  -- listing ("List it again"): its rounds start over when she posts it (the listing-rounds trigger sets listed_until).
  IF v_item.status = 'ended' THEN
    IF EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id)
       OR NOT (v_item.relist_count >= 3 AND v_item.listed_until IS NOT NULL AND v_item.listed_until <= now()) THEN
      RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
    END IF;
    UPDATE public.declutter_items
       SET status = 'draft', relist_count = 0, listed_until = NULL, round_nudged = NULL, updated_at = now()
     WHERE id = p_item_id;
    RETURN 'draft';
  END IF;
  IF v_item.status NOT IN ('withdrawn', 'rejected') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  UPDATE public.declutter_items SET status = 'draft', updated_at = now() WHERE id = p_item_id;
  RETURN 'draft';
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_reopen_listing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_reopen_listing(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_withdraw_item(p_item_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  v_paths text[];
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Not the selling gate on purpose: an under-18 or struck member may still
  -- take their own listing down.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- rejected / removed / ended: off sale already, but their photos were
  -- still attached and public by URL (lh-authz-rls review should-fix 2), so
  -- they may be detached too. Reserved / sold / completed are not the
  -- seller's to pull (later slices). 'paused' (board 158) is the seller's own.
  IF v_item.status NOT IN ('draft', 'pending_review', 'live', 'paused', 'rejected', 'removed', 'ended') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  -- B46: the listing's open offers close now (buyers told, nothing charged)
  -- instead of later reading "the seller did not answer".
  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'taken_down', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Item taken down',
      format('The seller took "%s" down, so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  SELECT COALESCE(array_agg(storage_path ORDER BY position), ARRAY[]::text[]) INTO v_paths
    FROM public.declutter_item_photos WHERE item_id = p_item_id;

  IF v_item.status = 'draft' THEN
    DELETE FROM public.declutter_items WHERE id = p_item_id;
  ELSE
    DELETE FROM public.declutter_item_photos WHERE item_id = p_item_id;
    DELETE FROM public.declutter_watchlist WHERE item_id = p_item_id;
    UPDATE public.declutter_items
       -- CHANGED FTUD-49: an ended listing no haul-away holds is taken down for real (it leaves "Off sale").
       SET status = CASE WHEN v_item.status IN ('pending_review', 'live', 'paused') THEN 'withdrawn'
                         WHEN v_item.status = 'ended' AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id)
                           THEN 'withdrawn'
                         ELSE v_item.status END,
           updated_at = now()
     WHERE id = p_item_id;
  END IF;
  RETURN v_paths;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_withdraw_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_withdraw_item(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_review_item(p_item_id uuid, p_approve boolean, p_note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_status text;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_title text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  IF NOT p_approve AND v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required'
      USING ERRCODE = '22023', HINT = 'Say why the listing is not approved.';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT seller_id INTO v_seller FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_pending' USING ERRCODE = '22023';
  END IF;
  -- lh-authz-rls review must-fix 1: an admin never reviews their own listing.
  IF v_seller = v_uid THEN
    RAISE EXCEPTION 'own_listing' USING ERRCODE = '42501', HINT = 'Another admin must review your own listing.';
  END IF;
  -- Must-fix 2: approval puts the listing in front of buyers NOW, so the
  -- seller must still be allowed to sell now: not banned, fewer than 3
  -- active Declutter strikes, not under 18, payout setup done.
  IF p_approve AND (
       EXISTS (SELECT 1 FROM public.profiles pr
                WHERE pr.user_id = v_seller
                  AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                  AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
       OR public.declutter_active_strike_count(v_seller) >= 3
       OR public.member_under_18(v_seller)) THEN
    -- No payout check (owner 2026-10-27, list first, set up at first sale).
    RAISE EXCEPTION 'seller_not_eligible'
      USING ERRCODE = '22023', HINT = 'The seller cannot sell right now (restricted, strikes or age). Reject it instead.';
  END IF;

  v_status := CASE WHEN p_approve THEN 'live' ELSE 'rejected' END;
  UPDATE public.declutter_items
     SET status = v_status,
         admin_approved_at = CASE WHEN p_approve THEN now() ELSE admin_approved_at END,
         live_at = CASE WHEN p_approve THEN now() ELSE live_at END,
         updated_at = now()
   WHERE id = p_item_id AND status = 'pending_review';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_pending' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_item_private SET review_note = v_note, updated_at = now() WHERE item_id = p_item_id;

  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE WHEN p_approve THEN 'declutter_listing_approved' ELSE 'declutter_listing_rejected' END,
          'declutter_item', p_item_id::text, jsonb_build_object('note', v_note));
  -- Q2414 (owner walkthrough 2026-10-27): the seller hears the decision, as the
  -- Selling tab promises. Through declutter_notify (bell + push, respects prefs).
  SELECT title INTO v_title FROM public.declutter_items WHERE id = p_item_id;
  IF p_approve THEN
    PERFORM public.declutter_notify(v_seller, 'info', 'Your listing is live',
      '"' || COALESCE(v_title, 'Your item') || '" is approved. Buyers can see it now.',
      '/declutter?tab=selling', v_uid);
  ELSE
    -- CHANGED FTUD-50: the title says what happened, and the message says the next step.
    PERFORM public.declutter_notify(v_seller, 'info', 'Your listing wasn''t approved',
      '"' || COALESCE(v_title, 'Your item') || '" wasn''t approved: ' || v_note
        || ' Open it on your Selling tab and tap Fix and send again.',
      '/declutter?tab=selling', v_uid);
  END IF;
  RETURN v_status;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_admin_review_item(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_review_item(uuid, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_notice_type(p_type text, p_title text, p_link text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    -- The caller already chose a Declutter kind.
    WHEN p_type IN ('declutter_listings', 'declutter_offers', 'declutter_sales', 'declutter_pickups',
                    'declutter_refunds', 'declutter_price_drops', 'declutter_wanted', 'declutter_questions') THEN p_type
    -- Shops audit 11-08 #6 (20261108201153): Shops has its own kinds. A caller's own Shops kind is kept; every other
    -- notice that opens a Shops screen is filed by its link: a shop chat (?talk=) is a message, the shop's own settings
    -- page and strikes are updates, and everything else (orders, money, handovers, custom requests, refunds) is an order.
    WHEN p_type IN ('shops_orders', 'shops_messages', 'shops_updates') THEN p_type
    WHEN p_link LIKE '/shops%' THEN
      CASE WHEN p_link LIKE '%?talk=%' OR p_link LIKE '%&talk=%' THEN 'shops_messages'
           WHEN p_link LIKE '/shops/mine%' OR p_title IN ('Shops strike') THEN 'shops_updates'
           ELSE 'shops_orders' END
    -- Not a Declutter screen: setup jobs, admin alerts, earnings.
    WHEN p_link IS NULL OR p_link NOT LIKE '/declutter%' THEN p_type
    -- A Helpr's delivery work is work, not their own buying or selling.
    WHEN p_link LIKE '/declutter?view=deliver%' OR p_link LIKE '/declutter?tab=deliver%' THEN p_type
    -- Saved-search matches have their own per-search switches.
    WHEN p_type = 'job_match' THEN p_type
    WHEN p_title IN ('Listing sent for review', 'Your listing is live', 'Your listing needs a change', 'Your listing wasn''t approved',
                     'Your item is now free', 'Haul-away is open', 'Haul-away not booked',
                     'Haul-away refunded', 'Back on sale', 'Donation receipt',
                     -- Listing rounds (sell flow, 20261028164424, lands after this file)
                     'Your listing goes back up soon', 'Your listing renews soon', 'Your listings renew soon',
                     'Your listing comes down soon',
                     'Back up for another 30 days', 'Your listing came down',
                     -- 20261204073355: a giver with no pickup times open learns someone wanted their free item
                     'Someone wants your free item')
      THEN 'declutter_listings'
    WHEN p_title IN ('New offer', 'New counteroffer', 'Offer declined', 'Offer withdrawn', 'Offer expired',
                     'Item no longer available', 'Item paused', 'Item taken down', 'Item off sale',
                     'Now free', 'Item came down',
                     -- Smart offers (20261029162620): an offer the seller's rules answered.
                     'Offer accepted automatically', 'Offer answered automatically',
                     -- Bundle requests (20261104103528): an ask and its answers are offers.
                     'Bundle request', 'Bundle request declined', 'Bundle request closed', 'Bundle request expired',
                     -- CHANGED (Q3-31 titles, 20261209082211): a manager's answer to an offer, told to the seller. Listed
                     -- explicitly; the kind is the one the 'new_offers' fallback already gave.
                     'Offer accepted for you', 'Offer declined for you')
      THEN 'declutter_offers'
    WHEN p_title IN ('It''s yours', 'Reserved for you: check out within 48 hours',
                     'It''s yours: pick a pickup within 48 hours', 'Free item claimed',
                     -- F508 (20261110205345): the same notices with titles that fit a lock screen
                     'It''s yours: pick a pickup time', 'Reserved for you: check out in 24 hours',
                     'Reserved: check out within 30 minutes', 'Bundle accepted: waiting on payment',
                     'Someone claimed your free item', 'Sold: waiting for the buyer to pay',
                     'Check out within 24 hours', '2 hours left to check out', 'Checkout closed',
                     'Buyer did not check out', 'The seller cancelled', 'This sale was cancelled',
                     'Sale cancelled', 'Free pickup cancelled', 'Payment received', 'Buyer paid',
                     -- 20261203191532: no pickup time was open before the deadline, so the order is cancelled (no strike)
                     'No pickup time was open',
                     'Card saved', 'Handover done', 'Enjoy your item', 'Amount owed', 'Amount owed added',
                     'An amount owed comes out of your next payout', 'Setup fee coming back',
                     'Delivery pay raised', 'Your raise is coming back',
                     -- Shipping S6 (20261102030530, 20261102055653)
                     'Order cancelled: no charge', 'Shipping label added to what you owe', 'Don''t ship it',
                     -- Bundle requests (20261104103528): an accepted bundle waits to be paid, like 'Check out within 24 hours'.
                     'Bundle accepted: pay within 24 hours', 'Save a card to get your bundle',
                     -- DEC-294 (20261203231748): admin_payout_settle_by_hand tells a seller their payout went out
                     'Your payout was sent')
      THEN 'declutter_sales'
    WHEN p_title IN ('Pickup booked', 'Pickup time changed', 'Pickup time cancelled', 'You missed your pickup',
                     -- 20261207174354 (FTU-0813): a meetup's booked / moved notice
                     'Meeting booked', 'Meeting time changed',
                     -- 20261203175522: the same notice for a free pickup
                     'You missed your free pickup',
                     'Your buyer is at the meeting spot', 'The seller is at the meeting spot',
                     'Your item is on the porch', 'Your item was picked up', 'Picked up', 'Delivered',
                     'Delivery booked', 'Delivery changed', 'Delivery coming up', 'Delivery time kept',
                     'Delivery time changed', 'New delivery time asked', 'Pick a new delivery time',
                     'Buyer is picking a delivery time', 'Your items were delivered', 'Your item is on its way',
                     'A Helpr took your delivery', 'A Helpr will pick it up', 'Helpr pickup booked',
                     'Finding another Helpr', 'The Helpr couldn''t pick up', 'Your delivery is on hold',
                     'Your delivery fell through', 'No Helpr took your delivery', 'The buyer will pick it up')
      THEN 'declutter_pickups'
    WHEN p_title IN ('Refund request', 'Refund request withdrawn', 'Refund on its way', 'Buyer refunded',
                     'Your refund did not go through', 'Your refund is being sent by hand',
                     'The seller agreed to a full refund', 'Full refund agreed',
                     'The seller offered a part refund', 'The seller said no',
                     'Louisiana Helpr will decide', 'Louisiana Helpr decided',
                     -- F503 (20261110202142): the decision notices' titles by outcome
                     'Sale is final', 'The free handover stands', 'Free pickup cancelled by our team',
                     'Part refund on your Declutter order', 'Refund on your Declutter order',
                     'We reviewed your delivery problem', 'Sale cancelled after delivery problem',
                     'A problem was reported on your sale', 'You got a Declutter strike',
                     -- CHANGED (DEC-256, 20261209171446): the buyer's own title for the same problem notice. Listed
                     -- explicitly; the kind is the one the 'warning' fallback already gave.
                     'A problem was reported on your purchase',
                     'Your strike was removed',
                     -- Shipping S6 (20261102051521)
                     'Shipping refund on its way')
      THEN 'declutter_refunds'
    -- CHANGED (FTU-1310): the reply's new title keeps the Wanted kind; the old title stays for rows already sent.
    WHEN p_title IN ('A seller has a match', 'Offer on your Wanted post')
      THEN 'declutter_wanted'
    WHEN p_title IN ('New question', 'The seller answered')
      THEN 'declutter_questions'
    -- A title nobody listed yet still lands in the Declutter group, by its old type.
    WHEN p_type IN ('new_offers', 'expired') THEN 'declutter_offers'
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'transit_updates') THEN 'declutter_pickups'
    WHEN p_type IN ('warning', 'system_alert') THEN 'declutter_refunds'
    WHEN p_type IN ('payment', 'financial_alerts') THEN 'declutter_sales'
    WHEN p_type IN ('info', 'success') THEN 'declutter_listings'
    ELSE p_type
  END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_notice_type(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_notice_type(text, text, text) TO service_role;

-- FTUD-50: the renamed rejection notice is emailed like the old title was.
DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;
CREATE TRIGGER trg_email_declutter_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN ((NEW.type IN ('declutter_offers', 'declutter_sales', 'declutter_pickups', 'declutter_refunds', 'declutter_questions')
        AND NEW.title NOT IN (
          -- their own email already goes (header)
          'Payment received', 'Buyer paid', 'Refund on its way',
          'Delivery pay raised', 'Your raise is coming back', 'Shipping refund on its way',
          -- the payment page said it first (M4)
          'Card saved',
          -- each chat line: the delayed "Unread message" reminder is emailed instead
          'New message about your order', 'New message about a handover', 'New message about a delivery',
          -- an edit to an item someone offered on
          'Listing updated', 'Listing changed')
        AND NEW.title NOT LIKE 'Your payout for %'
        -- trade notices: trg_email_declutter_trade_notice (20261108195151) emails the ones that go, once
        AND NEW.title NOT IN (
          'New trade offer', 'Trade offer declined', 'Trade offer expired', 'Trade offer closed',
          'Trade offer: about 12 hours left', 'Trade accepted: choose a pickup within 48 hours',
          'Trade accepted: pick a pickup time',
          'Trade cancelled', 'Trade ended, no strike',
          'Trade offer withdrawn', 'Trade set: choose a pickup within 48 hours', 'Trade set: pick a pickup time',
          'You cancelled the trade'))
       -- DEC-470: a listing that is held, needs a change or came down, or a paid sale held for a check, is emailed too; no other listing notice is.
       OR (NEW.type = 'declutter_listings'
           AND NEW.title IN ('Your listing is waiting for a check', 'Your listing needs a change', 'Your listing wasn''t approved',
                             'Your listing came down', 'Your listing was taken down',
                             'Your sale is waiting for a check')))
  EXECUTE FUNCTION public.email_declutter_notice();
