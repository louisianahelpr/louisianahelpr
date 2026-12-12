-- Fix queue 1203, packet Q5-39 review, DEC-514: the order chat says whether the order is still booked.
-- A closed chat used to read "your pickup still goes ahead" whenever open_until was NULL. NULL also means a HANDED-OVER
-- order with an open problem or refund request (declutter_order_talk_until answers infinity), and an order whose buyer
-- or seller account is gone. declutter_order_talk_view now also says 'handed_over' (the order is past paid) and
-- 'both_here' (neither account is gone), so the screen shows the "still goes ahead" line only for a paid order with
-- both people on it. Restated from 20261112060000; only those two keys are new. No new function, no new error.
-- REPLAY-SAFE: CREATE OR REPLACE with the same signature, grants restated.
CREATE OR REPLACE FUNCTION public.declutter_order_talk_view(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_until timestamptz;
  v_messages jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF NOT FOUND OR v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_until := public.declutter_order_talk_until(o.id);
  IF v_until IS NULL THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_side = v_side, 'body', m.body, 'created_at', m.created_at,
                            -- CHANGED 20261112060000 (F389): the photo, none of the other side's once names are hidden.
                            'photo_path', CASE WHEN m.sender_side <> v_side AND public.declutter_names_hidden(o.buyer_id, o.seller_id)
                                               THEN NULL ELSE m.photo_path END,
                            'photo_hidden', m.photo_path IS NOT NULL AND m.sender_side <> v_side
                                            AND public.declutter_names_hidden(o.buyer_id, o.seller_id))
                            ORDER BY m.created_at, m.id), '[]'::jsonb)
    INTO v_messages
    FROM public.declutter_order_talk_messages m
    JOIN public.declutter_order_talks t ON t.id = m.talk_id
   WHERE t.order_id = o.id;
  RETURN jsonb_build_object(
    'order_id', o.id,
    'side', v_side,
    'open', v_until > now() AND o.buyer_id IS NOT NULL AND o.seller_id IS NOT NULL
            AND NOT public.are_users_blocked(o.buyer_id, o.seller_id),
    'open_until', CASE WHEN v_until = 'infinity'::timestamptz THEN NULL ELSE v_until END,
    -- CHANGED 20261212020000 (DEC-514): what the screen needs to word a closed chat truthfully.
    'handed_over', o.status IS DISTINCT FROM 'paid',
    'both_here', o.buyer_id IS NOT NULL AND o.seller_id IS NOT NULL,
    'messages', v_messages);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_order_talk_view(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_talk_view(p_order_id uuid) TO authenticated, service_role;
