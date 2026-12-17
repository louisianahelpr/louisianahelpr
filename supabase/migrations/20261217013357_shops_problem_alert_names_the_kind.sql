-- SHO-292 (Shops audit 12-03): every admin alert for a buyer's problem report read "Shops pickup problem reported: A
-- buyer says they did not get a paid Shops order", even for a haircut ("Something's wrong") or a delivery. The alert
-- now names a service, a delivery or a pickup, as the shop's own notice already does.
--   shops_report_not_received RESTATED from 20261209091011_shops_no_report_after_withdraw.sql (the newest CREATE); only
--   the admin alert's title and words change (marked CHANGED).
-- MONEY: none (notice words only). AUTHZ: unchanged (grants restated). REPLAY-SAFE: CREATE OR REPLACE only.

CREATE OR REPLACE FUNCTION public.shops_report_not_received(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what happened, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  -- Open: a charged order not handed over yet, from its ready date (or the
  -- shop's ready tap). Once the buyer said "I got it" or the clock finished it,
  -- the order is final.
  IF (o.status = 'accepted' AND o.captured_at IS NOT NULL
      AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL)) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'Only a paid order that is due and not picked up can be reported here.';
  END IF;
  -- NEW (SHO-255 review): a report the buyer took back is not sent again. A pickup or delivery is finished by the
  -- withdraw (shops_confirm_pickup), so this only matters for a download, which the withdraw leaves open for its sweep.
  IF h.problem_withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'withdrawn_report' USING ERRCODE = '55000',
      HINT = 'You took this report back, so it can''t be sent again. To tell us more, contact support.';
  END IF;
  -- NEW (S018): the photo, when given, is the caller's own uploaded problem photo for THIS order (exactly
  -- <buyer>/shops/problem/<order>/<file>, the shop-handover bucket).
  IF p_photo_path IS NOT NULL AND NOT (array_length(string_to_array(p_photo_path, '/'), 1) = 5
       AND split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'shops'
       AND split_part(p_photo_path, '/', 3) = 'problem'
       AND split_part(p_photo_path, '/', 4) = o.id::text
       AND split_part(p_photo_path, '/', 5) <> ''
       AND char_length(p_photo_path) <= 300
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'That photo didn''t finish uploading. Try again.';
  END IF;
  -- The photo goes on the row only when this report opens the problem (an open problem keeps its own note and photo).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path) VALUES (o.id, now(), v_note, p_photo_path)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  -- S017 (Shops audit 11-12): a service has no pickup, and a delivery is not picked up.
  PERFORM public.declutter_notify(o.seller_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Problem reported'
         WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Delivery problem reported'
         ELSE 'Pickup problem reported' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      format('The buyer says something is wrong with the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The buyer says they did not get the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/dashboard', o.buyer_id);
  -- Every admin is told (as Declutter's problem reports, 20261017055502): the money waits for them.
  -- NEW (S048): test data never reaches one (owner rule), the same explicit skip as the download alert (20261108185110).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      -- CHANGED (SHO-292): the alert names what went wrong: a service, a delivery or a pickup (it said pickup for all).
      PERFORM public.declutter_notify(a.user_id, 'warning',
        CASE WHEN public.shop_order_is_service(o.id) THEN 'Shops service problem reported'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Shops delivery problem reported'
             ELSE 'Shops pickup problem reported' END,
        CASE WHEN public.shop_order_is_service(o.id)
               THEN 'A buyer says something is wrong with a paid Shops service. The shop''s payout is held until you decide it.'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers')
               THEN 'A buyer says they did not get a paid Shops delivery. The shop''s payout is held until you decide it.'
             ELSE 'A buyer says they did not get a paid Shops order. The shop''s payout is held until you decide it.' END,
        '/admin?view=shops');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_report_not_received(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_not_received(uuid, text, text) TO authenticated, service_role;
