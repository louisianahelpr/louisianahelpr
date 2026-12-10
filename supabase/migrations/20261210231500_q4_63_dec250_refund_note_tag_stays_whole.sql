-- DEC-250 review (fix queue Q4-63): the buyer's "[Refund request: <why>]" tag on a problem note must stay whole, so the
-- app can split it off the buyer's quoted words (DeclutterProblemSides.splitRefundNote, /\[Refund request: ([^\]]*)\]/).
--   * declutter_refund_ask_admin: a ']' in the buyer's added note ended the tag early and the rest showed inside the
--     quote. The note's ']' becomes ')' before it goes into the tag. Otherwise the newest definition
--     (20261209231500_dec250_declutter_refund_ask_admin) is restated unchanged.
--   * declutter_refund_request_to_admin: left(note || tag, 1000) cut the closing bracket off when the request's own
--     words were long (they can be 1,000 characters). Now the request's words are shortened to leave room and the tag
--     is always whole; the problem note still fits its 1,000-character limit.
--     Otherwise the newest definition (20261103173728) is restated unchanged.
CREATE OR REPLACE FUNCTION public.declutter_refund_request_to_admin(p_request_id uuid, p_why text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.declutter_refund_requests;
  o public.declutter_orders;
  v_problem uuid;
  a record;
  -- The tag is said whole: the request's words give way to it (Q4-63 review).
  v_tag text := E'\n\n[Refund request: ' || left(COALESCE(p_why, ''), 900) || ']';
BEGIN
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = r.order_id;
  SELECT x.id INTO v_problem FROM public.declutter_problems x WHERE x.order_id = r.order_id AND x.status = 'open';
  IF v_problem IS NULL THEN
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
    VALUES (r.order_id, o.buyer_id, 'buyer', r.reason,
            btrim(left(btrim(r.note), 1000 - char_length(v_tag))) || v_tag, COALESCE(r.photo_paths, '{}'))
    RETURNING id INTO v_problem;
    -- Test stuff never reaches an admin (owner 2026-10-30): no alert when either
    -- side is a test account. This can run with no signed-in member, so the
    -- notification gate's auth.uid() rule cannot stand in for it.
    IF NOT (public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
      FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
        PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter refund to decide',
          'A buyer asked for a refund after the handover and the two sides did not agree. The seller''s payout is held until you decide.', '/admin');
      END LOOP;
    END IF;
  ELSE
    -- D2-3: joining a problem already open: the request's photos are added to it (the problem holds up to 6).
    UPDATE public.declutter_problems x
       SET photo_paths = (SELECT COALESCE(array_agg(u.p ORDER BY u.n), '{}') FROM (
             SELECT q.p, min(q.n) AS n FROM unnest(x.photo_paths || COALESCE(r.photo_paths, '{}')) WITH ORDINALITY AS q(p, n)
              GROUP BY q.p ORDER BY min(q.n) LIMIT 6) u)
     WHERE x.id = v_problem AND cardinality(COALESCE(r.photo_paths, '{}')) > 0;
  END IF;
  UPDATE public.declutter_refund_requests SET status = 'to_admin', problem_id = v_problem WHERE id = r.id;
  PERFORM public.declutter_notify(o.buyer_id, 'warning', 'Louisiana Helpr will decide',
    'Your refund request goes to Louisiana Helpr. We look at both sides and decide. The seller isn''t paid until then.',
    '/declutter?view=cart', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Louisiana Helpr will decide',
    'The buyer''s refund request goes to Louisiana Helpr. We look at both sides and decide. Your payout waits until then.',
    '/declutter?view=selling', o.buyer_id);
  RETURN v_problem;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_refund_request_to_admin(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refund_request_to_admin(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_refund_ask_admin(p_request_id uuid, p_note text DEFAULT NULL)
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
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_refund_requests x WHERE x.id = p_request_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'buyer' THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status <> 'declined' OR r.problem_id IS NOT NULL THEN
    RAISE EXCEPTION 'refund_already_answered' USING ERRCODE = '55000';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'note_too_long' USING ERRCODE = '22023', HINT = 'Keep the note to 200 letters.';
  END IF;
  PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
  IF NOT public.declutter_problem_window_open(o.id) THEN
    RAISE EXCEPTION 'sale_final' USING ERRCODE = '55000', HINT = 'The time to report a problem is over, so this sale is final.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = o.id AND x.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this sale. Our team decides before anyone is paid.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems x
              WHERE x.order_id = o.id AND x.reporter_id = v_uid AND x.status = 'withdrawn') THEN
    RAISE EXCEPTION 'problem_taken_back' USING ERRCODE = '55000',
      HINT = 'You took back your report on this sale, so it can''t be reported again.';
  END IF;
  -- Q4-63 review: a ']' in the note would end the "[Refund request: ...]" tag early, so it is sent as ')'.
  PERFORM public.declutter_refund_request_to_admin(r.id,
    'the seller said no and the buyer asked Louisiana Helpr to decide'
      || CASE WHEN v_note IS NOT NULL THEN '. The buyer adds: ' || replace(v_note, ']', ')') ELSE '' END);
  RETURN jsonb_build_object('result', 'to_admin');
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_refund_ask_admin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_refund_ask_admin(uuid, text) TO authenticated, service_role;
