-- PR #5251 CI (DB Smoke, Q1284): declutter_cancel_saver_offer(uuid, integer) (20261211050000, Q4-112 DEC-089) is a
-- client-callable SECURITY DEFINER whose body named the caller only through declutter_assert_member's return value, so
-- the definer inventory (scripts/ci/definer-exec-inventory.sql) read it as never reading the caller.
-- It must only ever end the CALLER's own offers to savers on the CALLER's own listing, so both ownership filters now
-- compare against auth.uid() directly: the item lock (i.seller_id = auth.uid()) and the offers it ends
-- (f.seller_id = auth.uid()). declutter_assert_member(true) still runs first (refuses no caller, banned, strikes,
-- under 18) and must name the same member; anything else raises not_authenticated.
-- Otherwise restated VERBATIM from 20261211050000. MONEY: none moves. REPLAY-SAFE: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/cancelSaverOfferScopedToCaller.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_cancel_saver_offer(p_item_id uuid, p_amount_cents integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_title text;
  v_n integer := 0;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  -- CHANGED (PR #5251 Q1284): the caller, read here, is the only seller this may act for.
  IF v_uid IS NULL OR v_uid IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_item_id IS NULL OR p_amount_cents IS NULL THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;
  -- Lock the item first (lock order item -> offer), as declutter_respond_offer does.
  SELECT i.title INTO v_title FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.seller_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'PT404';
  END IF;
  FOR r IN
    UPDATE public.declutter_offers f SET status = 'withdrawn', closed_at = now(), updated_at = now()
     WHERE f.item_id = p_item_id AND f.seller_id = auth.uid() AND f.status = 'open' AND f.awaiting = 'buyer'
       AND f.saver_offer_id IS NOT NULL AND f.counter_count = 0 AND f.amount_cents = p_amount_cents
    RETURNING f.id, f.buyer_id
  LOOP
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'seller', 'withdraw');
    PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Offer withdrawn',
      format('The seller took back their $%s price on "%s". Nothing was charged.',
             to_char((p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)) / 100.0, 'FM999990.00'), v_title),
      '/declutter/item/' || p_item_id::text, v_uid);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_cancel_saver_offer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_cancel_saver_offer(uuid, integer) TO authenticated, service_role;
