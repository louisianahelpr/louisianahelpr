-- V-622 (owner, 2026-12-22): "a Declutter buyer whose item is not as described gets everything back and the seller
-- covers it". The seller agreeing to a full refund and taking the item back used to send refund_request_full, which
-- keeps the card cost from the buyer. For the reason not_as_described it now sends not_as_described: the buyer gets all
-- they paid and the seller owes the card cost (one debt row per refund, out of their next sale's payout, and they are
-- told). Damaged and never-got-it are unchanged, and so is a return our team decided.
-- Layers: both functions are restated from their newest definitions (declutter_full_refund_cents 20261209171446,
-- declutter_refund_item_returned 20261215195408) with one change each. Same signatures, so older apps keep working.
-- Replay-safe: CREATE OR REPLACE and grants only.

CREATE OR REPLACE FUNCTION public.declutter_full_refund_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- CHANGED (DEC-234): exactly what declutter_refund_after_handover('refund_request_full') sends. It passes
  -- declutter_card_fee_left(card fee, total, delivery kept) to declutter_record_refund's keep_card_fee arm, which caps
  -- the fee at the card part (none on a gift-only order), shares it with the one-time setup fee when the charge carried
  -- it, and always sends at least 1 cent. The whole card fee on the whole total was taken off before, so the form, the
  -- seller's "Refund in full" and the confirm said less than was sent on Helpr-delivery and gift orders.
  SELECT CASE WHEN y.paid <= 0 THEN 0
              -- CHANGED (V-622, owner 2026-12-22): an item that is not as described gives everything back, exactly what
              -- declutter_refund_after_handover('not_as_described') sends; the seller owes the card cost instead.
              WHEN EXISTS (SELECT 1 FROM public.declutter_refund_requests q
                            WHERE q.order_id = p_order_id
                              AND COALESCE(q.admin_refund_reason, q.reason) = 'not_as_described'
                              -- A sale already refunded for another reason keeps reading as before: the old rule's
                              -- refund_request_full, or our team's own decision (admin_no_fault, admin_buyer_fault), which
                              -- is not always written on the request. Reviews, sold counts and on-time counts compare the
                              -- sent refund with this amount, so asking for more would count a refunded sale as a sold one.
                              AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds f
                                               WHERE f.order_id = p_order_id AND f.reason <> 'not_as_described')) THEN y.paid
              ELSE y.paid - least(y.fee, y.paid - 1) END
    FROM (SELECT x.paid,
                 CASE WHEN x.setup > 0 AND x.total > 0 AND x.setup_state IN ('claimed', 'refund_due', 'refunded')
                      THEN round(x.fee0::numeric * x.total / (x.total + x.setup))::integer
                      ELSE x.fee0 END AS fee
            FROM (SELECT w.paid, w.total, w.setup, w.setup_state,
                         CASE WHEN w.paid - w.gift <= 0 THEN 0
                              ELSE least(w.paid - w.gift, greatest(0, COALESCE(w.fee_left, public.declutter_card_fee_estimate(w.paid - w.gift)))) END AS fee0
                    FROM (SELECT o.total_cents - public.declutter_delivery_reserved_cents(o.id) AS paid,
                                 o.total_cents AS total,
                                 COALESCE(o.setup_fee_cents, 0) AS setup,
                                 o.setup_fee_state AS setup_state,
                                 public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id)) AS fee_left,
                                 least(greatest(0, o.total_cents - public.declutter_delivery_reserved_cents(o.id)),
                                       greatest(0, COALESCE(public.declutter_order_gift_net_cents(o.id), 0))) AS gift
                            FROM public.declutter_orders o WHERE o.id = p_order_id) w) x) y;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_full_refund_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_full_refund_cents(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_refund_item_returned(p_request_id uuid, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  r public.declutter_refund_requests;
  v_out jsonb;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_refund_requests x WHERE x.id = p_request_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'seller' THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status <> 'returning' THEN
    RAISE EXCEPTION 'refund_already_answered' USING ERRCODE = '55000';
  END IF;
  -- The optional photo: the seller's own, in the order's return folder, from the camera now.
  p_photo_path := NULLIF(btrim(p_photo_path), '');
  IF p_photo_path IS NOT NULL THEN
    IF NOT public.declutter_return_photo_ok(o.id, v_uid, p_photo_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
    IF NOT public.handover_photo_is_fresh('declutter-handover', p_photo_path) THEN
      RAISE EXCEPTION 'photo_too_old' USING ERRCODE = '22023',
        HINT = 'Take a new photo now: a handover photo must be taken in the last 10 minutes.';
    END IF;
  END IF;
  -- No deadline on the seller's own confirmation: until the sweep hands it to an admin (status changes), the
  -- seller may still say the item is back, and the buyer is refunded.
  -- CHANGED (DEC-238): the item is marked back first, so the refund's notices say so; a return our team decided
  -- (admin_refund_reason) refunds under that decision's reason (its fault decides the card fee), not as the seller's own.
  UPDATE public.declutter_refund_requests SET returned_at = now(), returned_photo_path = p_photo_path WHERE id = r.id;
  -- CHANGED (V-622, owner 2026-12-22): an item that is not as described gives the buyer everything back and the seller
  -- covers the card cost (declutter_record_refund: full_seller_pays_fee). Every other reason is as before.
  v_out := public.declutter_refund_after_handover(o.id, COALESCE(r.admin_refund_reason,
    CASE WHEN r.reason = 'not_as_described' THEN 'not_as_described' ELSE 'refund_request_full' END), NULL);
  UPDATE public.declutter_refund_requests
     SET status = 'agreed', refund_id = (v_out->>'refund_id')::uuid, settled_at = now()
   WHERE id = r.id;
  RETURN v_out || jsonb_build_object('result', 'refunded');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_refund_item_returned(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_refund_item_returned(uuid, text) TO authenticated, service_role;
