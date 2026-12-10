-- FTU-1181 (first-time user audit 12-03, Q3-31 review): when a seller's manager taps Accept or Say no on one of her
-- offers, the seller was not told her manager did it. declutter_manage calls declutter_respond_offer AS the seller, and
-- that function only notifies the other side (the buyer). On an accept the seller does get declutter_take_item's
-- "Someone's buying your item" notice, which never says who accepted; on a decline she got nothing.
--
-- Fix: declutter_manage restated VERBATIM from its newest definition,
-- 20261103224137_q2390_edit_manage_offer_draft_wanted_reply_not_found_is_404.sql, with the changes marked
-- "CHANGED 20261209082211": after a respond_offer that returned 'accepted' or 'declined', one notice to the seller:
--   "Offer accepted for you": "Lexi accepted Ann S.'s $30 offer on "Lamp". The buyer has 24 hours to pay."
--   "Offer declined for you": "Lexi said no to Ann S.'s $30 offer on "Lamp". Your listing is still up."
-- The buyer's name follows declutter_respond_offer ("the buyer's" on a Wanted reply or across a block or a ban). The
-- 24 hours is the accepted-offer pay window (BUY-1, owner 10-31; declutter_take_item). Counters, every other action,
-- every check, lock, grant and return value are unchanged. declutter_notify never raises, so a lost notice can't undo
-- the answer.
-- Replay-safe: CREATE OR REPLACE of the same signature; grants restated.
-- Proof: src/test/pglite/declutterManagerOfferAnswerTellsSeller.pglite.mjs (NEW_MIGRATION=skip is red).

-- declutter_manage: restated from 20261103224137_q2390_edit_manage_offer_draft_wanted_reply_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.declutter_manage(p_seller uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_mgr uuid := (SELECT auth.uid());
  v_a jsonb := COALESCE(p_args, '{}'::jsonb);
  v_perm text;
  v_g public.declutter_manager_grants%ROWTYPE;
  v_target uuid;
  v_ok boolean;
  v_prev_sub text;
  v_prev_claims text;
  v_result jsonb;
  v_item public.declutter_items%ROWTYPE;
  v_path text;
  v_pos smallint;
  v_attested_at timestamptz;
  v_offer record; -- CHANGED 20261209082211 (FTU-1181)
  v_buyer text; -- CHANGED 20261209082211 (FTU-1181)
  v_price text; -- CHANGED 20261209082211 (FTU-1181)
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_manager');
  IF v_mgr IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;

  v_perm := CASE p_action
    WHEN 'create_item' THEN 'list'
    WHEN 'update_draft' THEN 'list'
    WHEN 'add_item_photo' THEN 'list'
    WHEN 'remove_item_photo' THEN 'list'
    WHEN 'submit_for_approval' THEN 'list'
    WHEN 'edit_listing' THEN 'list'
    WHEN 'set_handovers' THEN 'list'
    WHEN 'pause_listing' THEN 'list'
    WHEN 'withdraw_item' THEN 'list'
    WHEN 'set_listing_price' THEN 'prices'
    WHEN 'set_listing_drops' THEN 'prices'
    WHEN 'respond_offer' THEN 'offers'
    WHEN 'set_offer_rules' THEN 'offers'
    WHEN 'answer_question' THEN 'messages'
    WHEN 'send_order_message' THEN 'messages'
    WHEN 'order_talk_view' THEN 'messages'
    WHEN 'set_pickup_windows' THEN 'pickups'
    WHEN 'confirm_handover' THEN 'pickups'
    ELSE NULL END;
  IF v_perm IS NULL THEN
    RAISE EXCEPTION 'unknown_action' USING ERRCODE = '22023';
  END IF;
  v_g := public.declutter_manager_grant_for(p_seller, v_perm);

  -- The target is the seller's SELLING side: her item, an offer on her item, her sale, a question on her item.
  IF p_action IN ('update_draft', 'add_item_photo', 'submit_for_approval', 'edit_listing', 'set_handovers',
                  'pause_listing', 'withdraw_item', 'set_listing_price', 'set_listing_drops', 'set_offer_rules') THEN
    v_target := (v_a ->> 'item_id')::uuid;
    v_ok := EXISTS (SELECT 1 FROM public.declutter_items WHERE id = v_target AND seller_id = p_seller);
  ELSIF p_action = 'remove_item_photo' THEN
    v_target := (v_a ->> 'photo_id')::uuid;
    v_ok := EXISTS (SELECT 1 FROM public.declutter_item_photos ph JOIN public.declutter_items i ON i.id = ph.item_id
                     WHERE ph.id = v_target AND i.seller_id = p_seller AND i.status = 'draft');
  ELSIF p_action = 'respond_offer' THEN
    v_target := (v_a ->> 'offer_id')::uuid;
    v_ok := EXISTS (SELECT 1 FROM public.declutter_offers WHERE id = v_target AND seller_id = p_seller);
  ELSIF p_action = 'answer_question' THEN
    v_target := (v_a ->> 'question_id')::uuid;
    v_ok := EXISTS (SELECT 1 FROM public.declutter_questions q JOIN public.declutter_items i ON i.id = q.item_id
                     WHERE q.id = v_target AND i.seller_id = p_seller);
  ELSIF p_action IN ('send_order_message', 'order_talk_view', 'confirm_handover') THEN
    v_target := (v_a ->> 'order_id')::uuid;
    v_ok := EXISTS (SELECT 1 FROM public.declutter_orders WHERE id = v_target AND seller_id = p_seller);
  ELSE
    -- create_item (a new id the seller does not own yet) and set_pickup_windows (the seller's own windows).
    v_target := NULLIF(v_a ->> 'item_id', '')::uuid;
    v_ok := p_action = 'set_pickup_windows'
      OR (v_target IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.declutter_items WHERE id = v_target));
  END IF;
  IF NOT COALESCE(v_ok, false) THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'PT404';
  END IF;

  -- A draft waiting for the seller's OK is hers to decide: the manager changes it only after she sends it back.
  IF p_action IN ('update_draft', 'add_item_photo', 'remove_item_photo', 'set_handovers', 'submit_for_approval')
     AND EXISTS (SELECT 1 FROM public.declutter_manager_submissions sub
                  WHERE sub.status = 'waiting'
                    AND sub.item_id = CASE WHEN p_action = 'remove_item_photo'
                                           THEN (SELECT ph.item_id FROM public.declutter_item_photos ph WHERE ph.id = v_target)
                                           ELSE v_target END) THEN
    RAISE EXCEPTION 'waiting_for_seller' USING ERRCODE = '22023',
      HINT = 'The seller is reviewing this draft. You can change it if they send it back.';
  END IF;

  -- Owner 11-01: the manager sends a finished draft to the seller; it is never posted by the manager.
  IF p_action = 'submit_for_approval' THEN
    SELECT * INTO v_item FROM public.declutter_items WHERE id = v_target FOR UPDATE;
    IF v_item.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023', HINT = 'Only a draft can be sent for approval.';
    END IF;
    INSERT INTO public.declutter_manager_submissions (item_id, grant_id, seller_id, manager_id, status, note, submitted_at, decided_at)
    VALUES (v_target, v_g.id, p_seller, v_mgr, 'waiting', NULL, now(), NULL)
    ON CONFLICT (item_id) DO UPDATE SET grant_id = EXCLUDED.grant_id, manager_id = EXCLUDED.manager_id, status = 'waiting',
      note = NULL, submitted_at = now(), decided_at = NULL;
    INSERT INTO public.declutter_manager_actions (grant_id, seller_id, manager_id, action, target_id)
    VALUES (v_g.id, p_seller, v_mgr, p_action, v_target);
    SELECT count(*) INTO v_pos FROM public.declutter_manager_submissions sub
     WHERE sub.seller_id = p_seller AND sub.manager_id = v_mgr AND sub.status = 'waiting';
    PERFORM public.declutter_notify(p_seller, 'declutter_listings', 'Waiting for your OK',
      format('%s listed %s for you. Review and post %s.', public.declutter_manager_first_name(v_mgr),
             CASE WHEN v_pos = 1 THEN '1 item' ELSE v_pos::text || ' items' END,
             CASE WHEN v_pos = 1 THEN 'it' ELSE 'them' END),
      '/declutter?tab=selling', v_mgr);
    RETURN jsonb_build_object('result', 'waiting');
  END IF;

  -- Photos: the manager's OWN upload in their own folder for this item, on the seller's draft.
  IF p_action = 'add_item_photo' THEN
    v_path := v_a ->> 'storage_path';
    SELECT * INTO v_item FROM public.declutter_items WHERE id = v_target FOR UPDATE;
    IF v_item.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023', HINT = 'Photos can be added to drafts.';
    END IF;
    IF v_path IS NULL
       OR split_part(v_path, '/', 1) IS DISTINCT FROM v_mgr::text
       OR split_part(v_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(v_path, '/', 3) IS DISTINCT FROM v_target::text
       OR NOT EXISTS (
         SELECT 1 FROM storage.objects o
          WHERE o.bucket_id = 'job-photos'
            AND o.name = v_path
            AND (o.owner_id = v_mgr::text OR o.owner = v_mgr)
            AND o.metadata ->> 'mimetype' IN ('image/jpeg', 'image/png', 'image/webp')
            AND COALESCE((o.metadata ->> 'size')::bigint, 0) BETWEEN 1 AND 15728640) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
    SELECT g.p INTO v_pos FROM generate_series(0, 11) AS g(p)
     WHERE NOT EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.item_id = v_target AND ph.position = g.p)
     ORDER BY g.p LIMIT 1;
    IF v_pos IS NULL THEN
      RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023', HINT = 'A listing has at most 12 photos.';
    END IF;
    INSERT INTO public.declutter_item_photos (item_id, seller_id, storage_path, position)
    VALUES (v_target, p_seller, v_path, v_pos)
    RETURNING jsonb_build_object('result', id) INTO v_result;
    UPDATE public.declutter_items SET updated_at = now() WHERE id = v_target;
    INSERT INTO public.declutter_manager_actions (grant_id, seller_id, manager_id, action, target_id)
    VALUES (v_g.id, p_seller, v_mgr, p_action, v_target);
    RETURN v_result;
  END IF;

  -- Lead 11-01 (supersedes 10:31): the seller attests only herself, at approval or on her own edits. A manager's edit
  -- of a live listing never touches her attestation: declutter_edit_listing requires the four answers and re-stamps
  -- the row, so the manager's own answers are ignored, hers are passed through, and her row is put back as it was.
  IF p_action = 'edit_listing' THEN
    SELECT a.attested_at INTO v_attested_at FROM public.declutter_tax_attestations a WHERE a.item_id = v_target;
    IF v_attested_at IS NULL THEN
      RAISE EXCEPTION 'attestation_required' USING ERRCODE = '22023',
        HINT = 'The seller has to confirm this listing herself first.';
    END IF;
    v_a := v_a || jsonb_build_object('bought_for_personal_use', true, 'not_in_the_business', true,
                                     'not_a_frequent_seller', true, 'keeps_item_until_handover', true);
  END IF;

  -- Act as the seller for this one call.
  v_prev_sub := current_setting('request.jwt.claim.sub', true);
  v_prev_claims := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claim.sub', p_seller::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_set(COALESCE(NULLIF(v_prev_claims, '')::jsonb, '{}'::jsonb), '{sub}', to_jsonb(p_seller::text))::text, true);
  BEGIN
    IF (SELECT auth.uid()) IS DISTINCT FROM p_seller THEN
      RAISE EXCEPTION 'act_as_seller_failed' USING ERRCODE = '42501';
    END IF;
    v_result := CASE p_action
      WHEN 'create_item' THEN to_jsonb(public.declutter_create_item_with_id(
        v_target, v_a ->> 'title', v_a ->> 'description', v_a ->> 'category', (v_a ->> 'condition_stars')::integer,
        v_a ->> 'delivery_size', (v_a ->> 'price_cents')::integer, (v_a ->> 'floor_price_cents')::integer,
        v_a ->> 'area_label', v_a ->> 'pickup_address', (v_a ->> 'pickup_lat')::numeric, (v_a ->> 'pickup_lng')::numeric))
      WHEN 'update_draft' THEN to_jsonb(public.declutter_update_draft(
        v_target, v_a ->> 'title', v_a ->> 'description', v_a ->> 'category', (v_a ->> 'condition_stars')::integer,
        v_a ->> 'delivery_size', (v_a ->> 'price_cents')::integer, (v_a ->> 'floor_price_cents')::integer,
        v_a ->> 'area_label', v_a ->> 'pickup_address', (v_a ->> 'pickup_lat')::numeric, (v_a ->> 'pickup_lng')::numeric))
      WHEN 'remove_item_photo' THEN to_jsonb(public.declutter_remove_item_photo(v_target))
      WHEN 'edit_listing' THEN to_jsonb(public.declutter_edit_listing(v_target, v_a ->> 'title', v_a ->> 'description',
        v_a ->> 'category', (v_a ->> 'condition_stars')::integer, v_a ->> 'delivery_size',
        ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_a -> 'handovers', '[]'::jsonb))),
        (v_a ->> 'bought_for_personal_use')::boolean, (v_a ->> 'not_in_the_business')::boolean,
        (v_a ->> 'not_a_frequent_seller')::boolean, (v_a ->> 'keeps_item_until_handover')::boolean))
      WHEN 'set_handovers' THEN to_jsonb(public.declutter_set_handovers(v_target,
        ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_a -> 'handovers', '[]'::jsonb)))))
      WHEN 'pause_listing' THEN to_jsonb(public.declutter_pause_listing(v_target))
      WHEN 'withdraw_item' THEN to_jsonb(public.declutter_withdraw_item(v_target))
      WHEN 'set_listing_price' THEN to_jsonb(public.declutter_set_listing_price(v_target,
        (v_a ->> 'price_cents')::integer, (v_a ->> 'floor_price_cents')::integer))
      WHEN 'set_listing_drops' THEN to_jsonb(public.declutter_set_listing_drops(v_target, (v_a ->> 'on')::boolean))
      WHEN 'respond_offer' THEN to_jsonb(public.declutter_respond_offer(v_target, v_a ->> 'action',
        (v_a ->> 'amount_cents')::integer))
      WHEN 'set_offer_rules' THEN to_jsonb(public.declutter_set_offer_rules(v_target,
        (v_a ->> 'accepts_offers')::boolean, (v_a ->> 'auto_offers')::boolean)::text)
      WHEN 'answer_question' THEN to_jsonb(public.declutter_answer_question(v_target, v_a ->> 'answer'))
      WHEN 'send_order_message' THEN to_jsonb(public.declutter_send_order_message(v_target, v_a ->> 'body'))
      WHEN 'order_talk_view' THEN public.declutter_order_talk_view(v_target)
      WHEN 'set_pickup_windows' THEN to_jsonb(public.declutter_set_pickup_windows(COALESCE(v_a -> 'windows', '[]'::jsonb)))
      WHEN 'confirm_handover' THEN public.declutter_confirm_handover(v_target, v_a ->> 'method', v_a ->> 'code')
    END;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claim.sub', COALESCE(v_prev_sub, ''), true);
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;
  PERFORM set_config('request.jwt.claim.sub', COALESCE(v_prev_sub, ''), true);
  PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  IF (SELECT auth.uid()) IS DISTINCT FROM v_mgr THEN
    RAISE EXCEPTION 'act_as_seller_not_restored' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'edit_listing' THEN
    UPDATE public.declutter_tax_attestations SET seller_id = p_seller, attested_at = v_attested_at WHERE item_id = v_target;
  END IF;
  INSERT INTO public.declutter_manager_actions (grant_id, seller_id, manager_id, action, target_id)
  VALUES (v_g.id, p_seller, v_mgr, p_action, v_target);
  -- CHANGED 20261209082211 (FTU-1181): the manager's Accept or Say no on one of the seller's offers tells the seller
  -- who did it. declutter_respond_offer runs as the seller here, so its own notice goes only to the buyer; an accept's
  -- "Someone's buying your item" (declutter_take_item) never says her manager was the one who said yes, and a decline
  -- told her nothing at all. The buyer's name is shown as declutter_respond_offer shows it: first name + last initial,
  -- never on a Wanted reply and never across a block or a ban ("the buyer's").
  IF p_action = 'respond_offer' AND (v_result #>> '{}') IN ('accepted', 'declined') THEN
    SELECT f.buyer_id, f.wanted_id, f.amount_cents, i.title, i.status INTO v_offer
      FROM public.declutter_offers f JOIN public.declutter_items i ON i.id = f.item_id
     WHERE f.id = v_target;
    IF v_offer.wanted_id IS NULL AND NOT public.declutter_names_hidden(v_offer.buyer_id, p_seller) THEN
      SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = v_offer.buyer_id;
    END IF;
    -- An accept charges the amount on its 'accept' row (never above today's price, B28); a decline names the last offer.
    v_price := public.declutter_price_text(COALESCE(
      (SELECT e.amount_cents FROM public.declutter_offer_events e
        WHERE e.offer_id = v_target AND e.action = 'accept' ORDER BY e.created_at DESC LIMIT 1),
      v_offer.amount_cents));
    IF (v_result #>> '{}') = 'accepted' THEN
      PERFORM public.declutter_notify(p_seller, 'declutter_offers', 'Offer accepted for you',
        format('%s accepted %s %s offer on "%s". The buyer has 24 hours to pay.',
               public.declutter_manager_first_name(v_mgr), COALESCE(v_buyer || '''s', 'the buyer''s'), v_price, v_offer.title),
        '/declutter?tab=selling', v_mgr);
    ELSE
      PERFORM public.declutter_notify(p_seller, 'declutter_offers', 'Offer declined for you',
        format('%s said no to %s %s offer on "%s".%s',
               public.declutter_manager_first_name(v_mgr), COALESCE(v_buyer || '''s', 'the buyer''s'), v_price, v_offer.title,
               CASE WHEN v_offer.status = 'live' THEN ' Your listing is still up.' ELSE '' END),
        '/declutter?tab=selling', v_mgr);
    END IF;
  END IF;
  IF p_action = 'answer_question' THEN
    INSERT INTO public.declutter_manager_messages (kind, message_id, grant_id, seller_id, manager_id)
    VALUES ('answer', v_target, v_g.id, p_seller, v_mgr)
    ON CONFLICT (kind, message_id) DO UPDATE SET grant_id = EXCLUDED.grant_id, manager_id = EXCLUDED.manager_id,
      created_at = now();
  ELSIF p_action = 'send_order_message' THEN
    INSERT INTO public.declutter_manager_messages (kind, message_id, grant_id, seller_id, manager_id)
    VALUES ('order_talk', (v_result #>> '{}')::uuid, v_g.id, p_seller, v_mgr);
  END IF;
  RETURN jsonb_build_object('result', v_result);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_manage(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_manage(uuid, text, jsonb) TO authenticated, service_role;
