-- FTU-1174: when the seller says no to a refund, the buyer's notice said "report a problem within 24 hours and our
-- team decides", but the button on the order reads "Ask us to decide" (drf.askUs, DeclutterRefundAskUs). The notice
-- now names that button. declutter_answer_refund is restated VERBATIM from
-- 20261109224952_notices_card_fee_and_our_team.sql (its newest definition); the only change is that sentence.
-- Notices already sent keep their words (noticeEs.ts translates both).
-- MONEY: none (no amount, state or refund path changes). AUTHZ: none (grants restated as they were).
-- REPLAY-SAFE: CREATE OR REPLACE of the same signature; REVOKE/GRANT are idempotent.

CREATE OR REPLACE FUNCTION public.declutter_answer_refund(p_request_id uuid, p_answer text, p_offer_cents integer,
                                                         p_note text DEFAULT NULL, p_photo_paths text[] DEFAULT '{}')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  r public.declutter_refund_requests;
  v_out jsonb;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_path text;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_answer IS NULL OR p_answer NOT IN ('full', 'part', 'decline') THEN
    RAISE EXCEPTION 'invalid_answer' USING ERRCODE = '22023';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_refund_requests x WHERE x.id = p_request_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Lock order: the order (and its items) first, then the request, as every other path.
  o := public.declutter_lock_order(v_order);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'seller' THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status <> 'open' THEN
    RAISE EXCEPTION 'refund_already_answered' USING ERRCODE = '55000';
  END IF;
  IF now() >= r.answer_by THEN
    RAISE EXCEPTION 'refund_answer_late' USING ERRCODE = '55000',
      HINT = 'The 24 hours to answer are over, so our team decides this one.';
  END IF;
  -- CHANGED (A3-74): the seller's side on "I don't agree" and on a part offer: an optional note (up to 1,000
  -- characters) and up to 3 photos, only from the seller's own problem folder for this order and already uploaded (the
  -- rule of declutter_problem_add_side, 20261029225634). Stored on the request; when it reaches Louisiana Helpr it
  -- becomes the seller's side of the problem (declutter_refund_seller_side_to_problem). "Refund in full" takes none.
  IF p_answer IN ('part', 'decline') THEN
    IF char_length(COALESCE(v_note, '')) > 1000 THEN
      RAISE EXCEPTION 'note_too_long' USING ERRCODE = '22023', HINT = 'Keep it to 1,000 characters.';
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
    UPDATE public.declutter_refund_requests
       SET seller_note = v_note, seller_photo_paths = COALESCE(p_photo_paths, '{}'),
           seller_side_at = CASE WHEN v_note IS NOT NULL OR cardinality(COALESCE(p_photo_paths, '{}')) > 0 THEN now() END
     WHERE id = r.id;
  END IF;
  IF p_answer = 'full' THEN
    -- #3558 answer 2: nothing is refunded yet. The refund is sent when the seller confirms the item is back
    -- (declutter_refund_item_returned); the payout stays held (declutter_sale_final reads 'returning').
    PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
    IF NOT public.declutter_payout_unsent(o.id) THEN
      RAISE EXCEPTION 'payout_already_sent' USING ERRCODE = '55000',
        HINT = 'The seller was already paid for this sale. Louisiana Helpr settles it by hand.';
    END IF;
    -- CHANGED (BUY-25, owner 10-30): the buyer never got it, so there is nothing to bring back: refunded now, with the
    -- payout taken to nothing. Lead 10-30: reason seller_no_show, so fee policy full_seller_pays_fee: the buyer gets
    -- everything back, and the seller owes the card fee (declutter_record_refund's debt row, out of their next payout).
    -- A delivery fee that already paid a Helpr for the trip stays with the Helpr, as on every refund (B69).
    IF r.reason = 'not_received' THEN
      v_out := public.declutter_refund_after_handover(o.id, 'seller_no_show', NULL);
      UPDATE public.declutter_refund_requests
         SET status = 'agreed', refund_id = (v_out->>'refund_id')::uuid, settled_at = now()
       WHERE id = r.id;
      RETURN v_out || jsonb_build_object('result', 'refunded');
    END IF;
    UPDATE public.declutter_refund_requests
       SET status = 'returning', return_agreed_at = now(), return_by = now() + interval '72 hours'
     WHERE id = r.id;
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'The seller agreed to a full refund',
      format('Give the item back to the seller; message the seller from your order. Your refund of $%s is sent as soon as the seller confirms they have it back.',
             to_char(public.declutter_full_refund_cents(o.id) / 100.0, 'FM999990.00')),
      '/declutter?view=buying', v_uid);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Full refund agreed',
      'When the buyer gives the item back, tap "I got it back" and the refund is sent. If you don''t confirm within 3 days, our team decides.',
      '/declutter?view=selling', o.buyer_id);
    RETURN jsonb_build_object('result', 'returning', 'full_refund_cents', public.declutter_full_refund_cents(o.id));
  ELSIF p_answer = 'part' THEN
    IF o.tax_cents <> 0 THEN
      RAISE EXCEPTION 'part_refund_unavailable' USING ERRCODE = '55000';
    END IF;
    IF p_offer_cents IS NULL OR p_offer_cents <= 0 OR p_offer_cents >= o.items_cents THEN
      RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023',
        HINT = 'Offer an amount above $0 and below the item price. To give it all back, choose Refund in full.';
    END IF;
    UPDATE public.declutter_refund_requests
       SET status = 'offered', offer_cents = p_offer_cents, offered_at = now(), offer_answer_by = now() + interval '24 hours'
     WHERE id = r.id;
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'The seller offered a part refund',
      format('The seller offered $%s back. Take it, or ask our team to decide, within 24 hours. If you don''t answer, our team decides.',
             to_char(p_offer_cents / 100.0, 'FM999990.00')),
      '/declutter?view=cart', v_uid);
    RETURN jsonb_build_object('result', 'offered', 'offer_cents', p_offer_cents);
  END IF;
  UPDATE public.declutter_refund_requests SET status = 'declined', declined_at = now() WHERE id = r.id;
  PERFORM public.declutter_notify(o.buyer_id, 'warning', 'The seller said no',
    'The seller didn''t agree to a refund. If you still think something is wrong, tap Ask us to decide on your order within 24 hours.',
    '/declutter?view=cart', v_uid);
  RETURN jsonb_build_object('result', 'declined');
END;
$function$
;

REVOKE ALL ON FUNCTION public.declutter_answer_refund(uuid, text, integer, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_answer_refund(uuid, text, integer, text, text[]) TO authenticated, service_role;
