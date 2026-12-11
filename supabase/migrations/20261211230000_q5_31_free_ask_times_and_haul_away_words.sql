-- Fix queue 1203, packet Q5-31 (Declutter: free items and donations): DEC-396, DEC-399, DEC-395, DEC-410, DEC-405,
-- DEC-486, DEC-566, FTU-1214, FTU-1004 (words and pickup times; no fee, ID or payment rule changes).
--   declutter_request_free_at (20261209211500): DEC-396 an ask must be at least 2 hours out, so the giver has time to
--     pick (the same pickup_time_unavailable error and hint family); DEC-399 moving the time of an open ask tells the giver.
--   declutter_pick_free_request (20261209210000): DEC-395 the booked free pickup also sets the order's pickup_slot_start/
--     pickup_slot_end (the porch window as declutter_book_pickup sets it) so declutter_pickup_when has a time;
--     DEC-410 an asker who was not picked is sent to the free items, not to a sold item; DEC-405 the "It's yours" time reads
--     "Sat, Dec 6, 9 AM", the app's one pickup-time style.
--   declutter_listing_rounds_sweep (20261211002000): DEC-486 "renews", not "goes back up", for a listing that is still up.
--   declutter_notice_type (20261209120008): lists the new title with the old one (rows already sent keep their kind).
--   declutter_haul_away_job_refunded (20261209180500), declutter_haul_away_sweep (20261203155736), declutter_donation_job_completed
--     (20261027222743): DEC-566, FTU-1214, FTU-1004 name the Selling tab, not "My listings" (links unchanged:
--     declutter_notice_link already rewrites ?view=mine).
-- Each function is restated from its newest definition; changes marked CHANGED Q5-31. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/q531FreeAskTimes.pglite.mjs (and src/test/fixQueue1203/q5-31.test.ts).

CREATE OR REPLACE FUNCTION public.declutter_request_free_at(p_item_id uuid, p_pickup_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_id uuid;
  v_old timestamptz;
  v_name text;
  v_title text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_pickup_at IS NULL OR p_pickup_at <= now() OR p_pickup_at > now() + interval '8 days' THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  -- CHANGED Q5-31 (DEC-396): at least 2 hours out, so the giver has time to pick before the ask closes.
  IF p_pickup_at < now() + interval '2 hours' THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick a time at least 2 hours from now, so the giver has time to pick.';
  END IF;
  -- CHANGED Q5-31 (DEC-399): the open ask's time before this call, to tell the giver when it moves.
  SELECT r.pickup_at INTO v_old FROM public.declutter_free_requests r
   WHERE r.item_id = p_item_id AND r.requester_id = v_uid AND r.status = 'open'
   LIMIT 1;
  -- Every guard of the ask itself first (ban, member, item visible and live, own item, free, pause, 3 at a time), so
  -- a hidden or unknown item answers item_not_found exactly as before, never a time error that says it exists.
  v_id := public.declutter_request_free(p_item_id);
  SELECT i.seller_id INTO v_seller FROM public.declutter_items i WHERE i.id = p_item_id;
  -- A time outside the giver's hours raises, which rolls back the ask and its notice with it (one statement).
  IF NOT public.declutter_seller_slot_open(v_seller, p_pickup_at) THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  -- CHANGED 20261209211500 (DEC-386): a day the pick could not book (a porch-only item on a giver with no places, on a
  -- day that is not one of their porch days) is refused too, so the asked time is never silently dropped at the pick.
  -- IS NOT TRUE, not NOT (...): a NULL on either side refuses instead of skipping the RAISE (refusalsFailClosedOnNull).
  IF (extract(dow FROM p_pickup_at AT TIME ZONE 'America/Chicago')::smallint
          = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  UPDATE public.declutter_free_requests r SET pickup_at = p_pickup_at
   WHERE r.id = v_id AND r.requester_id = v_uid AND r.status = 'open';
  -- CHANGED Q5-31 (DEC-399): an open ask whose time moved tells the giver (declutter_notify is the rule's own door).
  IF v_old IS NOT NULL AND v_old IS DISTINCT FROM p_pickup_at THEN
    SELECT i.title INTO v_title FROM public.declutter_items i WHERE i.id = p_item_id;
    v_name := COALESCE((SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p WHERE p.user_id = v_uid), 'Someone');
    PERFORM public.declutter_notify(v_seller, 'declutter_offers', 'Pickup time changed',
      format('%s moved their pickup for "%s" to %s.', v_name, v_title,
             replace(to_char(p_pickup_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD, FMHH12:MI AM'), ':00 ', ' ')),
      '/declutter/item/' || p_item_id::text, v_uid);
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_request_free_at(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_request_free_at(uuid, timestamptz) TO authenticated, service_role;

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
      PERFORM public.declutter_notify(v_req.requester_id, 'payment', 'It''s yours',
        format('"%s" is yours. Pickup is %s; the address is in your order. Nothing is charged.', v_title,
               replace(to_char(v_req.pickup_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD, FMHH12:MI AM'), ':00 ', ' ')),  -- CHANGED Q5-31 (DEC-405)
        '/declutter?view=cart', v_uid);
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

CREATE OR REPLACE FUNCTION public.declutter_listing_rounds_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_nudged integer := 0;
  v_relisted integer := 0;
  v_ended integer := 0;
  v_renewed integer := 0;
  v_errors integer := 0;
  it record;
  r record;
  v_left integer;
  v_day text;
BEGIN
  -- a. "Ends soon": once per round, 3 days ahead.
  FOR it IN
    SELECT i.id, i.seller_id, i.title, i.relist_count, i.listed_until
      FROM public.declutter_items i
     WHERE i.status = 'live'
       AND i.listed_until IS NOT NULL
       AND i.listed_until > now()
       AND i.listed_until <= now() + interval '3 days'
       AND i.round_nudged IS DISTINCT FROM i.relist_count
       -- Keep it up until it sells (owner 2026-10-29): no "ends soon" notice; it just renews.
       AND NOT public.declutter_keeps_up(i.id)
     ORDER BY i.listed_until
     LIMIT 500
  LOOP
    BEGIN
      -- Claimed under the row lock, skipping a row another sweep holds (it is told on the next run):
      -- never a plain UPDATE that waits while this run holds the rows it already claimed (review nit 2).
      SELECT i.id, i.current_price_cents INTO r
        FROM public.declutter_items i
       WHERE i.id = it.id AND i.status = 'live' AND i.round_nudged IS DISTINCT FROM it.relist_count
       FOR UPDATE SKIP LOCKED;
      -- Re-read under the row lock (declutter_set_keep_up takes the same lock): switched on since the scan, no notice.
      IF FOUND AND NOT public.declutter_keeps_up(it.id) THEN
        UPDATE public.declutter_items SET round_nudged = it.relist_count WHERE id = it.id;
        v_day := to_char(it.listed_until AT TIME ZONE 'America/Chicago', 'FMDay, Mon FMDD');
        v_left := 3 - it.relist_count;
        -- Only steps that exist (review should-fix 1): lowering the price (not for a free item), and after the
        -- last round a Helpr haul to donation (haul-away takes an 'ended' item). No "give it away" for an
        -- ended item: nothing moves one to the Free section.
        -- CHANGED Q5-31 (DEC-486): "renews", not "goes back up". CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(it.seller_id, 'info',
          CASE WHEN v_left > 0 THEN 'Your listing renews soon' ELSE 'Your listing comes down soon' END,
          CASE
            WHEN v_left > 0 AND r.current_price_cents > 0
              THEN format('"%s" hasn''t sold yet. On %s it renews for another 30 days on its own (%s more %s after this). A lower price can help it sell.',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'renewal' ELSE 'renewals' END)
            WHEN v_left > 0
              THEN format('No one has claimed "%s" yet. On %s it renews for another 30 days on its own (%s more %s after this).',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'renewal' ELSE 'renewals' END)
            -- HAUL-OPT-IN: the Helpr-to-donation step only for a seller who asked to be offered a haul-away.
            WHEN r.current_price_cents > 0 AND public.declutter_haul_away_opted_in(it.id)
              THEN format('"%s" has been up four times without selling. It comes down on %s. Lower the price now, or after that you can have a Helpr take it to donation.',
                          it.title, v_day)
            WHEN r.current_price_cents > 0
              THEN format('"%s" has been up four times without selling. It comes down on %s. You could lower the price now to help it sell.',
                          it.title, v_day)
            WHEN public.declutter_haul_away_opted_in(it.id)
              THEN format('No one has claimed "%s" after four rounds. It comes down on %s. After that you can have a Helpr take it to donation.',
                        it.title, v_day)
            ELSE format('No one has claimed "%s" after four rounds. It comes down on %s.',
                        it.title, v_day)
          END,
          '/declutter?view=selling',
          -- CHANGED (Q4-64 DEC-347): the summary.
          CASE WHEN v_left > 0 THEN 'Your listings renew soon' ELSE 'Your listings come down soon' END,
          CASE WHEN v_left > 0
            THEN '%s of your listings haven''t sold yet. Each one renews for another 30 days on its own. Open Selling to see them.'
            ELSE '%s of your listings have been up four times without selling. They come down in the next 3 days. Open Selling to see them.'
          END);
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      RAISE WARNING 'declutter_listing_rounds_sweep: notice for % failed: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_listing_rounds_sweep', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;

  -- b. A round ended: relist, or after the last round take it down.
  FOR it IN
    SELECT i.id
      FROM public.declutter_items i
     WHERE i.status = 'live' AND i.listed_until IS NOT NULL AND i.listed_until <= now()
     ORDER BY i.listed_until
     LIMIT 500
  LOOP
    BEGIN
      -- Under the row lock, re-read: a sale or a pause since the scan wins.
      SELECT i.id, i.seller_id, i.title, i.relist_count INTO r
        FROM public.declutter_items i
       WHERE i.id = it.id AND i.status = 'live' AND i.listed_until <= now()
       FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
      IF public.declutter_keeps_up(r.id) THEN
        -- Keep it up until it sells (owner 2026-10-29): another 30 days, no cap, no notice. relist_count is
        -- not counted up, so switching it off picks up the normal rounds where they were.
        UPDATE public.declutter_items
           SET listed_until = now() + interval '30 days', round_nudged = NULL, updated_at = now()
         WHERE id = r.id;
        v_renewed := v_renewed + 1;
      ELSIF r.relist_count < 3 THEN
        UPDATE public.declutter_items
           SET relist_count = r.relist_count + 1, listed_until = now() + interval '30 days', round_nudged = NULL, updated_at = now()
         WHERE id = r.id;
        -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(r.seller_id, 'info', 'Back up for another 30 days',
          format('"%s" is up again for 30 more days (round %s of 4).', r.title, r.relist_count + 2),
          '/declutter?view=selling',
          'Listings back up for 30 more days', '%s of your listings are up again for 30 more days.');
        v_relisted := v_relisted + 1;
      ELSE
        -- Its open offers close (buyers told, nothing charged), as a pause does.
        PERFORM public.declutter_listing_round_close_offers(r.id, r.title, r.seller_id);
        UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = r.id;
        -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(r.seller_id, 'info', 'Your listing came down',
          -- HAUL-OPT-IN: the Helpr-to-donation step only for a seller who asked to be offered a haul-away.
          CASE WHEN public.declutter_haul_away_opted_in(r.id)
            THEN format('"%s" was up four times without a buyer, so it''s off sale now. Open Selling to have a Helpr take it to donation.', r.title)
            ELSE format('"%s" was up four times without a buyer, so it''s off sale now.', r.title)
          END,
          '/declutter?view=selling',
          'Your listings came down',
          '%s of your listings were up four times without a buyer, so they''re off sale now. Open Selling to see them.');
        v_ended := v_ended + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      RAISE WARNING 'declutter_listing_rounds_sweep: item % not moved: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_listing_rounds_sweep', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;

  RETURN jsonb_build_object('nudged', v_nudged, 'relisted', v_relisted, 'renewed', v_renewed, 'ended', v_ended, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_listing_rounds_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_listing_rounds_sweep() TO service_role;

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
    WHEN p_title IN ('Listing sent for review', 'Your listing is live', 'Your listing needs a change',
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

CREATE OR REPLACE FUNCTION public.declutter_haul_away_job_refunded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_status text;
  -- DEC-535: a voided hold (payment 'cancelled', no fee kept) charged nothing; a refund gave it all back. A
  -- 'cancelled' job whose cancellation fee was kept (a gift-funded job cancelled late keeps the fee from the gift,
  -- void-cancelled-payments Q1806) is neither: it gets a neutral line that names no money.
  v_voided boolean := NEW.payment_status::text = 'cancelled' AND COALESCE(NEW.cancellation_fee_status::text, '') <> 'charged';
  v_fee_kept boolean := NEW.payment_status::text = 'cancelled' AND COALESCE(NEW.cancellation_fee_status::text, '') = 'charged';
BEGIN
  BEGIN
    FOR r IN
      SELECT h.item_id, h.prior_status FROM public.declutter_haul_aways h
       WHERE h.job_id = NEW.id ORDER BY h.item_id
    LOOP
      SELECT i.status INTO v_status FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id AND h.job_id = NEW.id FOR UPDATE;
      DELETE FROM public.declutter_haul_aways WHERE item_id = r.item_id AND job_id = NEW.id;
      IF NOT FOUND THEN
        CONTINUE;  -- moved by a concurrent undo meanwhile
      END IF;
      IF v_status = 'ended' AND r.prior_status = 'live'
         AND (SELECT count(*) FROM public.declutter_item_photos ph WHERE ph.item_id = r.item_id) BETWEEN 1 AND 12 THEN
        UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = r.item_id;
        PERFORM public.declutter_notify(i.seller_id, 'declutter_listings', 'Back on sale',
          CASE WHEN v_voided
            THEN format('Your haul-away job was cancelled and nothing was charged, so "%s" is back on sale. If it is gone, take it down in the Selling tab.', i.title)
            WHEN v_fee_kept
            THEN format('Your haul-away job was cancelled, so "%s" is back on sale. If it is gone, take it down in the Selling tab.', i.title)
            ELSE format('Your haul-away job was refunded in full, so "%s" is back on sale. If it is gone, take it down in the Selling tab.', i.title) END,
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      ELSIF v_status = 'ended' AND r.prior_status = 'live' THEN
        -- It was for sale before, but it cannot go back without the 1-12
        -- photos a listing needs (DEC-518): say so (lh-silent-failure review of
        -- bf3cd5730 #4), never leave the seller guessing.
        PERFORM public.declutter_notify(i.seller_id, 'declutter_listings', CASE WHEN v_voided OR v_fee_kept THEN 'Haul-away cancelled' ELSE 'Haul-away refunded' END,
          CASE WHEN v_voided
            THEN format('Your haul-away job was cancelled and nothing was charged. "%s" stays off sale until it has a photo.', i.title)
            WHEN v_fee_kept
            THEN format('Your haul-away job was cancelled. "%s" stays off sale until it has a photo.', i.title)
            ELSE format('Your haul-away job was refunded in full. "%s" stays off sale until it has a photo.', i.title) END,
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- The refund must land: record why the items were not put back, keep them as they were.
    -- A seed (test) job's failure is logged under a '-seed' source, which
    -- never pages (lh-silent-failure review of bf3cd5730 #5).
    PERFORM public.log_cron_defect(
      'declutter_haul_away_job_refunded' || CASE WHEN COALESCE((to_jsonb(NEW) ->> 'is_seed')::boolean, false) THEN '-seed' ELSE '' END,
      NEW.id::text,
      format('could not put the haul-away items of refunded job %s back on sale: %s (%s)', NEW.id, SQLERRM, SQLSTATE));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_haul_away_job_refunded() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_job_refunded() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_haul_away_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_ids uuid[];
  v_n integer;
  v_title text;
  v_status text;
  v_seller uuid;
  v_hold text;
  v_pay text;
  v_job_touched timestamptz;
  v_pi text;
  v_photos integer;
  v_link public.declutter_haul_aways%ROWTYPE;
  v_sellers integer := 0;
  v_items integer := 0;
  v_abandoned integer := 0;
  v_undone integer := 0;
  v_back integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  -- A. One notice per seller for the listings that reached 14 days unsold.
  FOR r IN
    SELECT i.seller_id, array_agg(i.id ORDER BY i.id) AS ids
      FROM public.declutter_items i
     WHERE i.status = 'live'
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + interval '14 days' <= now()
       -- HAUL-OPT-IN (owner 2026-11-20): only a listing whose seller chose "If it doesn't sell, offer me a haul-away".
       AND public.declutter_haul_away_opted_in(i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_away_notices n WHERE n.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                        WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid'))
       AND public.feature_enabled_for_user('declutter', i.seller_id)
       AND public.feature_enabled_for_user('declutter_haul_away', i.seller_id)
       AND NOT public.declutter_member_out(i.seller_id)
     GROUP BY i.seller_id
     ORDER BY i.seller_id
     LIMIT 500
  LOOP
    BEGIN
      -- Claim first: an item another run already marked is never told twice.
      WITH claimed AS (
        INSERT INTO public.declutter_haul_away_notices (item_id)
        SELECT x FROM unnest(r.ids) x
         WHERE public.declutter_haul_away_opted_in(x)  -- HAUL-OPT-IN: switched off since the scan, never told
        ON CONFLICT (item_id) DO NOTHING
        RETURNING item_id
      )
      SELECT array_agg(item_id ORDER BY item_id) INTO v_ids FROM claimed;
      v_n := COALESCE(cardinality(v_ids), 0);
      IF v_n > 0 THEN
        IF v_n = 1 THEN
          SELECT i.title INTO v_title FROM public.declutter_items i WHERE i.id = v_ids[1];
          PERFORM public.declutter_notify(r.seller_id, 'info', 'Haul-away is open',
            format('"%s" hasn''t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from the Selling tab.', v_title),
            '/declutter?view=mine', r.seller_id);
        ELSE
          PERFORM public.declutter_notify(r.seller_id, 'info', 'Haul-away is open',
            format('%s of your items haven''t sold in 2 weeks. You can book a Helpr to take them to donation or the dump from the Selling tab.', v_n),
            '/declutter?view=mine', r.seller_id);
        END IF;
        v_sellers := v_sellers + 1;
        v_items := v_items + v_n;
      END IF;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep', r.seller_id::text,
        format('haul-away notice for seller %s failed: %s (%s)', r.seller_id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  -- B. A declined card's haul-away job whose checkout is gone: 'failed' -> 'abandoned'.
  FOR r IN
    SELECT j.id, COALESCE(j.is_seed, false) AS is_seed
      FROM public.jobs j
     WHERE j.status = 'open'
       AND j.payment_status = 'failed'
       AND j.stripe_session_id IS NULL
       AND j.stripe_payment_intent_id IS NULL
       AND j.updated_at <= now() - interval '1 day'
       AND EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.job_id = j.id)
     ORDER BY j.id
     LIMIT 200
     -- The rows it is about to update (race-class guard); one a payment
     -- holds right now is left for the next day.
     FOR UPDATE OF j SKIP LOCKED
  LOOP
    BEGIN
      UPDATE public.jobs j
         SET payment_status = 'abandoned'
       WHERE j.id = r.id
         AND j.status = 'open'
         AND j.payment_status = 'failed'
         AND j.stripe_session_id IS NULL
         AND j.stripe_payment_intent_id IS NULL
         AND j.updated_at <= now() - interval '1 day'
         AND NOT EXISTS (SELECT 1 FROM public.gift_cards g
                          WHERE g.job_id = j.id AND g.status IN ('reserved', 'redeemed'));
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_abandoned := v_abandoned + v_n;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep' || CASE WHEN r.is_seed THEN '-seed' ELSE '' END,
        r.id::text, format('could not mark haul-away job %s abandoned: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  -- C. Links at least 7 days old whose job holds nothing: the items come back.
  FOR r IN
    SELECT c.item_id FROM public.declutter_haul_away_sweep_candidates(500) c
  LOOP
    BEGIN
      -- Lock order: item, then job (the hold rule locks it), then link row,
      -- as declutter_link_haul_away and declutter_cancel_haul_away take them.
      SELECT i.status, i.seller_id, i.title INTO v_status, v_seller, v_title
        FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
      SELECT * INTO v_link FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id;
      IF NOT FOUND OR v_link.updated_at > now() - interval '7 days' THEN
        CONTINUE;  -- undone, re-pointed or re-made meanwhile
      END IF;
      v_hold := public.declutter_haul_job_hold(v_link.job_id);
      IF v_hold = 'job_open' THEN
        -- Part B's money guards too (lh-money-escrow review 2026-10-27 #2): an
        -- 'abandoned' job is never funded today, but the webhooks would fund one.
        SELECT j.payment_status, j.updated_at, j.stripe_payment_intent_id INTO v_pay, v_job_touched, v_pi
          FROM public.jobs j WHERE j.id = v_link.job_id FOR UPDATE;  -- already locked by the hold rule
        IF v_pay IS DISTINCT FROM 'abandoned' OR v_job_touched > now() - interval '1 day' OR v_pi IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.gift_cards g
                       WHERE g.job_id = v_link.job_id AND g.status IN ('reserved', 'redeemed')) THEN
          CONTINUE;
        END IF;
      ELSIF v_hold <> 'none' THEN
        CONTINUE;  -- paying, booked, hauled, job_stuck: the haul-away stands
      END IF;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id FOR UPDATE;
      DELETE FROM public.declutter_haul_aways WHERE item_id = r.item_id AND job_id IS NOT DISTINCT FROM v_link.job_id;
      IF NOT FOUND THEN
        CONTINUE;
      END IF;
      v_undone := v_undone + 1;
      IF v_status = 'ended' AND v_link.prior_status = 'live' THEN
        SELECT count(*) INTO v_photos FROM public.declutter_item_photos ph WHERE ph.item_id = r.item_id;
        IF v_photos BETWEEN 1 AND 12 THEN
          UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = r.item_id;
          v_back := v_back + 1;
          PERFORM public.declutter_notify(v_seller, 'info', 'Back on sale',
            format('Your haul-away for "%s" didn''t go ahead, so it is back on sale. If it is gone, take it down in the Selling tab.', v_title),
            '/declutter?view=mine', v_seller);
        ELSE
          PERFORM public.declutter_notify(v_seller, 'info', 'Haul-away not booked',
            format('Your haul-away for "%s" didn''t go ahead. It stays off sale until it has a photo.', v_title),
            '/declutter?view=mine', v_seller);
        END IF;
      END IF;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep', r.item_id::text,
        format('could not put haul-away item %s back on sale: %s (%s)', r.item_id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'notified_sellers', v_sellers, 'notified_items', v_items, 'jobs_abandoned', v_abandoned,
    'links_undone', v_undone, 'items_back_on_sale', v_back, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_haul_away_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_donation_job_completed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_n integer := 0;
  v_seller uuid;
  v_title text;
  v_partner text;
BEGIN
  BEGIN
    FOR r IN
      SELECT d.item_id, d.partner_name, i.seller_id, i.title
        FROM public.declutter_haul_aways h
        JOIN public.declutter_donations d ON d.item_id = h.item_id AND d.donated_at IS NULL
        JOIN public.declutter_items i ON i.id = h.item_id
       WHERE h.job_id = NEW.id
         -- The Helpr was told where to take it: the job's description carries the line Post a Job fills in,
         -- "Drop off at <charity>," (the description is locked once a Helpr is booked: enforce_poster_jobs_money_lock).
         AND strpos(lower(COALESCE(NEW.description, '')), lower('Drop off at ' || d.partner_name || ',')) > 0
       ORDER BY d.item_id
    LOOP
      UPDATE public.declutter_donations SET job_id = NEW.id, donated_at = now()
       WHERE item_id = r.item_id AND donated_at IS NULL;
      IF FOUND THEN
        v_n := v_n + 1;
        v_seller := r.seller_id;
        v_title := r.title;
        v_partner := r.partner_name;
      END IF;
    END LOOP;
    IF v_n > 0 THEN
      PERFORM public.declutter_notify(v_seller, 'info', 'Donation receipt',
        CASE WHEN v_n = 1 THEN format('Your Helpr took "%s" to %s. Your donation receipt is in the Selling tab.', v_title, v_partner)
             ELSE format('Your Helpr took %s items to %s. Your donation receipts are in the Selling tab.', v_n, v_partner) END,
        '/declutter?view=mine');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.log_cron_defect(
      'declutter_donation_job_completed' || CASE WHEN COALESCE((to_jsonb(NEW) ->> 'is_seed')::boolean, false) THEN '-seed' ELSE '' END,
      NEW.id::text,
      format('could not write the donation receipts of completed job %s: %s (%s)', NEW.id, SQLERRM, SQLSTATE));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_donation_job_completed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_donation_job_completed() TO service_role;
