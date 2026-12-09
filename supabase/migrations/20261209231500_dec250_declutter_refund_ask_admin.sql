-- DEC-250 (deep audit 12-03, fix queue Q4-63): after the seller says no to a refund, the buyer's only way to ask
-- Louisiana Helpr to look was the generic Report a problem form. Its reasons have no "I didn't get it", and the
-- buyer had to type the note again and add the photos again, while the "offered" state sends the request to us in
-- one tap (declutter_answer_refund_offer -> declutter_refund_request_to_admin, which carries the request's reason,
-- words and photos). This is the same one tap for a declined request, with an optional note from the buyer.
--
-- Rules (the same as declutter_report_problem in the handed-over stage, so nothing new opens):
--   * only the buyer of the order (anyone else: refund_not_found, the same 404 as the offer answer);
--   * only a request the seller said no to and Louisiana Helpr has not decided (problem_id IS NULL);
--   * only while declutter_problem_window_open (24 hours after the handover, or after the seller's no; the payout
--     is unsent and the sale not decided);
--   * not when a problem is already open on the sale, and not after the buyer took back their own report (B100).
-- The note is optional (up to 200 characters, the note_too_long words) and goes to us with the request's own words.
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
  PERFORM public.declutter_refund_request_to_admin(r.id,
    'the seller said no and the buyer asked Louisiana Helpr to decide'
      || CASE WHEN v_note IS NOT NULL THEN '. The buyer adds: ' || v_note ELSE '' END);
  RETURN jsonb_build_object('result', 'to_admin');
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_refund_ask_admin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_refund_ask_admin(uuid, text) TO authenticated, service_role;
