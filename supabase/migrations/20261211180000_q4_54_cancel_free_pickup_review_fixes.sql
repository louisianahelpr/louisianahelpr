-- DEC-383 review fixes (packet Q4-54). Restates declutter_cancel_free_pickup (20261210180000) with four changes:
--   * an open problem report on the order refuses the cancel (problem_open), like the sibling RPCs, so the admin can
--     still decide it (the refund and pay-the-seller decisions both need the order to stay 'paid');
--   * a banned or suspended caller is refused (account_restricted), and a giver who is out of Declutter
--     (declutter_seller_out) cannot put the item back up;
--   * an accepted trade (a cart line with source 'swap') is not a free pickup and is refused (item_not_found);
--   * the order is locked through declutter_lock_order (items first, then the order) so a cancel running beside a
--     booking, a no-show report or a problem report cannot deadlock.
-- The reopen trigger from 20261210180000 is restated unchanged at the end, so this file holds the newest definition of both.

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
  v_back boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Items first, then the order (same lock order as every other Declutter order RPC); item_not_found if missing.
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL OR o.paid_with IS DISTINCT FROM 'free' THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  -- An accepted trade is two $0 orders that also say paid_with = 'free'; it has its own way out.
  IF EXISTS (SELECT 1 FROM public.declutter_cart_items c WHERE c.order_id = o.id AND c.source = 'swap') THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A report is open: the admin decides it first, and the order has to stay paid for that.
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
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
  v_back := v_side = 'buyer' OR (COALESCE(p_back_up, true) AND NOT public.declutter_seller_out(o.seller_id));
  IF v_side = 'seller' AND v_back THEN
    UPDATE public.declutter_items i SET status = 'live', updated_at = now()
     FROM public.declutter_cart_items c
     WHERE c.order_id = o.id AND i.id = c.item_id AND i.status = 'withdrawn';
  END IF;
  RETURN jsonb_build_object('result', 'cancelled', 'side', v_side,
    'back_up', v_back);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_cancel_free_pickup(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_cancel_free_pickup(uuid, boolean) TO authenticated, service_role;

-- The others who asked come back when the item does (restated unchanged).
DROP TRIGGER IF EXISTS declutter_free_asks_reopen_on_back_up ON public.declutter_items;
CREATE TRIGGER declutter_free_asks_reopen_on_back_up
  AFTER UPDATE OF status ON public.declutter_items
  FOR EACH ROW
  WHEN (OLD.status IN ('reserved', 'sold', 'withdrawn') AND NEW.status = 'live' AND NEW.current_price_cents = 0)
  EXECUTE FUNCTION public.declutter_free_asks_reopen_on_back_up();
