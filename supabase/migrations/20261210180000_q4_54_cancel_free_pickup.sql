-- DEC-383 (fix queue 12-03, packet Q4-54; Declutter small call S3: "Either side can call off a booked free pickup,
-- with no strike"). Since 11-01 the giver's pick books the time at once, so a free claim is an order with
-- paid_with = 'free' and status 'paid'. declutter_seller_cancel_sale refuses any paid line (sale_already_paid) and the
-- picked asker had no way out at all: the only exit was a no-show, which is a strike and a 30-day pause.
--
-- declutter_cancel_free_pickup(p_order_id, p_back_up) lets the buyer (the picked asker) or the seller (the giver) of a
-- booked free pickup call it off before the pickup time comes:
--   * only a free order (paid_with = 'free'), still 'paid', with no handover and no no-show report on it; anyone else's
--     order, or no such order, is item_not_found (never says it exists);
--   * once the pickup time has come (a booked time has started, or a porch day is today or past), it is refused
--     (free_pickup_time_came): from then on a missed pickup is a no-show, under its own rules;
--   * it closes through declutter_close_paid_order with NO strike side, so no strike and no pause:
--       the asker cancels  -> 'buyer_cancelled'  (the item goes back up, as the close does);
--       the giver cancels  -> 'seller_backed_out' (the close takes the item down); with p_back_up the giver puts it back
--                             up (live) at once, or leaves it down ("It's gone"); a banned giver's stays down;
--   * the close sends both sides "Free pickup cancelled ... Nothing was charged." (unchanged here).
-- The not_picked asks: declutter_free_asks_reopen_on_back_up fired only on reserved -> live, and a booked free item goes
-- sold -> live (asker cancels, or a missed pickup) or withdrawn -> live (the giver puts it back up). The trigger now fires
-- on all three, so the others who asked can be picked again. The trigger function itself is unchanged
-- (20261031211922).

CREATE OR REPLACE FUNCTION public.declutter_cancel_free_pickup(p_order_id uuid, p_back_up boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  h public.declutter_handovers;
  bk public.declutter_bookings;
  v_side text;
  v_back_up boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id FOR UPDATE;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL OR o.paid_with IS DISTINCT FROM 'free' THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  IF h.confirmed_at IS NOT NULL OR h.picked_up_at IS NOT NULL THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF h.no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_waiting' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO bk FROM public.declutter_bookings WHERE order_id = o.id;
  IF (bk.slot_start IS NOT NULL AND bk.slot_start <= now())
     OR (bk.pickup_day IS NOT NULL AND bk.pickup_day <= (now() AT TIME ZONE 'America/Chicago')::date) THEN
    RAISE EXCEPTION 'free_pickup_time_came' USING ERRCODE = '55000';
  END IF;
  -- No strike side: nobody gets a strike or a pause for calling off a free pickup ahead of time.
  PERFORM public.declutter_close_paid_order(o.id,
    CASE WHEN v_side = 'seller' THEN 'seller_backed_out' ELSE 'buyer_cancelled' END, NULL, NULL, NULL);
  -- Ban gate: a banned member may still call a pickup off (it only frees the other side), but a banned giver cannot put
  -- the item back up, as in every other path that sets a listing live.
  v_back_up := COALESCE(p_back_up, true) AND NOT public.is_caller_banned();
  IF v_side = 'seller' AND v_back_up THEN
    UPDATE public.declutter_items i SET status = 'live', updated_at = now()
     FROM public.declutter_cart_items c
     WHERE c.order_id = o.id AND i.id = c.item_id AND i.status = 'withdrawn';
  END IF;
  RETURN jsonb_build_object('result', 'cancelled', 'side', v_side,
    'back_up', v_side = 'buyer' OR v_back_up);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_cancel_free_pickup(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_cancel_free_pickup(uuid, boolean) TO authenticated, service_role;

-- The others who asked come back when the item does: from reserved (the pick lapsed), sold (a booked free pickup was
-- cancelled by the asker or missed) or withdrawn (the giver cancelled and put it back up).
DROP TRIGGER IF EXISTS declutter_free_asks_reopen_on_back_up ON public.declutter_items;
CREATE TRIGGER declutter_free_asks_reopen_on_back_up
  AFTER UPDATE OF status ON public.declutter_items
  FOR EACH ROW
  WHEN (OLD.status IN ('reserved', 'sold', 'withdrawn') AND NEW.status = 'live' AND NEW.current_price_cents = 0)
  EXECUTE FUNCTION public.declutter_free_asks_reopen_on_back_up();
