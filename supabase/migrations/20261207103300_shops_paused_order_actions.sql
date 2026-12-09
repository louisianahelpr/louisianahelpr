-- SHO-004 review 2 (fix queue 12-03, packet Q1-04): more order actions a paused shop or buyer still needs.
-- 20261207102228 let the buyer and the shop of an open order read the work address and the Helpr task while Shops
-- is off. Three more order calls those same paused screens make still ran a bare require_feature('shops'):
--   - shop_report_helpr_no_show (20261106211136): the paused dashboard shows "Helpr didn't come", and the tap said
--     "Shops isn't open for your account yet." while the delivery money waited;
--   - shops_report_digital_problem (20261206165330): a paused buyer could not report a broken download they paid for
--     (the only refund path for a download);
--   - shops_my_order_buyer_names (20261106170629): the paused dashboard lost every buyer's name.
-- Each is restated verbatim from its newest CREATE except that bare require_feature: it now runs only when Shops is
-- off for the caller AND the caller is not a party to an open order:
--   - no-show: the shop (seller) of THIS order, held or accepted (the call itself needs accepted);
--   - digital report: the buyer of THIS order, accepted, paid, inside the 72-hour report window;
--   - buyer names: a shop with at least one held or accepted order (the same test ShopsGate uses to let the
--     dashboard in, fetchHasOpenShopOrder); the names are still only of the caller's own orders.
-- A stranger, a closed order and a signed-out caller still get feature_disabled while Shops is off, and every check
-- after it (sign-in, banned, party, status, window, one report, block) is unchanged.
-- AUTHZ: lh-authz-rls. MONEY: no money moves here (the no-show report sets the same hold as before).
-- Replay-safe: CREATE OR REPLACE only; grants restated.
-- Proof: src/test/pglite/shopsPausedOrderActions.pglite.mjs (applied 3x; NEW_MIGRATION=skip red).

-- RESTATED from 20261106211136_shops_report_helpr_no_show.sql (newest CREATE), paused-order carve-out added.
CREATE OR REPLACE FUNCTION public.shop_report_helpr_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  t public.helpr_tasks;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-004: Shops off still lets the shop of an open order say its Helpr didn't come, so the money is not stuck.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id AND so.seller_id = v_uid
          AND so.status IN ('held', 'accepted')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL OR o.fulfillment IS DISTINCT FROM 'helpr_delivers'
     OR o.helpr_unfilled_at IS NOT NULL THEN
    RAISE EXCEPTION 'not_a_helpr_delivery' USING ERRCODE = '55000';
  END IF;
  SELECT x.* INTO t FROM public.helpr_tasks x
   WHERE x.source_kind = 'shop_delivery' AND x.source_id = o.id FOR UPDATE;
  IF t.id IS NULL THEN
    RAISE EXCEPTION 'not_a_helpr_delivery' USING ERRCODE = '55000';
  END IF;
  -- A second tap answers the same.
  IF t.seller_no_show_reported_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'helpr_told', 'answer_by', t.seller_no_show_answer_by);
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  IF t.status <> 'accepted' OR t.helpr_id IS NULL OR t.pickup_slot_start IS NULL THEN
    RAISE EXCEPTION 'no_helpr_booked' USING ERRCODE = '55000',
      HINT = 'No Helpr is booked for this pickup now.';
  END IF;
  -- The shop already tapped "Handed over" to this Helpr, so the Helpr came.
  IF t.handed_over_at IS NOT NULL AND t.handed_over_to IS NOT DISTINCT FROM t.helpr_id THEN
    RAISE EXCEPTION 'already_handed_over' USING ERRCODE = '55000',
      HINT = 'You said you handed it over to this Helpr. If something is wrong, report a problem.';
  END IF;
  IF now() < t.pickup_slot_start + interval '15 minutes' THEN
    RAISE EXCEPTION 'too_early' USING ERRCODE = '55000', HINT = 'Wait 15 minutes after the pickup time.';
  END IF;
  UPDATE public.helpr_tasks
     SET seller_no_show_reported_at = now(), seller_no_show_answer_by = now() + interval '24 hours', updated_at = now()
   WHERE id = t.id
  RETURNING * INTO t;
  PERFORM public.helpr_task_log(t.id, 'seller_no_show_report', v_uid, 'the shop says the Helpr did not come');
  PERFORM public.declutter_notify(t.helpr_id, 'declutter_pickups', 'The shop says you didn''t come',
    format('About "%s". Answer within 24 hours in Deliver, with a photo if you have one. If you don''t, you get a strike and the delivery goes to another Helpr.',
           t.title),
    '/declutter?tab=deliver', o.seller_id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'The shop says the Helpr didn''t come',
    'About your order. Your money stays held while the Helpr answers. We''ll tell you what happens next.',
    '/shops/orders', NULL);
  RETURN jsonb_build_object('result', 'helpr_told', 'answer_by', t.seller_no_show_answer_by);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_report_helpr_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_report_helpr_no_show(uuid) TO authenticated, service_role;

-- RESTATED from 20261206165330_shops_digital_report_once.sql (newest CREATE), paused-order carve-out added.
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
        'A buyer says a paid Shops download is broken or not as described. The shop''s payout is held until you decide it.', '/admin');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_report_digital_problem(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_digital_problem(uuid, text, text) TO authenticated, service_role;

-- RESTATED from 20261106170629_shops_order_buyer_names.sql (newest CREATE), paused-order carve-out added.
CREATE OR REPLACE FUNCTION public.shops_my_order_buyer_names(p_order_ids uuid[])
RETURNS TABLE (order_id uuid, first_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  -- SHO-004: Shops off still gives a shop with an open order its buyers' first names (the paused dashboard).
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE v_uid IS NOT NULL AND so.seller_id = v_uid
          AND so.status IN ('held', 'accepted')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_order_ids IS NULL OR cardinality(p_order_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_order_ids) > 100 THEN
    RAISE EXCEPTION 'too_many_orders' USING ERRCODE = '22023', HINT = 'Ask for at most 100 orders at a time.';
  END IF;
  RETURN QUERY
    SELECT o.id,
           COALESCE(NULLIF(split_part(btrim(COALESCE(p.full_name, '')), ' ', 1), ''), 'A shopper')
      FROM public.shop_orders o
      LEFT JOIN public.profiles p ON p.user_id = o.buyer_id
     WHERE o.id = ANY (p_order_ids)
       AND o.seller_id = v_uid
       AND o.buyer_id IS NOT NULL
       AND NOT COALESCE(public.are_users_blocked(v_uid, o.buyer_id), true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_order_buyer_names(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_order_buyer_names(uuid[]) TO authenticated, service_role;
