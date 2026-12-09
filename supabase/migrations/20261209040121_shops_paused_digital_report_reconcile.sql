-- Reconcile (out-of-order restatement): 20261207103300_shops_paused_order_actions gave shops_report_digital_problem
-- its SHO-004 paused carve-out (a paused buyer can still report a paid download inside 72 hours), and the newer
-- 20261208005306_shops_admin_queue_links_refunds_files restated the same function for its admin link (SHO-449).
-- This restates the UNION of both, from the newest CREATE (20261208005306), so prod and a fresh replay end on the
-- same body (scripts/check-out-of-order-restatements.mjs). Grants restated.

CREATE OR REPLACE FUNCTION public.shops_report_digital_problem(p_order_id uuid, p_reason text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
  v_label text;
BEGIN
  -- SHO-004: Shops off still lets the buyer report a paid download inside its 72-hour window (a refund path).
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id AND v_uid IS NOT NULL AND so.buyer_id = v_uid
          AND so.status = 'accepted' AND so.captured_at IS NOT NULL
          AND so.captured_at + interval '72 hours' > now()) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_label := CASE p_reason WHEN 'broken' THEN 'The file is broken or will not open'
                           WHEN 'not_as_described' THEN 'The file is not what the listing described' END;
  IF v_label IS NULL THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what is wrong, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR NOT o.is_digital THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL OR o.captured_at + interval '72 hours' <= now() THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'A problem with a download can be reported in the 72 hours after you buy it. After that, contact support.';
  END IF;
  -- SHO-354: one report per order. The order row lock above serializes two taps; a second report notifies nobody.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_reported' USING ERRCODE = '55000',
      HINT = 'You already reported this. Louisiana Helpr is looking at it.';
  END IF;
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES (o.id, now(), v_label || ': ' || v_note)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Problem reported with a download',
    v_label || '. Louisiana Helpr will look at it before anyone is paid. To tell our team your side, contact Louisiana Helpr support.',
    '/shops/dashboard', o.buyer_id);
  -- Every admin is told; test data never reaches one (owner rule).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops download problem reported',
        'A buyer says a paid Shops download is broken or not as described. The shop''s payout is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_report_digital_problem(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_digital_problem(uuid, text, text) TO authenticated, service_role;
