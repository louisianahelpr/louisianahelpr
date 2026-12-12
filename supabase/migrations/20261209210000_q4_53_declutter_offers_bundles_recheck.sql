-- Fix queue 1203, packet Q4-53 (Declutter: Selling tab and seller tools). Each function below is restated from its
-- newest CREATE (file named on its CHANGED line); only the CHANGED lines differ.
--
-- DEC-087  admin_activity_on_declutter_offer: an offer the SELLER sent to savers (saver_offer_id) or to a new liker
--          (auto_liker) rings no per-row "<saver> offered $X" bell; declutter_send_saver_offer rings ONE bell for the
--          send, credited to the seller: "<seller> offered <item> to N savers at $X".
-- DEC-351  A big edit or a photo add/remove sends a live listing to pending_review for its re-check. That status change
--          no longer closes its trade offers or free asks: the edit functions set declutter.rechecking_listing = item
--          for that one UPDATE, and declutter_items_void_swaps / declutter_free_requests_close_on_item_change skip it.
--          A re-check that FLAGS the listing closes them itself (declutter_record_ai_check), with honest words.
-- DEC-093  declutter_respond_offer: accept / counter on a listing in its re-check says 'item_in_review' ("being
--          checked, try again in a few minutes"), never 'Someone else got this item first.'; a clean re-check adds
--          the time the check took to each open offer's respond_by; the "Listing updated" notice opens the offer
--          in Buying (declutter_notice_ref + /declutter?tab=buying) instead of an item page hidden during the check.
-- DEC-091  Bundle asks: a block closes the pair's open asks (no notice); an item that comes off sale (paused, taken
--          down, sold, sold elsewhere, hidden) is marked unavailable on open asks, and an ask with nothing left
--          closes with a buyer notice naming the item; declutter_withdraw_bundle tells the seller and retires their
--          "Bundle request" notice; declutter_bundle_sweep names the items to the buyer and tells the seller once.
--          declutter_request_bundle stamps its seller notice with the request (declutter_notice_ref) so it can retire.
-- DEC-092  declutter_my_bundle_buyer_names (new): the seller's open bundle asks -> "Ann S." (NULL across a block or
--          ban), for the card's "Ann S. wants 3 of your items".
--
-- REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS before CREATE TRIGGER. Grants restated as before.
-- PROOF: src/test/pglite/fixQueueQ453.pglite.mjs (ALL PASS; FAILs with NEW_MIGRATION=skip).

-- DEC-087. Restated from 20261112061000_admin_activity_bell.sql.
CREATE OR REPLACE FUNCTION public.admin_activity_on_declutter_offer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT coalesce(NEW.is_seed, false) AND NEW.wanted_id IS NOT NULL THEN
    PERFORM public.admin_activity_notice(NEW.seller_id, NEW.buyer_id, 'declutter_wanted_reply', 'Wanted post answered',
      public.admin_activity_name(NEW.seller_id) || ' offered '
        || coalesce((SELECT i.title FROM public.declutter_items i WHERE i.id = NEW.item_id), 'an item')
        || coalesce(' · ' || public.admin_activity_money(NEW.amount_cents), '') || ' to a Wanted post',
      '/declutter/item/' || NEW.item_id::text, 'answered %s Wanted posts');
  ELSIF NOT coalesce(NEW.is_seed, false)
        -- CHANGED 20261209210000 (DEC-087): the seller's own offer to savers or new likers rings no bell per row (the
        -- saver sits in buyer_id but made no offer); declutter_send_saver_offer rings one for the send.
        AND NEW.saver_offer_id IS NULL AND NOT coalesce(NEW.auto_liker, false) THEN
    PERFORM public.admin_activity_notice(NEW.buyer_id, NEW.seller_id, 'declutter_offer', 'New offer',
      public.admin_activity_name(NEW.buyer_id) || ' offered ' || coalesce(public.admin_activity_money(NEW.amount_cents), 'an amount')
        || ' for ' || coalesce((SELECT i.title FROM public.declutter_items i WHERE i.id = NEW.item_id), 'an item'),
      '/declutter/item/' || NEW.item_id::text, 'made %s offers');
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'admin_activity_on_declutter_offer: %', SQLERRM;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_activity_on_declutter_offer() FROM PUBLIC, anon, authenticated;

-- DEC-087. Restated from 20261203181503_declutter_pay_window_and_buyer_price_notices.sql.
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
  SELECT p.floor_price_cents INTO v_floor FROM public.declutter_item_private p WHERE p.item_id = p_item_id;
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

-- DEC-351 + DEC-093. Restated from 20261103224137_q2390_edit_manage_offer_draft_wanted_reply_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.declutter_edit_listing(p_item_id uuid, p_title text, p_description text, p_category text, p_condition_stars integer, p_delivery_size text, p_handovers text[], p_bought_for_personal_use boolean, p_not_in_the_business boolean, p_not_a_frequent_seller boolean, p_keeps_item_until_handover boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_ways text[];
  v_title text := btrim(COALESCE(p_title, ''));
  v_description text := COALESCE(btrim(p_description), '');
  v_big boolean;
  v_changed text[];
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);

  -- Every edit says the four facts again (owner 2026-10-29); all four, or nothing is saved.
  IF NOT (COALESCE(p_bought_for_personal_use, false) AND COALESCE(p_not_in_the_business, false)
          AND COALESCE(p_not_a_frequent_seller, false) AND COALESCE(p_keeps_item_until_handover, false)) THEN
    RAISE EXCEPTION 'attestation_required' USING ERRCODE = '22023';
  END IF;

  -- The set, each way once, in one order; NULLs dropped (as declutter_set_handovers).
  SELECT COALESCE(array_agg(DISTINCT w ORDER BY w), ARRAY[]::text[]) INTO v_ways
    FROM unnest(COALESCE(p_handovers, ARRAY[]::text[])) AS w WHERE w IS NOT NULL;
  IF cardinality(v_ways) < 1 OR NOT (v_ways <@ ARRAY['porch', 'seller_delivery', 'meetup', 'delivery']::text[]) THEN
    RAISE EXCEPTION 'invalid_handovers' USING ERRCODE = '22023',
      HINT = 'Tick at least one way buyers can get it: porch pickup, you deliver, a safe meeting spot or Helpr delivery.';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- A free item is claimed through the free checkout, which takes porch pickup only.
  IF v_item.price_cents = 0 AND v_ways <> ARRAY['porch']::text[] THEN
    RAISE EXCEPTION 'invalid_handovers' USING ERRCODE = '22023', HINT = 'A free item is picked up from your porch.';
  END IF;

  -- "Big" is decided from what actually changed, against the stored row.
  v_big := v_item.title IS DISTINCT FROM v_title
        OR v_item.description IS DISTINCT FROM v_description
        OR v_item.category IS DISTINCT FROM p_category;
  -- BUY-11 (buying audit 10-30 #11, new): what an offer holder decided on, changed without a re-check. Named in the
  -- notice below, so nobody pays for a lower condition, a different size (the delivery price) or a way taken away.
  v_changed := array_remove(ARRAY[
    CASE WHEN v_item.condition_stars IS DISTINCT FROM p_condition_stars THEN 'condition' END,
    CASE WHEN v_item.delivery_size IS DISTINCT FROM p_delivery_size THEN 'size' END,
    CASE WHEN v_item.handovers IS DISTINCT FROM v_ways THEN 'ways to get it' END], NULL);

  INSERT INTO public.declutter_tax_attestations AS a
    (item_id, seller_id, bought_for_personal_use, not_in_the_business, not_a_frequent_seller, keeps_item_until_handover)
  VALUES (p_item_id, v_uid, true, true, true, true)
  ON CONFLICT (item_id) DO UPDATE
    SET seller_id = EXCLUDED.seller_id, bought_for_personal_use = true, not_in_the_business = true,
        not_a_frequent_seller = true, keeps_item_until_handover = true, attested_at = now();

  PERFORM set_config('declutter.editing_listing', p_item_id::text, true);
  UPDATE public.declutter_items
     SET title = v_title,
         description = v_description,
         category = p_category,
         condition_stars = p_condition_stars,
         delivery_size = p_delivery_size,
         handovers = v_ways,
         porch_ok = ('porch' = ANY (v_ways)),
         updated_at = now()
   WHERE id = p_item_id AND seller_id = v_uid;
  PERFORM set_config('declutter.editing_listing', '', true);

  IF NOT v_big THEN
    -- BUY-11 (new): open offers stay open, and each buyer is told what changed.
    IF cardinality(v_changed) > 0 THEN
      -- CHANGED 20261209210000 (DEC-093): the notice opens the buyer's offer in Buying.
      FOR r IN
        SELECT DISTINCT ON (o.buyer_id) o.id, o.buyer_id FROM public.declutter_offers o
         WHERE o.item_id = p_item_id AND o.status = 'open'
         ORDER BY o.buyer_id, o.created_at DESC
      LOOP
        PERFORM public.declutter_notice_ref(r.id);
        PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing updated',
          format('The seller changed the %s on "%s". Check it before your offer is answered.',
                 CASE WHEN cardinality(v_changed) = 1 THEN v_changed[1]
                      ELSE array_to_string(v_changed[1:cardinality(v_changed) - 1], ', ') || ' and ' || v_changed[cardinality(v_changed)] END,
                 v_title),
          '/declutter?tab=buying', v_uid);
      END LOOP;
    END IF;
    RETURN 'live';
  END IF;

  -- The text the automatic check judged is gone (B19): it judges again right
  -- away (the app asks for it after saving; declutter_record_ai_check puts a
  -- clean listing back live by itself). Until then buyers do not see it.
  UPDATE public.declutter_item_private
     SET ai_checked_at = NULL, ai_flag_reason = NULL, updated_at = now()
   WHERE item_id = p_item_id;
  -- Owner/lead 2026-10-30: open offers stay open; each buyer is told the
  -- listing changed, so nobody pays for something that changed under them.
  -- Only a flag on the re-check closes them (declutter_record_ai_check).
  -- CHANGED 20261209210000 (DEC-093): the notice opens the buyer's offer in Buying; the item page is hidden while
  -- the listing is checked.
  FOR r IN
    SELECT DISTINCT ON (o.buyer_id) o.id, o.buyer_id FROM public.declutter_offers o
     WHERE o.item_id = p_item_id AND o.status = 'open'
     ORDER BY o.buyer_id, o.created_at DESC
  LOOP
    PERFORM public.declutter_notice_ref(r.id);
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing updated',
      format('The seller updated "%s". Check it before your offer is answered.', v_title),
      '/declutter?tab=buying', v_uid);
  END LOOP;
  -- CHANGED 20261209210000 (DEC-351): this status change is a re-check, not a take-down, so trade offers and free
  -- asks stay open (declutter_items_void_swaps and declutter_free_requests_close_on_item_change read this flag).
  PERFORM set_config('declutter.rechecking_listing', p_item_id::text, true);
  UPDATE public.declutter_items
     SET status = 'pending_review', submitted_at = now(), updated_at = now()
   WHERE id = p_item_id;
  PERFORM set_config('declutter.rechecking_listing', '', true);
  RETURN 'pending_review';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_edit_listing(uuid, text, text, text, integer, text, text[], boolean, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_edit_listing(uuid, text, text, text, integer, text, text[], boolean, boolean, boolean, boolean) TO authenticated, service_role;

-- DEC-351 + DEC-093. Restated from 20261103055505_declutter_shops_homes_messages_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.declutter_add_item_photo(p_item_id uuid, p_storage_path text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_pos smallint;
  v_id uuid;
  v_listed boolean;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  v_uid := (SELECT auth.uid());

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- DC-8: a draft, the seller's live listing, or one an edit sent back whose check is still pending.
  v_listed := v_item.status = 'live'
    OR (v_item.status = 'pending_review' AND v_item.live_at IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.declutter_item_private pv
           WHERE pv.item_id = p_item_id AND pv.ai_checked_at IS NULL AND pv.ai_flag_reason IS NULL));
  IF v_item.status <> 'draft' AND NOT v_listed THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- The path is the caller's own folder for THIS item, and the object is
  -- really there, uploaded by the caller.
  IF p_storage_path IS NULL
     OR split_part(p_storage_path, '/', 1) IS DISTINCT FROM v_uid::text
     OR split_part(p_storage_path, '/', 2) IS DISTINCT FROM 'declutter'
     OR split_part(p_storage_path, '/', 3) IS DISTINCT FROM p_item_id::text
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'job-photos'
          AND o.name = p_storage_path
          AND (o.owner_id = v_uid::text OR o.owner = v_uid)
          -- Images only: job-photos also takes video, and a video keeps its
          -- GPS atoms (the app's re-encode strips images only).
          AND o.metadata ->> 'mimetype' IN ('image/jpeg', 'image/png', 'image/webp')
          AND COALESCE((o.metadata ->> 'size')::bigint, 0) BETWEEN 1 AND 15728640) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;

  SELECT g.p INTO v_pos
    FROM generate_series(0, 11) AS g(p)
   WHERE NOT EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.item_id = p_item_id AND ph.position = g.p)
   ORDER BY g.p
   LIMIT 1;
  IF v_pos IS NULL THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023', HINT = 'A listing has at most 12 photos.';
  END IF;

  INSERT INTO public.declutter_item_photos (item_id, seller_id, storage_path, position)
  VALUES (p_item_id, v_uid, p_storage_path, v_pos)
  RETURNING id INTO v_id;
  UPDATE public.declutter_items SET updated_at = now() WHERE id = p_item_id;

  -- A live listing's new photo: the same rule as a big edit (declutter_edit_listing, 20261030071816).
  IF v_item.status = 'live' THEN
    -- CHANGED 20261209210000 (DEC-093): the notice opens the buyer's offer in Buying.
    FOR r IN
      SELECT DISTINCT ON (o.buyer_id) o.id, o.buyer_id FROM public.declutter_offers o
       WHERE o.item_id = p_item_id AND o.status = 'open'
       ORDER BY o.buyer_id, o.created_at DESC
    LOOP
      PERFORM public.declutter_notice_ref(r.id);
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing updated',
        format('The seller updated "%s". Check it before your offer is answered.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;
    -- CHANGED 20261209210000 (DEC-351): a re-check, not a take-down: trade offers and free asks stay open.
    PERFORM set_config('declutter.rechecking_listing', p_item_id::text, true);
    UPDATE public.declutter_items
       SET status = 'pending_review', submitted_at = now(), updated_at = now()
     WHERE id = p_item_id;
    PERFORM set_config('declutter.rechecking_listing', '', true);
  END IF;
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_add_item_photo(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_add_item_photo(uuid, text) TO authenticated, service_role;

-- DEC-351 + DEC-093. Restated from 20261103162420_q2390_handover_paid_refund_shop_cancel_photo_no_show_decline_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.declutter_remove_item_photo(p_photo_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_path text;
  v_item public.declutter_items%ROWTYPE;
  v_listed boolean;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  v_uid := (SELECT auth.uid());

  SELECT ph.storage_path INTO v_path
    FROM public.declutter_item_photos ph
    JOIN public.declutter_items i ON i.id = ph.item_id
   WHERE ph.id = p_photo_id AND i.seller_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'photo_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT i.* INTO v_item
    FROM public.declutter_items i
   WHERE i.id = (SELECT ph.item_id FROM public.declutter_item_photos ph WHERE ph.id = p_photo_id)
   FOR UPDATE;
  v_listed := v_item.status = 'live'
    OR (v_item.status = 'pending_review' AND v_item.live_at IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.declutter_item_private pv
           WHERE pv.item_id = v_item.id AND pv.ai_checked_at IS NULL AND pv.ai_flag_reason IS NULL));
  IF v_item.id IS NULL OR (v_item.status <> 'draft' AND NOT v_listed) THEN
    -- As before: only a draft's photo (and now a live listing's) can be removed.
    RAISE EXCEPTION 'photo_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A listing on sale keeps at least one photo (declutter_publish_item asks for 1..12).
  IF v_listed AND (SELECT count(*) FROM public.declutter_item_photos ph WHERE ph.item_id = v_item.id) <= 1 THEN
    RAISE EXCEPTION 'too_few_photos' USING ERRCODE = '22023', HINT = 'A listing needs at least one photo.';
  END IF;

  DELETE FROM public.declutter_item_photos WHERE id = p_photo_id;
  UPDATE public.declutter_items SET updated_at = now() WHERE id = v_item.id;

  IF v_item.status = 'live' THEN
    -- CHANGED 20261209210000 (DEC-093): the notice opens the buyer's offer in Buying.
    FOR r IN
      SELECT DISTINCT ON (o.buyer_id) o.id, o.buyer_id FROM public.declutter_offers o
       WHERE o.item_id = v_item.id AND o.status = 'open'
       ORDER BY o.buyer_id, o.created_at DESC
    LOOP
      PERFORM public.declutter_notice_ref(r.id);
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing updated',
        format('The seller updated "%s". Check it before your offer is answered.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;
    -- CHANGED 20261209210000 (DEC-351): a re-check, not a take-down: trade offers and free asks stay open.
    PERFORM set_config('declutter.rechecking_listing', v_item.id::text, true);
    UPDATE public.declutter_items
       SET status = 'pending_review', submitted_at = now(), updated_at = now()
     WHERE id = v_item.id;
    PERFORM set_config('declutter.rechecking_listing', '', true);
  END IF;
  RETURN v_path;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_remove_item_photo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_remove_item_photo(uuid) TO authenticated, service_role;

-- DEC-351. Restated from 20261108195151_declutter_trades_fixes.sql.
CREATE OR REPLACE FUNCTION public.declutter_items_void_swaps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- CHANGED 20261209210000 (DEC-351): live -> pending_review for an edit's re-check closes nothing (a flagged
  -- re-check closes the trades itself, in declutter_record_ai_check).
  IF (NEW.status NOT IN ('live', 'paused') AND OLD.status IN ('live', 'paused')
      AND NOT (NEW.status = 'pending_review' AND COALESCE(current_setting('declutter.rechecking_listing', true), '') = NEW.id::text))
     OR (NEW.seller_hidden AND NOT OLD.seller_hidden) THEN
    PERFORM public.declutter_void_swaps(NEW.id, 'gone');
  ELSIF NEW.status = 'paused' AND OLD.status = 'live' THEN
    -- Paused keeps the offers on the seller's OWN item (they can still decline, and accept needs it live), but an
    -- offered item that is paused cannot be seen or accepted by the seller: that trade closes.
    PERFORM public.declutter_void_swaps(NEW.id, 'offered_paused');
  END IF;
  IF NEW.current_price_cents = 0 AND OLD.current_price_cents > 0 THEN
    PERFORM public.declutter_void_swaps(NEW.id, 'free');
  END IF;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_items_void_swaps() FROM PUBLIC, anon, authenticated;

-- DEC-351. Restated from 20261030064021_declutter_free_requests.sql.
CREATE OR REPLACE FUNCTION public.declutter_free_requests_close_on_item_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
BEGIN
  -- CHANGED 20261209210000 (DEC-351): an edit's re-check (live -> pending_review, flagged by the edit) keeps the asks;
  -- a flagged re-check closes them in declutter_record_ai_check.
  IF (NEW.status <> 'live' OR NEW.current_price_cents <> 0)
     AND NOT (NEW.status = 'pending_review' AND NEW.current_price_cents = 0 AND COALESCE(current_setting('declutter.rechecking_listing', true), '') = NEW.id::text) THEN
    FOR r IN
      UPDATE public.declutter_free_requests SET status = 'expired', closed_at = now()
       WHERE item_id = NEW.id AND status = 'open'
      RETURNING requester_id
    LOOP
      PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'No longer available',
        format('"%s" is no longer up for free, so your ask is closed.', NEW.title),
        '/declutter/item/' || NEW.id::text, NEW.seller_id);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_free_requests_close_on_item_change() FROM PUBLIC, anon, authenticated;

-- DEC-351 + DEC-093. Restated from 20261207110215_declutter_check_alerts_open_admin_declutter.sql.
CREATE OR REPLACE FUNCTION public.declutter_record_ai_check(p_item_id uuid, p_seller_id uuid, p_judged_photo_ids uuid[], p_judged_title text, p_judged_description text, p_judged_category text, p_flag_reason text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_item public.declutter_items%ROWTYPE;
  v_current uuid[];
  v_at timestamptz := now();
  v_flag text := NULLIF(left(btrim(COALESCE(p_flag_reason, '')), 300), '');
  r record;
  v_line record;
BEGIN
  -- A draft (before publishing), or a listing an edit sent back for this check:
  -- it was live before (live_at set) and its result was cleared by the edit. A
  -- listing already judged (flagged, waiting for an admin) is never re-judged,
  -- so a flag cannot be washed off by asking again.
  SELECT i.* INTO v_item FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.seller_id = p_seller_id
     AND (i.status = 'draft'
          -- LEAD-POST-SLOW: the check that runs right after Post, on a live listing not judged yet, or one a buyer
          -- reserved or paid for before it landed (review of 41771724f3). Never one an admin approved since it
          -- went live: the admin's decision stands.
          OR (i.status IN ('live', 'reserved', 'sold') AND i.live_at IS NOT NULL
              AND (i.admin_approved_at IS NULL OR i.admin_approved_at < i.live_at)
              AND EXISTS (SELECT 1 FROM public.declutter_item_private pv
                           WHERE pv.item_id = i.id AND pv.ai_checked_at IS NULL))
          OR (i.status = 'pending_review' AND i.live_at IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.declutter_item_private pv
                           WHERE pv.item_id = i.id AND pv.ai_checked_at IS NULL)))
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_current
    FROM public.declutter_item_photos WHERE item_id = p_item_id;
  IF v_current IS DISTINCT FROM (SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::uuid[]) FROM unnest(p_judged_photo_ids) AS x)
     OR v_item.title IS DISTINCT FROM p_judged_title
     OR v_item.description IS DISTINCT FROM p_judged_description
     OR v_item.category IS DISTINCT FROM p_judged_category THEN
    RAISE EXCEPTION 'ai_check_stale' USING ERRCODE = '40001';
  END IF;
  UPDATE public.declutter_item_private
     SET ai_checked_at = v_at,
         ai_flag_reason = v_flag,
         updated_at = v_at
   WHERE item_id = p_item_id;

  -- LEAD-POST-SLOW: a listing that went live at Post and is flagged now comes down at once: held for an admin, its
  -- open offers closed (buyers told, nothing charged), and the seller told why.
  IF v_item.status = 'live' AND v_flag IS NOT NULL THEN
    UPDATE public.declutter_items
       SET status = 'pending_review', updated_at = v_at
     WHERE id = p_item_id AND status = 'live';
    FOR r IN
      UPDATE public.declutter_offers
         SET status = 'voided', close_reason = 'came_down', closed_at = v_at, updated_at = v_at
       WHERE item_id = p_item_id AND status = 'open'
      RETURNING id, buyer_id
    LOOP
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing changed',
        format('"%s" was taken down for a check, so your offer is closed. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_item.seller_id);
    END LOOP;
    PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing is waiting for a check',
      format('Our automatic check flagged "%s" (%s). Our team will look at it. Buyers can''t see it until then.', v_item.title, v_flag),
      '/declutter?tab=selling', NULL);
  END IF;

  -- Review of 41771724f3 (2): flagged after a buyer reserved or paid for it.
  IF v_item.status IN ('reserved', 'sold') AND v_flag IS NOT NULL THEN
    -- Lock order as everywhere in Declutter: items (above) -> orders -> lines.
    SELECT c.id, c.status, c.buyer_id, c.order_id, o.status AS order_status INTO v_line
      FROM public.declutter_cart_items c LEFT JOIN public.declutter_orders o ON o.id = c.order_id
     WHERE c.item_id = p_item_id AND c.status IN ('in_cart', 'paid')
     ORDER BY c.created_at DESC LIMIT 1;
    IF v_line.order_id IS NOT NULL THEN
      PERFORM 1 FROM public.declutter_orders o WHERE o.id = v_line.order_id FOR UPDATE;
    END IF;
    IF v_line.id IS NOT NULL AND v_line.status = 'in_cart' AND COALESCE(v_line.order_status, 'awaiting_payment') = 'awaiting_payment' THEN
      -- Not paid: let the line go with no strike, held for an admin.
      UPDATE public.declutter_cart_items SET status = 'removed', closed_at = v_at
       WHERE id = v_line.id AND status = 'in_cart';
      IF v_line.order_id IS NOT NULL THEN
        -- 'not_payable', never 'superseded' (= the buyer restarted checkout, card fee kept): a payment that still
        -- lands on this checkout is refunded in full, the card fee ours, as the buyer's notice below promises.
        UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'not_payable', closed_at = v_at
         WHERE id = v_line.order_id AND status = 'awaiting_payment';
        UPDATE public.declutter_cart_items SET order_id = NULL
         WHERE order_id = v_line.order_id AND status = 'in_cart';
      END IF;
      UPDATE public.declutter_items SET status = 'pending_review', updated_at = v_at
       WHERE id = p_item_id AND status = 'reserved';
      PERFORM public.declutter_notify(v_line.buyer_id, 'declutter_offers', 'Listing changed',
        format('"%s" was taken down for a check, so it left your cart. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_item.seller_id);
      PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing is waiting for a check',
        format('Our automatic check flagged "%s" (%s). Our team will look at it. Buyers can''t see it until then.', v_item.title, v_flag),
        '/declutter?tab=selling', NULL);
    ELSE
      -- Paid (or the order is past paying): the sale stands until an admin decides; the seller's payouts wait.
      INSERT INTO public.payout_holds (helper_id, reason, held_by, held_at)
      VALUES (v_item.seller_id,
              left(format('Declutter: the automatic check flagged "%s" (%s) after it sold (order %s). Lift this hold to pay the seller, or refund the buyer.',
                          v_item.title, v_flag, COALESCE(v_line.order_id::text, 'none')), 1000),
              NULL, v_at)
      ON CONFLICT (helper_id) DO NOTHING;
      -- Every admin, never for a test account (owner 2026-10-30).
      IF NOT public.is_test_subject(v_item.seller_id) THEN
        INSERT INTO public.notifications (user_id, title, message, type, link)
        SELECT ur.user_id,
               'A sold Declutter listing failed its check',
               left(format('"%s" was flagged (%s) after a buyer paid. The seller''s payouts are on hold: lift the hold to pay them, or refund the buyer.', v_item.title, v_flag), 1000),
               'admin_alert',
               '/admin?view=declutter'
          FROM public.user_roles ur
         WHERE ur.role = 'admin';
      END IF;
      PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your sale is waiting for a check',
        format('Our automatic check flagged "%s" (%s). Our team will look at it before you''re paid.', v_item.title, v_flag),
        '/declutter?tab=selling', NULL);
    END IF;
  END IF;

  IF v_item.status = 'pending_review' THEN
    IF v_flag IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr
                        WHERE pr.user_id = v_item.seller_id
                          AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                          AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
       AND public.declutter_active_strike_count(v_item.seller_id) < 3
       AND NOT public.member_under_18(v_item.seller_id) THEN
      -- Clean: back in front of buyers, its open offers still open.
      UPDATE public.declutter_items
         SET status = 'live', updated_at = v_at
       WHERE id = p_item_id AND status = 'pending_review';
      -- CHANGED 20261209210000 (DEC-093): nobody could accept or counter while it was checked, so each open offer
      -- gets that time back.
      IF v_item.submitted_at IS NOT NULL AND v_item.submitted_at < v_at THEN
        UPDATE public.declutter_offers
           SET respond_by = respond_by + (v_at - v_item.submitted_at), updated_at = v_at
         WHERE item_id = p_item_id AND status = 'open';
      END IF;
    ELSIF v_flag IS NOT NULL THEN
      -- Flagged: held for an admin, and its open offers close (buyers told, nothing charged).
      FOR r IN
        UPDATE public.declutter_offers
           SET status = 'voided', close_reason = 'came_down', closed_at = v_at, updated_at = v_at
         WHERE item_id = p_item_id AND status = 'open'
        RETURNING id, buyer_id
      LOOP
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
        PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Listing changed',
          format('The seller changed "%s", so your offer is closed. Nothing was charged.', v_item.title),
          '/declutter?tab=buying', v_item.seller_id);
      END LOOP;
      -- CHANGED 20261209210000 (DEC-351): the edit kept its trade offers and free asks open for the re-check (no
      -- status change happens here, so no trigger closes them); a flag closes them now, with the real reason.
      PERFORM public.declutter_void_swaps(p_item_id, 'gone');
      FOR r IN
        UPDATE public.declutter_free_requests SET status = 'expired', closed_at = v_at
         WHERE item_id = p_item_id AND status = 'open'
        RETURNING requester_id
      LOOP
        PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'No longer available',
          format('"%s" was taken down for a check, so your ask is closed.', v_item.title),
          '/declutter?tab=buying', v_item.seller_id);
      END LOOP;
    END IF;
  END IF;
  RETURN v_at;
END;
$function$
;

REVOKE ALL ON FUNCTION public.declutter_record_ai_check(uuid, uuid, uuid[], text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_record_ai_check(uuid, uuid, uuid[], text, text, text, text) TO service_role;

-- DEC-093. Restated from 20261203181503_declutter_pay_window_and_buyer_price_notices.sql.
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
    IF v_side <> 'buyer' THEN
      RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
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

-- DEC-091. Restated from 20261204004921_declutter_free_items_porch_and_banned_askers.sql.
CREATE OR REPLACE FUNCTION public.declutter_close_offers_across_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  BEGIN
    -- voided_by_line cleared: declutter_reopen_voided_offers (20261101032626) reopens a voided offer by that pointer,
    -- so a stale line must never bring an offer between two blocked members back (authz review 11-11).
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'blocked', closed_at = now(), updated_at = now(), voided_by_line = NULL
     WHERE status = 'open'
       AND ((buyer_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (buyer_id = NEW.blocked_id AND seller_id = NEW.blocker_id));

    UPDATE public.declutter_swap_offers
       SET status = 'voided', closed_at = now(), updated_at = now()
     WHERE status = 'open'
       AND ((buyer_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (buyer_id = NEW.blocked_id AND seller_id = NEW.blocker_id));

    -- CHANGED 20261204004921 (DEC-385): open free asks between the two close too (no notice), so every count of the
    -- giver's asks agrees with the item page, which already hides a blocked asker.
    UPDATE public.declutter_free_requests
       SET status = 'withdrawn', closed_at = now()
     WHERE status = 'open'
       AND ((requester_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (requester_id = NEW.blocked_id AND seller_id = NEW.blocker_id));

    -- CHANGED 20261209210000 (DEC-091): open bundle asks between the two close too, with no notice. The buyer's list
    -- reads "These items are no longer available" (declined, every item unavailable), and the seller's notice retires.
    UPDATE public.declutter_bundle_request_items bi
       SET outcome = 'unavailable'
      FROM public.declutter_bundle_requests r
     WHERE bi.request_id = r.id AND bi.outcome IS NULL AND r.status = 'open'
       AND ((r.buyer_id = NEW.blocker_id AND r.seller_id = NEW.blocked_id)
         OR (r.buyer_id = NEW.blocked_id AND r.seller_id = NEW.blocker_id));
    WITH closed AS (
      UPDATE public.declutter_bundle_requests
         SET status = 'declined', closed_at = now()
       WHERE status = 'open'
         AND ((buyer_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
           OR (buyer_id = NEW.blocked_id AND seller_id = NEW.blocker_id))
      RETURNING id)
    UPDATE public.notifications x SET read = true
      FROM closed WHERE x.declutter_ref = closed.id AND NOT x.read;
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'Declutter offers not closed across a block',
              jsonb_build_object('source', 'declutter_close_offers_across_block'),
              jsonb_build_object('blocker_id', NEW.blocker_id, 'blocked_id', NEW.blocked_id,
                                 'sqlstate', SQLSTATE, 'error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_close_offers_across_block: % blocked %, offers not closed and the error_logs row failed: %',
        NEW.blocker_id, NEW.blocked_id, SQLERRM;
    END;
  END;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_close_offers_across_block() FROM PUBLIC, anon, authenticated;

-- DEC-091 (new): an item that comes off sale leaves every open bundle ask it is in. An ask with nothing left closes
-- (declined, every item unavailable: the buyer's list reads "These items are no longer available") and the buyer is
-- told, naming the item. Not on reserved (a hold can come back, and the bundle's own accept reserves), and not on an
-- edit's re-check (pending_review).
CREATE OR REPLACE FUNCTION public.declutter_items_close_bundle_asks()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
BEGIN
  IF NOT ((NEW.status IS DISTINCT FROM OLD.status
           AND NEW.status IN ('paused', 'withdrawn', 'sold', 'sold_elsewhere', 'removed', 'rejected', 'ended'))
          OR (NEW.seller_hidden AND NOT OLD.seller_hidden)) THEN
    RETURN NULL;
  END IF;
  UPDATE public.declutter_bundle_request_items bi
     SET outcome = 'unavailable'
    FROM public.declutter_bundle_requests q
   WHERE bi.request_id = q.id AND bi.item_id = NEW.id AND bi.outcome IS NULL AND q.status = 'open';
  FOR r IN
    UPDATE public.declutter_bundle_requests q
       SET status = 'declined', closed_at = now()
     WHERE q.status = 'open'
       AND EXISTS (SELECT 1 FROM public.declutter_bundle_request_items bi WHERE bi.request_id = q.id AND bi.item_id = NEW.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_bundle_request_items bi
                        WHERE bi.request_id = q.id AND bi.outcome IS DISTINCT FROM 'unavailable')
    RETURNING q.id, q.buyer_id, q.seller_id
  LOOP
    UPDATE public.notifications x SET read = true WHERE x.declutter_ref = r.id AND NOT x.read;
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Bundle request closed',
      format('"%s" and the other items you asked for are no longer for sale, so your bundle request closed. Nothing was charged.',
             COALESCE(NULLIF(btrim(NEW.title), ''), 'An item')),
      '/declutter?tab=buying', r.seller_id);
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_close_bundle_asks() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS declutter_items_close_bundle_asks ON public.declutter_items;
CREATE TRIGGER declutter_items_close_bundle_asks
  AFTER UPDATE OF status, seller_hidden ON public.declutter_items
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.seller_hidden IS DISTINCT FROM NEW.seller_hidden)
  EXECUTE FUNCTION public.declutter_items_close_bundle_asks();

-- DEC-091. Restated from 20261120184430_declutter_no_id_no_setup_fee.sql.
CREATE OR REPLACE FUNCTION public.declutter_request_bundle(p_item_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_ids uuid[];
  v_item_id uuid;
  v_item record;
  v_seller uuid;
  v_id uuid;
  v_seed boolean := false;
  v_total integer := 0;
  v_buyer text; -- CHANGED 20261112004748: "Ann S.", the buyer as the seller's offer card shows them; NULL = no name.
BEGIN
  -- Q281 ban gate (lander 11-04): a banned account cannot ask for, or answer, a bundle (the same refusal as declutter_request_free).
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(false);
  -- CHANGED (owner 2026-11-20): no first-purchase ID check at a bundle ask.
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_ids FROM unnest(p_item_ids) x WHERE x IS NOT NULL;
  IF coalesce(cardinality(v_ids), 0) < 2 OR cardinality(v_ids) > 20 THEN
    RAISE EXCEPTION 'bundle_size' USING ERRCODE = '22023', HINT = 'Pick 2 to 20 items from one seller.';
  END IF;

  -- Locked in id order, so two requests over the same items never deadlock.
  FOREACH v_item_id IN ARRAY v_ids LOOP
    SELECT * INTO v_item FROM public.declutter_lock_buyable_item(v_item_id, v_uid);
    IF v_seller IS NULL THEN
      v_seller := v_item.o_seller_id;
    ELSIF v_seller <> v_item.o_seller_id THEN
      RAISE EXCEPTION 'bundle_one_seller' USING ERRCODE = '22023', HINT = 'A bundle request is for one seller''s items.';
    END IF;
    IF v_item.o_price_cents IS NULL OR v_item.o_price_cents < 100 THEN
      RAISE EXCEPTION 'bundle_free_item' USING ERRCODE = '22023', HINT = 'Free items are claimed on their own.';
    END IF;
  END LOOP;

  -- A request past its 48 hours is closed here too, so an unswept one never blocks a new ask.
  UPDATE public.declutter_bundle_requests SET status = 'expired', closed_at = now()
   WHERE buyer_id = v_uid AND seller_id = v_seller AND status = 'open' AND respond_by <= now();
  IF EXISTS (SELECT 1 FROM public.declutter_bundle_requests r
              WHERE r.buyer_id = v_uid AND r.seller_id = v_seller AND r.status = 'open') THEN
    RAISE EXCEPTION 'bundle_already_open'
      USING ERRCODE = '55000', HINT = 'You already asked this seller. Wait for their answer or take it back.';
  END IF;
  IF (SELECT count(*) FROM public.declutter_bundle_requests r
       WHERE r.buyer_id = v_uid AND r.seller_id = v_seller AND r.created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'bundle_rate_limited' USING ERRCODE = '54000', HINT = 'You can ask one seller 3 times a day.';
  END IF;

  SELECT bool_or(i.is_seed), sum(i.current_price_cents) INTO v_seed, v_total
    FROM public.declutter_items i WHERE i.id = ANY (v_ids);

  INSERT INTO public.declutter_bundle_requests (buyer_id, seller_id, respond_by, is_seed)
  VALUES (v_uid, v_seller, now() + interval '48 hours', coalesce(v_seed, false))
  RETURNING id INTO v_id;
  INSERT INTO public.declutter_bundle_request_items (request_id, item_id, price_cents)
  SELECT v_id, i.id, i.current_price_cents FROM public.declutter_items i WHERE i.id = ANY (v_ids);

  -- CHANGED 20261112004748 (owner 11-11): the seller's notice names the buyer, first name + last initial; the old words without a name.
  SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = v_uid;
  -- CHANGED 20261209210000 (DEC-091): the notice names its request, so it retires when the ask closes.
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(v_seller, 'new_offers', 'Bundle request',
    format('%s wants %s of your items ($%s in all). Accept all or pick some within 48 hours.',
           COALESCE(v_buyer, 'A buyer'), cardinality(v_ids), to_char(v_total / 100.0, 'FM999990.00')),
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_request_bundle(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_request_bundle(uuid[]) TO authenticated, service_role;

-- DEC-091. Restated from 20261104103528_declutter_bundle_request.sql.
CREATE OR REPLACE FUNCTION public.declutter_withdraw_bundle(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_buyer text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  UPDATE public.declutter_bundle_requests SET status = 'withdrawn', closed_at = now()
   WHERE id = p_request_id AND buyer_id = v_uid AND status = 'open'
  RETURNING seller_id INTO v_seller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bundle_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED 20261209210000 (DEC-091): the seller's "Bundle request" notice retires, and they are told it was taken
  -- back (named, as the ask named the buyer; no name across a block or ban).
  UPDATE public.notifications x SET read = true
   WHERE x.declutter_ref = p_request_id AND x.user_id = v_seller AND NOT x.read;
  SELECT CASE WHEN NOT public.declutter_names_hidden(v_seller, v_uid) THEN public.member_display_name(bp.full_name, NULL) END
    INTO v_buyer FROM public.profiles bp WHERE bp.user_id = v_uid;
  PERFORM public.declutter_notify(v_seller, 'declutter_offers', 'Bundle request taken back',
    format('%s took back their bundle request, so there is nothing to answer.', COALESCE(v_buyer, 'The buyer')),
    '/declutter?tab=selling', v_uid);
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_withdraw_bundle(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_withdraw_bundle(uuid) TO authenticated, service_role;

-- DEC-091. Restated from 20261104103528_declutter_bundle_request.sql.
CREATE OR REPLACE FUNCTION public.declutter_bundle_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_n integer := 0;
  v_first text;
  v_more integer;
  v_buyer text;
BEGIN
  FOR r IN
    UPDATE public.declutter_bundle_requests SET status = 'expired', closed_at = now()
     WHERE status = 'open' AND respond_by <= now()
    RETURNING id, buyer_id, seller_id
  LOOP
    -- CHANGED 20261209210000 (DEC-091): the buyer's notice names the items; the seller is told once, and their
    -- "Bundle request" notice retires.
    SELECT (array_agg(btrim(i.title) ORDER BY i.title))[1], count(*)::integer - 1 INTO v_first, v_more
      FROM public.declutter_bundle_request_items bi JOIN public.declutter_items i ON i.id = bi.item_id
     WHERE bi.request_id = r.id;
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Bundle request expired',
      format('The seller did not answer your bundle request for "%s"%s in 48 hours. Nothing was charged.',
             COALESCE(NULLIF(v_first, ''), 'your items'),
             CASE WHEN v_more > 0 THEN format(' and %s more', v_more) ELSE '' END),
      '/declutter?tab=buying', r.seller_id);
    UPDATE public.notifications x SET read = true WHERE x.declutter_ref = r.id AND NOT x.read;
    SELECT CASE WHEN NOT public.declutter_names_hidden(r.seller_id, r.buyer_id) THEN public.member_display_name(bp.full_name, NULL) END
      INTO v_buyer FROM public.profiles bp WHERE bp.user_id = r.buyer_id;
    PERFORM public.declutter_notify(r.seller_id, 'new_offers', 'Bundle request expired',
      format('The bundle request from %s ran out of time. Your items are still up.', COALESCE(v_buyer, 'a buyer')),
      '/declutter?tab=selling', r.buyer_id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_bundle_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_sweep() TO service_role;

-- DEC-092 (new): the seller's bundle card names the buyer ("Ann S."), as the "Bundle request" notice already does
-- (owner 11-11: name the buyer everywhere). The caller's own open asks as seller only; NULL across a block or ban
-- (declutter_names_hidden), as declutter_my_trade_buyer_names.
CREATE OR REPLACE FUNCTION public.declutter_my_bundle_buyer_names()
RETURNS TABLE(request_id uuid, buyer_display text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.id, CASE WHEN NOT public.declutter_names_hidden(r.buyer_id, r.seller_id)
                    THEN public.member_display_name(bp.full_name, NULL) END::text
    FROM public.declutter_bundle_requests r
    LEFT JOIN public.profiles bp ON bp.user_id = r.buyer_id
   WHERE r.seller_id = (SELECT auth.uid())
     AND r.buyer_id IS DISTINCT FROM (SELECT auth.uid())
     AND r.status = 'open'
   ORDER BY r.created_at DESC
   LIMIT 50;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_bundle_buyer_names() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_my_bundle_buyer_names() TO authenticated, service_role;

-- DEC-085: why an offer closed without either side answering. Set by each function that voids offers; cleared by
-- the trigger below whenever an offer leaves 'voided' (a hold that lapsed reopens it: declutter_reopen_voided_offers).
ALTER TABLE public.declutter_offers ADD COLUMN IF NOT EXISTS close_reason text;
ALTER TABLE public.declutter_offers DROP CONSTRAINT IF EXISTS declutter_offers_close_reason_check;
ALTER TABLE public.declutter_offers ADD CONSTRAINT declutter_offers_close_reason_check
  CHECK (close_reason IS NULL OR close_reason IN ('hold', 'sold', 'paused', 'taken_down', 'came_down', 'blocked', 'free'));
CREATE OR REPLACE FUNCTION public.declutter_offers_close_reason_clear()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status IS DISTINCT FROM 'voided' THEN
    NEW.close_reason := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_offers_close_reason_clear() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS declutter_offers_close_reason_clear ON public.declutter_offers;
CREATE TRIGGER declutter_offers_close_reason_clear
  BEFORE INSERT OR UPDATE OF status ON public.declutter_offers
  FOR EACH ROW EXECUTE FUNCTION public.declutter_offers_close_reason_clear();

-- DEC-085. Restated from 20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql; CHANGED 20261209210000: close_reason = 'paused' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_pause_listing(p_item_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Not the selling gate on purpose (as withdraw): anyone may hide their own listing.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  -- Open offers close now (as withdraw, B46): the buyer is told, nothing charged.
  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'paused', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Item paused',
      format('The seller paused "%s", so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  UPDATE public.declutter_items SET status = 'paused', updated_at = now() WHERE id = p_item_id;
  RETURN 'paused';
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_pause_listing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_pause_listing(uuid) TO authenticated, service_role;

-- DEC-085. Restated from 20261103173728_q2390_haul_price_withdraw_guarantee_raise_refund_admin_delivery_cart_shops_rent_not_found_is_404.sql; CHANGED 20261209210000: close_reason = 'taken_down' on the offers it closes.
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
       SET status = CASE WHEN v_item.status IN ('pending_review', 'live', 'paused') THEN 'withdrawn' ELSE v_item.status END,
           updated_at = now()
     WHERE id = p_item_id;
  END IF;
  RETURN v_paths;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_withdraw_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_withdraw_item(uuid) TO authenticated, service_role;

-- DEC-085. Restated from 20261103224955_q2390_move_drafts_haul_away_free_pick_ai_check_checkout_not_found_is_404.sql; CHANGED 20261209210000: close_reason = 'taken_down' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_link_haul_away(p_item_ids uuid[], p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ids uuid[];
  v_id uuid;
  v_item public.declutter_items%ROWTYPE;
  v_link public.declutter_haul_aways%ROWTYPE;
  v_hold text;
  v_addresses integer;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_haul_away');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), ARRAY[]::uuid[]) INTO v_ids
    FROM unnest(COALESCE(p_item_ids, ARRAY[]::uuid[])) x WHERE x IS NOT NULL;
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF cardinality(v_ids) > 10 THEN
    RAISE EXCEPTION 'haul_away_too_many' USING ERRCODE = '22023';
  END IF;

  -- Lock order everywhere: items, then jobs, then link rows (undo and a job
  -- DELETE's SET NULL take the same order), so two tabs never deadlock.
  PERFORM 1 FROM public.declutter_items i WHERE i.id = ANY (v_ids) AND i.seller_id = v_uid ORDER BY i.id FOR UPDATE;

  -- Already done: every item is the caller's and already linked to this very
  -- job (Post a Job re-links before every retry of the payment hand-off).
  -- Answered as success BEFORE the job-state check, because by then the job
  -- may be funded (a gift card settles it inside create-payment, whose answer
  -- was lost): refusing would tell the app the booking failed for a job that
  -- holds money (re-review 2026-10-17, finding 1). Changes nothing; the job
  -- row is locked (items, then job: the lock order below), as the checks below lock it.
  -- '=' (never IS NOT DISTINCT FROM): a NULL job id, or a link whose job was
  -- deleted (job_id SET NULL), never counts as linked.
  IF p_job_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id AND j.customer_id = v_uid FOR UPDATE)
     AND (SELECT count(*) FROM public.declutter_haul_aways h
            JOIN public.declutter_items i ON i.id = h.item_id AND i.seller_id = v_uid
           WHERE h.item_id = ANY (v_ids) AND h.job_id = p_job_id) = cardinality(v_ids)
     -- ... and the job hauls nothing else (else haul_away_job_taken below).
     AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h
                      WHERE h.job_id = p_job_id AND NOT (h.item_id = ANY (v_ids))) THEN
    -- Q2418: the re-link is recorded (link rows last, the lock order below), so the daily sweep, which undoes only
    -- a link untouched for 7 days, never puts the items back on sale under a retry that is about to pay.
    UPDATE public.declutter_haul_aways SET updated_at = now() WHERE item_id = ANY (v_ids) AND job_id = p_job_id;
    RETURN cardinality(v_ids);
  END IF;

  -- The caller's own OPEN, never-paid job (the link is made before payment;
  -- a funded job is never one), locked FOR UPDATE: it cannot be paid,
  -- cancelled or deleted under us, and two links to one job run one at a time
  -- (so "one job, one address" holds).
  IF NOT EXISTS (SELECT 1 FROM public.jobs j
                  WHERE j.id = p_job_id AND j.customer_id = v_uid AND j.status = 'open'
                    AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')
                  FOR UPDATE) THEN
    RAISE EXCEPTION 'haul_away_job_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- One haul-away per job: a job already hauling OTHER items is refused.
  IF EXISTS (SELECT 1 FROM public.declutter_haul_aways h
              WHERE h.job_id = p_job_id AND NOT (h.item_id = ANY (v_ids))) THEN
    RAISE EXCEPTION 'haul_away_job_taken' USING ERRCODE = '22023';
  END IF;

  -- One trip, one address.
  SELECT count(DISTINCT lower(regexp_replace(p.pickup_address, '\s+', '', 'g')))::integer INTO v_addresses
    FROM public.declutter_item_private p WHERE p.item_id = ANY (v_ids) AND p.seller_id = v_uid;
  IF v_addresses > 1 THEN
    RAISE EXCEPTION 'haul_away_addresses_differ' USING ERRCODE = '22023';
  END IF;

  -- Items in id order (one lock order for every caller), each re-checked
  -- under its row lock: the screen's state is never trusted.
  FOREACH v_id IN ARRAY v_ids LOOP
    SELECT * INTO v_item FROM public.declutter_items i
     WHERE i.id = v_id AND i.seller_id = v_uid FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;

    -- Lock order: item, then job, then link row (as a job DELETE's ON DELETE
    -- SET NULL does: job, then link). The item lock already serializes every
    -- writer of this item's link; only that SET NULL can change it meanwhile.
    SELECT * INTO v_link FROM public.declutter_haul_aways h WHERE h.item_id = v_item.id;
    IF FOUND THEN
      IF v_link.job_id = p_job_id THEN
        -- Q2418: touched, as above.
        UPDATE public.declutter_haul_aways SET updated_at = now() WHERE item_id = v_item.id;
        CONTINUE;  -- this same post, linked again (retry)
      END IF;
      v_hold := public.declutter_haul_job_hold(v_link.job_id);
      IF v_hold = 'paying' THEN
        RAISE EXCEPTION 'haul_away_checkout_open' USING ERRCODE = '22023';
      ELSIF v_hold IN ('job_open', 'job_stuck') THEN
        RAISE EXCEPTION 'haul_away_job_open' USING ERRCODE = '22023';
      ELSIF v_hold <> 'none' THEN
        RAISE EXCEPTION 'haul_away_already_booked' USING ERRCODE = '22023';
      END IF;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = v_item.id FOR UPDATE;
      -- The old job holds nothing: point the item at the new post. It stays
      -- off sale and keeps the status it had before.
      UPDATE public.declutter_haul_aways SET job_id = p_job_id, updated_at = now() WHERE item_id = v_item.id;
      CONTINUE;
    END IF;

    IF v_item.status IN ('reserved', 'sold', 'completed')
       OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                   WHERE c.item_id = v_item.id AND c.status IN ('in_cart', 'paid')) THEN
      RAISE EXCEPTION 'haul_away_in_sale' USING ERRCODE = '22023';
    END IF;
    IF v_item.status = 'live' THEN
      IF COALESCE(v_item.live_at, v_item.submitted_at, v_item.created_at) + interval '14 days' > now() THEN
        RAISE EXCEPTION 'haul_away_too_soon' USING ERRCODE = '22023';
      END IF;
    ELSIF v_item.status <> 'ended' THEN
      RAISE EXCEPTION 'haul_away_not_unsold' USING ERRCODE = '22023';
    END IF;

    -- Its open offers close now (buyers told, nothing charged), as when the
    -- seller takes an item down (B46).
    FOR r IN
      UPDATE public.declutter_offers
         SET status = 'voided', close_reason = 'taken_down', closed_at = now(), updated_at = now()
       WHERE item_id = v_item.id AND status = 'open'
      RETURNING id, buyer_id
    LOOP
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Item off sale',
        format('"%s" is off sale now, so your offer is closed. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;

    INSERT INTO public.declutter_haul_aways (item_id, job_id, prior_status)
    VALUES (v_item.id, p_job_id, v_item.status);
    UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = v_item.id;
  END LOOP;

  RETURN cardinality(v_ids);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_link_haul_away(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_link_haul_away(uuid[], uuid) TO authenticated, service_role;

-- DEC-085. Restated from 20261028223036_declutter_notice_links_open_the_right_tab.sql; CHANGED 20261209210000: close_reason = 'came_down' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_listing_round_close_offers(p_item_id uuid, p_title text, p_seller uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
  r record;
BEGIN
  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'came_down', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Item came down',
      format('"%s" came down without selling, so your offer is closed. Nothing was charged.', p_title),
      '/declutter?tab=buying', p_seller);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_listing_round_close_offers(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_listing_round_close_offers(uuid, text, uuid) TO service_role;

-- DEC-085. Restated from 20261103220428_q2390_publish_manager_takedown_return_problem_free_request_not_found_is_404.sql; CHANGED 20261209210000: close_reason = 'came_down' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_admin_take_down_item(p_item_id uuid, p_note text, p_report_id uuid DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required'
      USING ERRCODE = '22023', HINT = 'Say why the listing is taken down.';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- As declutter_admin_review_item: an admin never decides on their own listing.
  IF v_item.seller_id = v_uid THEN
    RAISE EXCEPTION 'own_listing' USING ERRCODE = '42501', HINT = 'Another admin must decide on your own listing.';
  END IF;
  -- Reserved / sold / completed have a buyer and money in play: those go through
  -- the order's problem case, never a take-down.
  IF v_item.status NOT IN ('live', 'paused', 'pending_review') THEN
    RAISE EXCEPTION 'item_not_removable' USING ERRCODE = '22023';
  END IF;
  -- The report, when the take-down comes from one, must be about this listing.
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_item' AND rp.reported_id = p_item_id) THEN
    RAISE EXCEPTION 'report_not_for_item' USING ERRCODE = '22023';
  END IF;

  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'came_down', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item taken down',
      format('"%s" was taken down, so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  UPDATE public.declutter_items SET status = 'removed', updated_at = now() WHERE id = p_item_id;
  UPDATE public.declutter_item_private SET review_note = v_note, updated_at = now() WHERE item_id = p_item_id;
  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_listing_taken_down', 'declutter_item', p_item_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id, 'was', v_item.status));

  PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing was taken down',
    format('"%s" was taken down: %s', COALESCE(v_item.title, 'Your item'), v_note),
    '/declutter/item/' || p_item_id::text, v_uid);
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_item(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_item(uuid, text, uuid) TO authenticated, service_role;

-- DEC-085. Restated from 20261208001000_declutter_test_accounts_off_real_items.sql; CHANGED 20261209210000: close_reason = 'hold' on the offers it closes.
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

REVOKE ALL ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_take_item(uuid, uuid, integer, text, uuid) TO service_role;

-- DEC-085. Restated from 20261103142625_q2390_deposit_wanted_dispute_sold_elsewhere_hand_refund_fault_fee_not_found_is_404.sql; CHANGED 20261209210000: close_reason = 'sold' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_mark_sold_elsewhere(p_item_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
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
  -- Not the selling gate on purpose (as declutter_withdraw_item): an under-18 or struck member may still
  -- close their own listing.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status = 'sold_elsewhere' THEN
    RETURN ARRAY[]::text[];
  END IF;
  -- Up, paused, waiting for review or off sale. Reserved / sold / completed are an in-app sale; a draft was
  -- never listed; rejected / removed are Louisiana Helpr's.
  IF v_item.status NOT IN ('pending_review', 'live', 'paused', 'ended') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;

  FOR r IN
    UPDATE public.declutter_offers
       SET status = 'voided', close_reason = 'sold', closed_at = now(), updated_at = now()
     WHERE item_id = p_item_id AND status = 'open'
    RETURNING id, buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item no longer available',
      format('"%s" sold elsewhere, so your offer is closed. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
  END LOOP;

  SELECT COALESCE(array_agg(storage_path ORDER BY position), ARRAY[]::text[]) INTO v_paths
    FROM public.declutter_item_photos WHERE item_id = p_item_id;
  DELETE FROM public.declutter_item_photos WHERE item_id = p_item_id;
  DELETE FROM public.declutter_watchlist WHERE item_id = p_item_id;
  UPDATE public.declutter_items SET status = 'sold_elsewhere', updated_at = now() WHERE id = p_item_id;
  RETURN v_paths;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_mark_sold_elsewhere(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_mark_sold_elsewhere(uuid) TO authenticated, service_role;

-- DEC-085. Restated from 20261209105001_free_pick_books_the_time_beside_a_pending_checkout.sql; CHANGED 20261209210000: close_reason = 'hold' on the offers it closes.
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
      format('"%s" went to someone else. Thanks for asking.', v_item.title),
      '/declutter/item/' || v_item.id::text, v_uid);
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
      INSERT INTO public.declutter_handovers (order_id, code) VALUES (v_order, public.declutter_new_handover_code())
      ON CONFLICT (order_id) DO NOTHING;
      PERFORM public.declutter_notify(v_req.requester_id, 'payment', 'It''s yours',
        format('"%s" is yours. Pickup is %s; the address is in your order. Nothing is charged.', v_title,
               to_char(v_req.pickup_at AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM')),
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

-- DEC-085. Restated from 20261204004921_declutter_free_items_porch_and_banned_askers.sql; CHANGED 20261209210000: close_reason = 'free' on the offers it closes.
CREATE OR REPLACE FUNCTION public.declutter_auto_free_due()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
  it record;
  o record;
  v_days integer;
  v_buyers uuid[];
  b uuid;
BEGIN
  FOR it IN
    SELECT i.id, i.title, i.seller_id, COALESCE(i.live_at, i.submitted_at, i.created_at) AS started
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE p.auto_free_days IS NOT NULL
       AND i.status = 'live'
       AND NOT i.seller_hidden
       AND i.current_price_cents > 0
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(days => p.auto_free_days) <= now()
     ORDER BY i.id
       FOR UPDATE OF i
  LOOP
    -- One item at a time: a failure frees nothing for that item and never undoes the evening's other
    -- work (review #4); it is logged where ops sees it.
    BEGIN
      -- Claim with a fresh read of the day count, under the item lock: a seller who chose Never, or a
      -- later day, while the sweep waited on the lock is respected (review #3).
      SELECT p.auto_free_days INTO v_days FROM public.declutter_item_private p WHERE p.item_id = it.id FOR UPDATE;
      CONTINUE WHEN v_days IS NULL OR it.started + make_interval(days => v_days) > now();
      UPDATE public.declutter_item_private
         SET floor_price_cents = 0, drop_stop_cents = NULL, auto_free_days = NULL, auto_free_day12 = false, updated_at = now()
       WHERE item_id = it.id;
      -- Open offers close: an offer must be below the price, and the item is now free to claim.
      v_buyers := '{}';
      FOR o IN
        UPDATE public.declutter_offers
           SET status = 'voided', close_reason = 'free', closed_at = now(), updated_at = now()
         WHERE item_id = it.id AND status = 'open'
        RETURNING id, buyer_id
      LOOP
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (o.id, 'system', 'void');
        v_buyers := v_buyers || o.buyer_id;
      END LOOP;
      -- The watchers' "now free" notice: trg_declutter_items_price_drop_alert (Q2429).
      -- CHANGED 20261204004921 (DEC-387): a free item is picked up from the porch (a new free listing is ['porch'] only,
      -- useSellFlowState), and a free order takes only porch or pickup_home. A listing whose ways had no porch (meetup,
      -- seller delivery or shipping only) became "free" with no way to get it; it now allows the porch too.
      UPDATE public.declutter_items
         SET price_cents = 0, current_price_cents = 0, updated_at = now(),
             handovers = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN handovers
                              ELSE array_append(handovers, 'porch') END,
             porch_ok = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN porch_ok ELSE true END
       WHERE id = it.id;
      -- Each buyer whose offer closed is told, unless the watchers' alert just told them (one notice,
      -- not two; and never none, e.g. a watcher over the daily alert cap: review #1).
      FOREACH b IN ARRAY v_buyers LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                               WHERE a.item_id = it.id AND a.user_id = b AND a.sent_at = now());
        PERFORM public.declutter_notify(b, 'new_offers', 'Now free',
          -- CHANGED 20261204004921 (DEC-393): nobody claims a free item since Q2487; people ask and the giver picks.
          format('"%s" is now free, so your offer is closed. Nothing was charged. Open it to ask for it.', it.title),
          '/declutter/item/' || it.id::text, it.seller_id);
      END LOOP;
      PERFORM public.declutter_notify(it.seller_id, 'info', 'Your item is now free',
        format('"%s" didn''t sell in %s days, so it is now free, as you asked.%s', it.title, v_days,
          -- HAUL-OPT-IN: the haul-away line only for a seller who asked to be offered one.
          CASE WHEN v_days <= 14 AND public.declutter_haul_away_opted_in(it.id) THEN ' One more chance before haul-away.' ELSE '' END),
        '/declutter/item/' || it.id::text);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_auto_free_due: item % not made free: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_auto_free_due', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;
  RETURN v_n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_auto_free_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_auto_free_due() TO service_role;

-- DEC-085. Restated from 20261112010100_declutter_names_hidden_across_block_or_ban.sql with one more column (close_reason), so dropped first.
DROP FUNCTION IF EXISTS public.declutter_my_offers();
CREATE OR REPLACE FUNCTION public.declutter_my_offers()
RETURNS TABLE (offer_id uuid, item_id uuid, item_title text, my_side text, amount_cents integer,
               awaiting text, status text, respond_by timestamptz, counter_count integer,
               current_price_cents integer, floor_price_cents integer, updated_at timestamptz,
               from_wanted boolean, open_wanted_id uuid, buyer_display text, close_reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT o.id, o.item_id, i.title,
         CASE WHEN o.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         o.amount_cents, o.awaiting, o.status, o.respond_by, o.counter_count,
         i.current_price_cents,
         CASE WHEN o.seller_id = v_uid THEN p.floor_price_cents END,
         o.updated_at,
         (o.wanted_id IS NOT NULL),
         w.id,
         -- CHANGED 20261112010100: no name once either side blocked the other or either is banned (the card drops "From ...").
         CASE WHEN o.seller_id = v_uid AND o.buyer_id IS DISTINCT FROM v_uid AND o.wanted_id IS NULL AND bp.user_id IS NOT NULL
               AND NOT public.declutter_names_hidden(o.seller_id, o.buyer_id)
              THEN public.member_display_name(bp.full_name) END,
         -- CHANGED 20261209210000 (DEC-085): why a voided offer closed; a hold whose item then sold reads as sold.
         CASE WHEN o.status <> 'voided' THEN NULL
              WHEN o.close_reason = 'hold' AND i.status IN ('sold', 'completed', 'sold_elsewhere') THEN 'sold'
              ELSE o.close_reason END
    FROM public.declutter_offers o
    JOIN public.declutter_items i ON i.id = o.item_id
    LEFT JOIN public.declutter_item_private p ON p.item_id = o.item_id
    LEFT JOIN public.declutter_wanted w
           ON w.id = o.wanted_id AND w.user_id = v_uid AND o.buyer_id = v_uid AND w.status = 'open'
    LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
   WHERE (o.buyer_id = v_uid OR o.seller_id = v_uid)
     AND (o.status = 'open' OR o.updated_at > now() - interval '30 days')
     -- A test item stays out of a non-test viewer's list (the items read policy's rule; its seller still sees it).
     AND (NOT i.is_seed OR i.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   ORDER BY (o.status = 'open') DESC, o.updated_at DESC
   LIMIT 200;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_my_offers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_offers() TO authenticated, service_role;
