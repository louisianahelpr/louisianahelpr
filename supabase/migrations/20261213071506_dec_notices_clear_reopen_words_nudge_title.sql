-- Declutter notices (deep audit 12-03, Declutter): DEC-108, DEC-460, DEC-479, DEC-482.
--
-- 1. DEC-108 declutter_reopen_voided_offers (restated from 20261101032626): a reopened offer is worded by whose turn
--    it is (o.awaiting). When it is the buyer's turn (the seller's price), the buyer is told they have 48 hours and the
--    seller is told the buyer has 48 hours; before, both read "the seller has 48 hours". A buyer who is now out
--    (declutter_member_out: strikes or a ban) is not reopened: the offer closes as 'expired' and the buyer is told.
--    accepts_offers is NOT re-checked: owner 2026-10-29, open threads stay when offers are turned off.
--    Each notice carries the offer (declutter_notice_ref), so it clears when the offer moves on, and the notices
--    never pick up an order the caller wrote earlier in its transaction (the setting is put back afterwards).
-- 2. DEC-460: "Refund request", "New trade offer", "New request for your free item" and "New question" carry their
--    subject's id (declutter_notice_ref), and AFTER UPDATE triggers on declutter_swap_offers, declutter_bundle_requests
--    ("Bundle request" already carried its id), declutter_free_requests and declutter_questions run
--    declutter_retire_ref_notices, so the notice turns read once the seller has acted. declutter_refund_requests
--    already has its trigger (20261209171447). declutter_mark_talk_read also marks the reader's own chat notices read
--    (links ?order_talk=<order> / ?talk=<handover chat>).
-- 3. DEC-482: declutter_deadline_sweep and declutter_handover_sweep clear declutter.notice_order at the top of every
--    row, so a later row's notice for the same buyer and seller never names an earlier row's order.
--    The other order sweeps already do (pickup, book-by, needs-you, confirm-spot reminders). declutter_notify is
--    unchanged: declutter_mark_order_paid's two notices about one order still both link it.
-- 4. DEC-479 declutter_price_nudge_sweep: the title is "Drop the price?" and the item's name moves to the message.
-- Functions restated from their effective definitions (src/test/helpers/effectiveFunctionDefs), one line added each.
-- Guard: src/test/decNoticesClearReopenWordsNudgeTitle.test.ts.

CREATE OR REPLACE FUNCTION public.declutter_reopen_voided_offers(p_line uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer := 0;
  v_order text := current_setting('declutter.notice_order', true);
  r record;
BEGIN
  -- CHANGED 20261213071506 (DEC-108): a buyer who is out now is not reopened; the offer closes and they are told.
  FOR r IN
    UPDATE public.declutter_offers o
       SET status = 'expired', closed_at = now(), updated_at = now(), voided_by_line = NULL
     WHERE o.voided_by_line = p_line AND o.status = 'voided'
       AND EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = o.item_id AND i.status = 'live')
       AND public.declutter_member_out(o.buyer_id)
    RETURNING o.id, o.buyer_id, o.seller_id, o.item_id,
      (SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id) AS title
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'expire');
    PERFORM public.declutter_notice_about(NULL);
    PERFORM public.declutter_notice_ref(r.id);
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Your offer closed',
      format('"%s" is back on sale, but your offer could not open again, so it closed. Nothing was charged.', r.title),
      '/declutter/item/' || r.item_id::text, r.seller_id);
  END LOOP;
  FOR r IN
    UPDATE public.declutter_offers o
       SET status = 'open', closed_at = NULL, updated_at = now(), respond_by = now() + interval '48 hours'
     WHERE o.voided_by_line = p_line AND o.status = 'voided'
       AND EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = o.item_id AND i.status = 'live')
    RETURNING o.id, o.buyer_id, o.seller_id, o.item_id, o.awaiting,
      (SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id) AS title
  LOOP
    v_n := v_n + 1;
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'reopen');
    -- CHANGED 20261213071506 (DEC-108): the words follow whose turn it is, and each notice carries the offer.
    PERFORM public.declutter_notice_about(NULL);
    PERFORM public.declutter_notice_ref(r.id);
    PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Your offer is open again',
      CASE WHEN r.awaiting = 'buyer'
        THEN format('"%s" is back on sale, so the seller''s price is open again. You have 48 hours to answer it. Nothing was charged.', r.title)
        ELSE format('"%s" is back on sale, so your offer is open again. The seller has 48 hours to answer it. Nothing was charged.', r.title)
      END,
      '/declutter/item/' || r.item_id::text, r.seller_id);
    -- Follow-up (lead 10-31): the seller is told too, so the reopened offer is answered.
    PERFORM public.declutter_notice_ref(r.id);
    PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'An offer is open again',
      CASE WHEN r.awaiting = 'buyer'
        THEN format('"%s" is back on sale, so an offer the hold closed is open again. The buyer has 48 hours to answer your price.', r.title)
        ELSE format('"%s" is back on sale, so an offer the hold closed is open again. You have 48 hours to answer it.', r.title)
      END,
      '/declutter?tab=selling', r.buyer_id);
  END LOOP;
  -- The caller's own order notices (a sweep expiring a checkout) keep their order.
  PERFORM public.declutter_notice_about(NULLIF(v_order, '')::uuid);
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_reopen_voided_offers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_reopen_voided_offers(uuid) TO service_role;

-- DEC-460: the subjects whose notices clear once the seller acts.
DROP TRIGGER IF EXISTS trg_declutter_swap_offers_retire_notices ON public.declutter_swap_offers;
CREATE TRIGGER trg_declutter_swap_offers_retire_notices
  AFTER UPDATE OF status ON public.declutter_swap_offers
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();
DROP TRIGGER IF EXISTS trg_declutter_bundle_requests_retire_notices ON public.declutter_bundle_requests;
CREATE TRIGGER trg_declutter_bundle_requests_retire_notices
  AFTER UPDATE OF status ON public.declutter_bundle_requests
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();
DROP TRIGGER IF EXISTS trg_declutter_free_requests_retire_notices ON public.declutter_free_requests;
CREATE TRIGGER trg_declutter_free_requests_retire_notices
  AFTER UPDATE OF status ON public.declutter_free_requests
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();
DROP TRIGGER IF EXISTS trg_declutter_questions_retire_notices ON public.declutter_questions;
CREATE TRIGGER trg_declutter_questions_retire_notices
  AFTER UPDATE OF answered_at, removed_at ON public.declutter_questions
  FOR EACH ROW WHEN (OLD.answered_at IS DISTINCT FROM NEW.answered_at OR OLD.removed_at IS DISTINCT FROM NEW.removed_at)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();

CREATE OR REPLACE FUNCTION public.declutter_ask_refund(p_order_id uuid, p_reason text, p_note text,
  p_photo_paths text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_id uuid;
  v_path text;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'buyer' THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'handed_over' THEN
    RAISE EXCEPTION 'refund_before_handover' USING ERRCODE = '55000',
      HINT = 'You can ask for a refund once you have the item. Before that, report a problem.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_refund_requests r WHERE r.order_id = o.id) THEN
    RAISE EXCEPTION 'refund_already_asked' USING ERRCODE = '55000';
  END IF;
  IF o.handed_over_at IS NULL OR now() >= o.handed_over_at + interval '24 hours' OR public.declutter_sale_decided(o.id) THEN
    RAISE EXCEPTION 'refund_window_over' USING ERRCODE = '55000',
      HINT = 'The 24 hours to ask for a refund are over, so this sale is final.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = o.id AND x.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this sale. Our team decides before anyone is paid.';
  END IF;
  PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
  IF NOT public.declutter_payout_unsent(o.id) THEN
    RAISE EXCEPTION 'refund_window_over' USING ERRCODE = '55000',
      HINT = 'The 24 hours to ask for a refund are over, so this sale is final.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('not_as_described', 'damaged', 'not_received') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell the seller what''s wrong (up to 1,000 characters).';
  END IF;
  IF cardinality(COALESCE(p_photo_paths, '{}')) > 3 THEN
    RAISE EXCEPTION 'too_many_problem_photos' USING ERRCODE = '22023', HINT = 'Add up to 3 photos.';
  END IF;
  FOREACH v_path IN ARRAY COALESCE(p_photo_paths, '{}') LOOP
    IF v_path IS NULL
       OR split_part(v_path, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(v_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(v_path, '/', 3) IS DISTINCT FROM 'problem'
       OR split_part(v_path, '/', 4) IS DISTINCT FROM o.id::text
       OR split_part(v_path, '/', 5) = ''
       OR split_part(v_path, '/', 6) <> ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = v_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  INSERT INTO public.declutter_refund_requests (order_id, reason, note, answer_by, photo_paths)
  VALUES (o.id, p_reason, btrim(p_note), now() + interval '24 hours', COALESCE(p_photo_paths, '{}'))
  RETURNING id INTO v_id;
  -- BUY-30: the notice names the item and opens Selling (the retired ?view= link went).
  -- CHANGED 20261213071506 (DEC-460): the notice carries the request, so it clears when the seller answers it.
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Refund request',
    format('The buyer asked for a refund on %s. Answer within 24 hours: refund it all, offer part, or say no. If you don''t answer, our team decides. Your payout waits until then.',
           public.declutter_order_items_named(o.id)),
    '/declutter?tab=selling', v_uid);
  RETURN jsonb_build_object('result', 'asked', 'request_id', v_id);
END;
$function$
;
REVOKE ALL ON FUNCTION public.declutter_ask_refund(uuid, text, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_ask_refund(uuid, text, text, text[]) TO authenticated, service_role;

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
  -- CHANGED 20261213071506 (DEC-460): the notice carries the trade offer, so it clears once the offer is answered or ends.
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(v_ok.o_seller_id, 'declutter_offers', 'New trade offer',
    -- CHANGED 20261111201159 (F482): "No money changes hands." leads.
    format('No money changes hands. %s offered "%s" in trade for "%s". Accept or decline within 48 hours.',
           coalesce((SELECT public.member_display_name(p.full_name, 'A buyer') FROM public.profiles p WHERE p.user_id = v_uid), 'A buyer'),
           v_ok.o_offered_title, v_ok.o_title),
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_offer_swap(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_offer_swap(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_request_free(p_item_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_seller uuid;
  v_price integer;
  v_status text;
  v_mode text;
  v_seed boolean;
  v_title text;
  v_open integer;
  v_until timestamptz;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  SELECT i.seller_id, i.current_price_cents, i.status, i.sale_mode, i.is_seed, i.title
    INTO v_seller, v_price, v_status, v_mode, v_seed, v_title
    FROM public.declutter_items i WHERE i.id = p_item_id FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('live', 'reserved')
     OR public.are_users_blocked(v_seller, v_uid)
     OR public.declutter_seller_out(v_seller)
     OR (v_seed AND public.seed_hidden_for(v_uid)) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_seller = v_uid THEN
    RAISE EXCEPTION 'own_item' USING ERRCODE = '22023';
  END IF;
  IF v_mode <> 'offers' THEN
    RAISE EXCEPTION 'sale_mode_unavailable' USING ERRCODE = '22023';
  END IF;
  IF v_price <> 0 THEN
    RAISE EXCEPTION 'not_free' USING ERRCODE = '22023', HINT = 'This item is not free any more. Check its price.';
  END IF;
  IF v_status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Someone else got this item first.';
  END IF;
  -- The 30-day pause after a missed free pickup (owner 2026-10-29).
  SELECT p.free_blocked_until INTO v_until FROM public.declutter_free_pauses p
   WHERE p.user_id = v_uid AND p.free_blocked_until > now();
  IF FOUND THEN
    RAISE EXCEPTION 'free_paused' USING ERRCODE = '42501',
      HINT = format('You can ask for free items again on %s.',
                    to_char(v_until AT TIME ZONE 'America/Chicago', 'FMMonth FMDD'));
  END IF;
  -- Serialised per member: the same advisory lock the old claim used.
  PERFORM pg_advisory_xact_lock(hashtextextended('declutter_free_claims:' || v_uid::text, 0));
  SELECT r.id INTO v_id FROM public.declutter_free_requests r
   WHERE r.item_id = p_item_id AND r.requester_id = v_uid AND r.status = 'open';
  IF FOUND THEN
    RETURN v_id;
  END IF;
  -- At most 3 at a time: open asks + free lines still waiting for a pickup choice + free pickups not done yet.
  SELECT (SELECT count(*) FROM public.declutter_free_requests r WHERE r.requester_id = v_uid AND r.status = 'open')
       + (SELECT count(*) FROM public.declutter_cart_items c
           WHERE c.buyer_id = v_uid AND c.price_cents = 0 AND c.swap_id IS NULL AND c.status = 'in_cart' AND c.checkout_by > now())
       + (SELECT count(*) FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
           WHERE c.buyer_id = v_uid AND c.status = 'paid' AND c.swap_id IS NULL AND o.status = 'paid' AND o.paid_with = 'free')
    INTO v_open;
  IF v_open >= (public.declutter_free_rules() ->> 'max_open_claims')::integer THEN
    RAISE EXCEPTION 'free_claim_limit' USING ERRCODE = '54000',
      HINT = 'You have 3 free items asked for or waiting. Pick those up or take back an ask first.';
  END IF;
  INSERT INTO public.declutter_free_requests (item_id, requester_id, seller_id)
  VALUES (p_item_id, v_uid, v_seller)
  RETURNING id INTO v_id;
  -- Named, never "Someone" (owner 2026-10-21): the giver sees who asked on the item page anyway.
  -- CHANGED 20261213071506 (DEC-460): the notice carries the request, so it clears once the giver answers it.
  PERFORM public.declutter_notice_ref(v_id);
  PERFORM public.declutter_notify(v_seller, 'declutter_offers', 'New request for your free item',
    format('%s asked for "%s". Open it to see who asked and pick who gets it.',
           COALESCE((SELECT public.member_display_name(p.full_name, 'A neighbor') FROM public.profiles p WHERE p.user_id = v_uid), 'A neighbor'), v_title),
    '/declutter/item/' || p_item_id::text, v_uid);
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_request_free(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_request_free(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_question_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item record;
  v_text text;
BEGIN
  IF NEW.removed_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT i.id, i.seller_id, COALESCE(NULLIF(btrim(i.title), ''), 'your item') AS title
      INTO v_item FROM public.declutter_items i WHERE i.id = NEW.item_id;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    -- A block between the two since the question was asked: nobody is told
    -- (lh-authz-rls review 2026-10-28, finding 1).
    IF public.are_users_blocked(NEW.asker_id, v_item.seller_id) THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' THEN
      v_text := btrim(NEW.question);
      -- CHANGED 20261213071506 (DEC-460): the notice carries the question, so it clears once it is answered or removed.
      PERFORM public.declutter_notice_ref(NEW.id);
      PERFORM public.declutter_notify(v_item.seller_id, 'declutter_questions', 'New question',
        'Someone asked about "' || v_item.title || '": "'
          || CASE WHEN char_length(v_text) > 120 THEN left(v_text, 117) || '...' ELSE v_text END || '"',
        '/declutter/item/' || v_item.id::text || '#declutter-questions', NEW.asker_id);
    ELSIF OLD.answered_at IS NULL AND NEW.answered_at IS NOT NULL THEN
      v_text := btrim(COALESCE(NEW.answer, ''));
      PERFORM public.declutter_notify(NEW.asker_id, 'declutter_questions', 'The seller answered',
        'About "' || v_item.title || '": "'
          || CASE WHEN char_length(v_text) > 120 THEN left(v_text, 117) || '...' ELSE v_text END || '"',
        '/declutter/item/' || v_item.id::text || '#declutter-questions', v_item.seller_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_question_notice: question %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_question_notice', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_question_notice() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_question_notice() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_mark_talk_read(p_kind text, p_ref uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_buyer uuid;
  v_seller uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'order' THEN
    SELECT o.buyer_id, o.seller_id INTO v_buyer, v_seller FROM public.declutter_orders o WHERE o.id = p_ref;
    IF v_uid IS DISTINCT FROM v_buyer AND v_uid IS DISTINCT FROM v_seller THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;
    UPDATE public.declutter_order_talks t
       SET buyer_read_at = CASE WHEN v_uid = v_buyer THEN now() ELSE t.buyer_read_at END,
           seller_read_at = CASE WHEN v_uid = v_seller THEN now() ELSE t.seller_read_at END
     WHERE t.order_id = p_ref;
  ELSIF p_kind = 'handover' THEN
    SELECT h.buyer_id, h.seller_id INTO v_buyer, v_seller FROM public.declutter_handover_talks h WHERE h.id = p_ref;
    IF v_uid IS DISTINCT FROM v_buyer AND v_uid IS DISTINCT FROM v_seller THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;
    UPDATE public.declutter_handover_talks h
       SET buyer_read_at = CASE WHEN v_uid = v_buyer THEN now() ELSE h.buyer_read_at END,
           seller_read_at = CASE WHEN v_uid = v_seller THEN now() ELSE h.seller_read_at END
     WHERE h.id = p_ref;
  ELSE
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  -- CHANGED 20261213071506 (DEC-460): reading the chat clears this member's own notices about it ("New message about
  -- your order", "Unread message" and the chat alerts), which carry ?order_talk=<order> or ?talk=<handover chat>.
  UPDATE public.notifications n
     SET read = true
   WHERE n.user_id = v_uid
     AND n.read = false
     AND n.link ~ ('[?&]' || CASE WHEN p_kind = 'order' THEN 'order_talk' ELSE 'talk' END || '=' || p_ref::text || '($|[&#])');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_mark_talk_read(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_mark_talk_read(text, uuid) TO authenticated, service_role;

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
          PERFORM public.declutter_notify(v_line.buyer_id, 'payment', 'Checkout closed',
            format('You didn''t pay for "%s" in time, so it went back up for sale. You were not charged and you get no strike.', v_line.title),
            '/declutter?tab=buying', v_line.seller_id);
          PERFORM public.declutter_notify(v_line.seller_id, 'new_offers', 'Buyer did not check out',
            format('The buyer did not pay for "%s" in time, so it is back up for sale.', v_line.title), '/declutter?tab=selling', v_line.buyer_id);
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
          IF public.feature_enabled_for_user('declutter', v_line.buyer_id) THEN
            -- BUY-1: "in time", since an accepted offer now has 24 hours (a line made before this has 48).
            PERFORM public.declutter_give_strike(v_line.buyer_id, 'buyer', 'missed_checkout', v_line.item_id,
              format('You did not check out "%s" in time.', v_line.title), v_line.id);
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
                            'buyer_out_without_strike', v_buyer_out);  -- CHANGED (DEC-500)
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_deadline_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_deadline_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_handover_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  o public.declutter_orders;
  v_auto integer := 0;
  v_noshow integer := 0;
  v_sd_auto integer := 0;
  v_sd_unbooked integer := 0;
  v_reminders integer := 0;
  v_unanswered integer := 0;
  v_nudged integer := 0;
  v_to_admin integer := 0;
  -- CHANGED (Q1-06, DEC-158): unbooked orders closed because no pickup time was ever open.
  v_no_times integer := 0;
  v_delivery boolean;
  v_closed boolean;
  a record;
  v_rules jsonb := public.declutter_seller_delivery_rules();
  v_h integer;
BEGIN
  -- Shipping S2: a shipped order is never finished or closed here; it finishes on the USPS
  -- delivered scan + 48 h (S7), and never books a slot (declutter_bookings_not_delivery).
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_bookings b ON b.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover NOT IN ('delivery', 'seller_delivery', 'ship') AND b.slot_start IS NOT NULL AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- CHANGED (review of 7496d29c8b #3): a porch sale waits 24 hours from the later of the pickup time and the photo.
       AND (o2.handover <> 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h
                                               WHERE h.order_id = o2.id AND h.set_out_photo_path IS NOT NULL
                                                 AND h.set_out_at + interval '24 hours' <= now()))
       -- CHANGED (owner 10-30): never while the seller's 24 hours to answer run. A door or meeting-spot sale needs the
       -- seller's "Picked up", 24 hours old (declutter_sale_final's 24 hours follow: paid about 48 hours after it). If
       -- neither side says anything the money is held until someone does: no auto-pay, refund, strike or admin problem.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o2.id AND h.no_show_reported_at IS NOT NULL)
       AND (o2.handover = 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o2.id
                                              AND h.seller_confirmed_at + interval '24 hours' <= now()))
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover NOT IN ('delivery', 'seller_delivery', 'ship')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL
                       AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now())
         AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.no_show_reported_at IS NOT NULL)
         AND (o.handover = 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id
                                               AND h.seller_confirmed_at + interval '24 hours' <= now()))
         -- Porch (owner 2026-10-18): no "Left on porch" photo, no auto-pay.
         AND (o.handover <> 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h
                                                WHERE h.order_id = o.id AND h.set_out_photo_path IS NOT NULL
                                                  AND h.set_out_at + interval '24 hours' <= now())) THEN
        PERFORM public.declutter_complete_handover(o.id, 'auto');
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; it is logged and retried next run.
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      LEFT JOIN public.declutter_bookings b ON b.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover NOT IN ('delivery', 'seller_delivery', 'ship') AND o2.paid_at + interval '7 days' <= now()
       AND (b.order_id IS NULL OR b.slot_start IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover NOT IN ('delivery', 'seller_delivery', 'ship')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
        -- CHANGED (Q1-06, DEC-158): the buyer could only book inside the seller's pickup times. When none was open
        -- between payment and the pickup deadline, the buyer had nothing to book, so it is nobody's fault: no strike
        -- for either side, closed as admin_no_fault, and both are told why.
        IF public.declutter_order_had_open_slot(o.id) THEN
          PERFORM public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',
            'You did not pick up a paid Declutter item within 7 days. The item price was refunded.');
          v_noshow := v_noshow + 1;
        ELSE
          PERFORM public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);
          PERFORM public.declutter_notify(o.buyer_id, 'warning', 'No pickup time was open',
            'None of the seller''s pickup times were open before your pickup deadline, so the order is cancelled. You get no strike.',
            '/declutter?tab=buying', o.seller_id);
          IF o.seller_id IS NOT NULL THEN
            PERFORM public.declutter_notify(o.seller_id, 'warning', 'No pickup time was open',
              'None of your pickup times were open before the buyer''s pickup deadline, so the order is cancelled. Add more pickup times in your selling settings.',
              '/declutter?tab=selling', o.buyer_id);
          END IF;
          v_no_times := v_no_times + 1;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b2) CHANGED (A3-72, lead 11-01 5:34 PM + 9:05 PM): a seller-delivered order whose delivery lost its time
  -- (needs_time: the slot went to another buyer at payment) and still has none at book_by (paid + 7 days) is closed
  -- and the buyer's full payment refunded (reason delivery_never_booked: full_platform_absorbs, no seller debt).
  -- No strike for either side (p_strike_side NULL): neither set a time. An open problem holds it, as in (b).
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'seller_delivery' AND d.status = 'needs_time'
       AND o2.book_by IS NOT NULL AND o2.book_by <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover = 'seller_delivery' AND o.book_by <= now()
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_seller_deliveries d WHERE d.order_id = o.id AND d.status = 'needs_time') THEN
        PERFORM public.declutter_close_paid_order(o.id, 'delivery_never_booked', NULL, NULL, NULL);
        v_sd_unbooked := v_sd_unbooked + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (c) Seller delivery: 24 h after the seller's "Delivered" (a photo, when left at the
  -- door) or "Handed over", unless a problem is open.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id
      JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'seller_delivery' AND d.status = 'booked'
       AND d.delivered_at IS NOT NULL AND (d.handoff = 'hand' OR h.set_out_photo_path IS NOT NULL)
       AND d.delivered_at + make_interval(hours => (v_rules ->> 'auto_confirm_hours')::integer) <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover = 'seller_delivery'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_handovers h JOIN public.declutter_seller_deliveries d ON d.order_id = h.order_id
                      WHERE h.order_id = o.id AND d.delivered_at IS NOT NULL AND (d.handoff = 'hand' OR h.set_out_photo_path IS NOT NULL)
                        AND d.delivered_at + make_interval(hours => (v_rules ->> 'auto_confirm_hours')::integer) <= now()) THEN
        PERFORM public.declutter_complete_handover(o.id, 'auto');
        v_sd_auto := v_sd_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (d) Reminders before a booked delivery (24 h and 1 h, from the rules). One
  -- per run per order: the nearest one due; any earlier one not sent yet is
  -- marked sent too, so a late booking never gets "tomorrow" after "soon".
  FOR r IN
    SELECT d.order_id, d.buyer_id, d.seller_id, d.slot_start, d.dropoff_area, d.reminded_hours
      FROM public.declutter_seller_deliveries d
      JOIN public.declutter_orders o2 ON o2.id = d.order_id
     WHERE d.status = 'booked' AND o2.status = 'paid' AND d.slot_start > now()
       AND d.slot_start <= now() + make_interval(hours => (SELECT max(x::integer) FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x))
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY d.slot_start LIMIT 500
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      -- CHANGED (20261031181404): lock the order first, as every other loop here does. The lock records this order
      -- for the notices below (declutter_notice_about), so "Delivery coming up" names THIS order's item; without it
      -- the setting still held the previous order the sweep locked (another order's item for the same pair, or none).
      -- The booking is re-read under the lock: a reminder another run already sent is not sent twice.
      o := public.declutter_lock_order(r.order_id);
      SELECT d.slot_start, d.reminded_hours INTO r.slot_start, r.reminded_hours
        FROM public.declutter_seller_deliveries d
       WHERE d.order_id = r.order_id AND d.status = 'booked' AND d.slot_start > now();
      IF o.status <> 'paid' OR NOT FOUND THEN
        v_h := NULL;
      ELSE
        SELECT min(x::integer) INTO v_h FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x
         WHERE r.slot_start <= now() + make_interval(hours => x::integer)
           AND NOT x::integer = ANY (r.reminded_hours);
      END IF;
      IF v_h IS NOT NULL THEN
        UPDATE public.declutter_seller_deliveries d
           SET reminded_hours = (SELECT array_agg(DISTINCT y ORDER BY y)
                                   FROM unnest(d.reminded_hours || ARRAY(SELECT x::integer FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x
                                                                         WHERE x::integer >= v_h)) y),
               updated_at = now()
         WHERE d.order_id = r.order_id;
        -- Q2465: strict, so a reminder that cannot be written rolls this block back (the reminded_hours mark with it)
        -- and the next run retries it.
        PERFORM public.declutter_notify_strict(r.seller_id, 'payment', 'Delivery coming up',
          format('You deliver to %s on %s.', r.dropoff_area, public.declutter_delivery_when(r.slot_start)),
          '/declutter?tab=selling', r.buyer_id);
        PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Delivery coming up',
          format('The seller delivers on %s.', public.declutter_delivery_when(r.slot_start)),
          '/declutter?view=cart', r.seller_id);
        v_reminders := v_reminders + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.order_id::text, SQLERRM);
    END;
  END LOOP;
  -- (e) CHANGED (owner 10-30): the buyer's no-show report, 24 hours on with no answer: refund + strike, as the one tap did.
  -- An open problem (the seller's answer, or either side's report) holds it; a problem taken back lets it run again.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND h.no_show_reported_at IS NOT NULL AND h.no_show_answer_by <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.no_show_answer_by <= now()) THEN
        PERFORM public.declutter_close_paid_order(o.id, 'seller_no_show', 'seller', 'seller_no_show',
          CASE WHEN o.handover = 'seller_delivery'
               THEN 'You did not deliver a booked Declutter order. The buyer got everything back, delivery included; the cost of that refund comes out of your next Declutter payout.'
               ELSE 'You did not show up for a booked Declutter pickup. The buyer got everything back; the cost of that refund comes out of your next Declutter payout.' END);
        v_unanswered := v_unanswered + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (f) CHANGED (lead and owner 10-30): a sale whose time has passed with nobody having said anything. The money stays
  -- held. Both are nudged 24 hours after the time, then weekly; at 60 days it goes to admin to decide, and no money moves.
  FOR r IN
    SELECT o2.id, o2.buyer_id, o2.seller_id, o2.handover, h.held_nudged_at,
           COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) AS held_from
      FROM public.declutter_orders o2
      LEFT JOIN public.declutter_bookings b ON b.order_id = o2.id AND o2.handover IN ('pickup_home', 'meetup', 'porch')
      LEFT JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id AND o2.handover = 'seller_delivery'
                                                     AND d.status = 'booked' AND d.delivered_at IS NULL
      LEFT JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover IN ('pickup_home', 'meetup', 'porch', 'seller_delivery')
       AND COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) + interval '24 hours' <= now()
       AND h.seller_confirmed_at IS NULL AND h.no_show_reported_at IS NULL AND h.set_out_at IS NULL
       AND (h.held_nudged_at IS NULL OR h.held_nudged_at + interval '7 days' <= now()
            OR COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) + interval '60 days' <= now())
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Owner rule: test data never reaches a member or admin.
       AND o2.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o2.buyer_id, o2.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o2.buyer_id, o2.seller_id) AND pr.is_seed)
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      CONTINUE WHEN o.status <> 'paid';
      v_delivery := r.handover = 'seller_delivery';
      IF r.held_from + interval '60 days' <= now() THEN
        -- Once: if an admin's problem was ever opened here, someone has already looked.
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.reporter_side = 'system');
        INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
        VALUES (o.id, NULL, 'system', 'other',
                'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.',
                '{}');
        PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.',
          '/declutter?tab=buying', o.seller_id);
        PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.',
          '/declutter?tab=selling', o.buyer_id);
        -- A cron has no caller for the gate to read, so test data is skipped here too (20261030150104's rule).
        IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter sale held 60 days',
              'Nobody has confirmed a paid handover for 60 days. The money is held until you decide it.', '/admin?view=declutter');
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.declutter_handovers SET held_nudged_at = now() WHERE order_id = o.id;
        IF NOT FOUND THEN
          INSERT INTO public.declutter_handovers (order_id, code, held_nudged_at)
          VALUES (o.id, public.declutter_new_handover_code(), now());
        END IF;
        v_closed := public.declutter_held_address_closed(o.id);
        -- The member's own Pickups switch: off means none of this.
        IF NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.buyer_id AND np.declutter_pickups IS FALSE) THEN
          PERFORM public.declutter_pickup_remind(o.buyer_id,
            CASE WHEN v_delivery THEN 'Did your delivery come?' ELSE 'Did you get your item?' END,
            'If you have it, tap "I got it" in Buying. If not, report it there.'
              || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' Your money stays held until one of you says.' END
              || CASE WHEN v_closed THEN ' The pickup address has closed, so ask the seller in your messages.' ELSE '' END,
            '/declutter?tab=buying', o.seller_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.seller_id AND np.declutter_pickups IS FALSE) THEN
          PERFORM public.declutter_pickup_remind(o.seller_id,
            CASE WHEN v_delivery THEN 'Did you make this delivery?' ELSE 'Did the buyer get this item?' END,
            CASE WHEN v_delivery THEN 'If you delivered it, mark it delivered in Selling.'
                 WHEN r.handover = 'porch' THEN 'If it''s out, post the porch photo in Selling.'
                 ELSE 'If they have it, tap "Picked up" in Selling.' END
              || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' You aren''t paid until one of you says.' END,
            '/declutter?tab=selling', o.buyer_id);
        END IF;
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('auto_paid', v_auto, 'not_picked_up', v_noshow,
                            'delivery_auto_paid', v_sd_auto, 'delivery_reminders', v_reminders,
                            'no_show_unanswered', v_unanswered, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin,
                            -- CHANGED (Q1-06, DEC-158)
                            'no_open_times', v_no_times,
                            'delivery_never_booked', v_sd_unbooked);
END;
$function$
;
REVOKE ALL ON FUNCTION public.declutter_handover_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_handover_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_price_nudge_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_cents integer;
  v_claimed uuid;
  v_told integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  FOR r IN
    SELECT i.id, i.seller_id, i.title, i.current_price_cents, p.floor_price_cents
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.status = 'live'
       AND i.current_price_cents > 0
       AND NOT COALESCE(i.is_seed, false)
       -- Owner rule: test stuff never shows. A test account's or a seed profile's listing is never nudged.
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = i.seller_id)
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = i.seller_id AND pr.is_seed)
       AND i.live_at IS NOT NULL
       -- CHANGED 20261211003000 (DEC-350): days paused (Pause or away) do not count.
       AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= now()
       AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
       AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = i.id AND o.status = 'accepted')
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                        WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid'))
       -- CHANGED 20261209190000 (DEC-354): a listing in a running shop sale cannot have its price changed (Change price
       -- refuses "End your sale to change prices"), so it is never told to drop it.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_price_nudges n
                        WHERE n.item_id = i.id AND n.notified_at > now() - interval '14 days')
       AND public.feature_enabled_for_user('declutter', i.seller_id)
       AND NOT public.declutter_member_out(i.seller_id)
     ORDER BY i.id
     LIMIT 500
  LOOP
    BEGIN
      v_cents := public.declutter_price_nudge_cents(r.current_price_cents, r.floor_price_cents);
      CONTINUE WHEN v_cents IS NULL;
      -- Claim first: a listing another run told in the last 14 days is never told twice.
      v_claimed := NULL;
      INSERT INTO public.declutter_price_nudges AS n (item_id, notified_at) VALUES (r.id, now())
        ON CONFLICT (item_id) DO UPDATE SET notified_at = now()
        WHERE n.notified_at <= now() - interval '14 days'
        RETURNING n.item_id INTO v_claimed;
      CONTINUE WHEN v_claimed IS NULL;
      -- CHANGED (Q4-64 DEC-347): one summary per seller per run; a single listing keeps its manage=<id>&drop=1 link.
      PERFORM public.declutter_notify_rollup(r.seller_id, 'declutter_listings',
        -- CHANGED 20261213071506 (DEC-479): a short title that fits a lock screen; the item's name moves to the message.
        'Drop the price?',
        format('"%s" hasn''t sold yet. Try $%s, about 15%% less. Nothing changes until you save it.', r.title, v_cents / 100),
        '/declutter?tab=selling&manage=' || r.id::text || '&drop=1',
        'Listings that haven''t sold',
        '%s of your listings haven''t sold in 2 weeks. Open Selling to drop a price. Nothing changes until you save it.',
        r.seller_id, '%hasn''t sold yet. Drop the price?');
      v_told := v_told + 1;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_price_nudge_sweep', r.id::text,
        format('price nudge for listing %s failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  RETURN jsonb_build_object('told', v_told, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_price_nudge_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_price_nudge_sweep() TO service_role;
