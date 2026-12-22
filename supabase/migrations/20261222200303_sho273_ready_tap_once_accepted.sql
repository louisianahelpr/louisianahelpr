-- SHO-273. Owner 2026-12-22 (docs/OWNER-DECISIONS.md, SHOPS MONEY): "Mark ready" shows once an order is accepted and
-- tells the buyer it ends free cancelling.
--   1. The day-before gate on the ready tap goes (20261216191700). The buyer keeps every hour the item page promised:
--      shop_order_free_cancel_until already holds a from_day_before order's free cancel to the day before its ready date,
--      however early the tap is. A preorder keeps its own 14-day guard.
--   2. The buyer's ready notice says what the tap did to their free cancel, with the moment it ends.
DROP TRIGGER IF EXISTS trg_shop_handovers_ready_day_before_guard ON public.shop_handovers;
DROP FUNCTION IF EXISTS public.shop_handovers_ready_day_before_guard();

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shops_mark_ready(p_order_id uuid, p_photo_path text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_was_ready timestamptz;
  v_free_before timestamptz;
  v_free_after timestamptz;
  v_cancel text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet. Mark the order ready once it is.';
  END IF;
  IF p_photo_path IS NULL AND o.handover_mode = 'in_person' THEN
    NULL;  -- in person: the photo is optional
  ELSIF p_photo_path IS NULL
     OR split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
     OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'shops'
     OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'handover'
     OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
     OR split_part(p_photo_path, '/', 5) = ''
     OR split_part(p_photo_path, '/', 6) <> ''
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'Take a photo of the order first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  SELECT h.ready_at INTO v_was_ready FROM public.shop_handovers h WHERE h.order_id = o.id;
  v_free_before := public.shop_order_free_cancel_until(o.id);
  -- A retake replaces the photo but keeps the first ready time (the clock never moves later) and tells nobody again.
  INSERT INTO public.shop_handovers (order_id, ready_photo_path, ready_at) VALUES (o.id, p_photo_path, now())
  ON CONFLICT (order_id) DO UPDATE
    SET ready_photo_path = COALESCE(EXCLUDED.ready_photo_path, public.shop_handovers.ready_photo_path),
        ready_at = COALESCE(public.shop_handovers.ready_at, EXCLUDED.ready_at)
   WHERE public.shop_handovers.confirmed_at IS NULL;
  IF v_was_ready IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
  END IF;
  -- CHANGED (SHO-273): the notice says what the tap did to the buyer's free cancel. A preorder is free to cancel until it
  -- is marked ready, whatever its date, so for a preorder the tap always ends it.
  v_free_after := public.shop_order_free_cancel_until(o.id);
  v_cancel := CASE
    WHEN o.preorder_item_id IS NOT NULL THEN ' You can no longer cancel for free.'
    WHEN v_free_after > now() THEN format(' You can still cancel for free until %s.',
      to_char(v_free_after AT TIME ZONE 'America/Chicago', 'FMDay, FMMonth FMDD at FMHH12:MI AM'))
    WHEN v_free_before > now() THEN ' You can no longer cancel for free.'
    ELSE '' END;
  -- H5 review note: the ready notice says the buyer's 48 hours. Left out, they run from the later of this photo and
  -- the start of the ready date (shop_handover_sweep (a)), so the notice names that exact moment, Louisiana time.
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your order is ready',
    -- CHANGED (SHO-489): starts with the shop's name and quotes the item.
    public.shop_order_shop_words(o.id) || ': ' || CASE WHEN o.handover_mode = 'porch'
      THEN format('Your order of %s for %s is left out for you. Tap "I got it" when you have it. If it isn''t there, tap "I didn''t get it" by %s; after that the shop is paid.',
                  public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'),
                  to_char((greatest(now(), (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours') AT TIME ZONE 'America/Chicago',
                          'FMDay, FMMonth FMDD at FMHH12:MI AM'))
      -- S017 (Shops audit 11-12): a service, a shop delivery or a Helpr delivery is not "ready to pick up at the shop".
      WHEN public.shop_order_is_service(o.id) THEN format('The shop is ready for your order of %s for %s. Once the work is done, tap "It''s done". Once the shop marks it done, you have 48 hours to tap "Something''s wrong" if it isn''t; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'shop_delivers' THEN format('Your order of %s for %s is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to tap "I didn''t get it" if you don''t have it; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN format('Your order of %s for %s is ready, and a Helpr will deliver it.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      ELSE format('Your order of %s for %s is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to tap "I didn''t get it" if you don''t have it; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
    END || v_cancel,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_ready(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_ready(uuid, text) TO authenticated, service_role;
