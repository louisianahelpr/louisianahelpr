-- Fix queue 12-03 Q1-24, SHO-354: "Report a problem" on a paid download could be sent again and again.
--
-- The buyer's card kept showing "Report a problem with the file" after a report, and shops_report_digital_problem
-- (newest: 20261112073633_shops_audit_highs.sql) answered 'reported' every time: the upsert kept the first problem
-- (COALESCE) but every call notified the shop ("Problem reported with a download") and every admin ("Shops download
-- problem reported") again. The owner is an admin, so each extra tap rang her bell.
--
-- Fix: the function is RESTATED from 20261112073633 with one new step. When the order's shop_handovers row already
-- has problem_at, it raises 'already_reported' (HINT "You already reported this. Louisiana Helpr is looking at it.")
-- before any write or notice. The order row is locked FOR UPDATE first, so two taps at once still notify once.
-- Everything else (gates, words, notices, the test-party rule) is unchanged. The card now reads the handover row
-- and hides the link once a report is in (src/components/shops/ShopDigitalOrder.tsx).
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a function whose tables exist since 20261108185110; grants restated.
-- Proof: src/test/pglite/shopsDigitalReportOnce.pglite.mjs (applied 3x; RED with NEW_MIGRATION=skip).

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
  PERFORM public.require_feature('shops');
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
        'A buyer says a paid Shops download is broken or not as described. The shop''s payout is held until you decide it.', '/admin');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_report_digital_problem(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_digital_problem(uuid, text, text) TO authenticated, service_role;
