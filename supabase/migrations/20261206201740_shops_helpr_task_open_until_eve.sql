-- SHO-256 (fix queue 1203, Q2-05): a Helpr delivery task stays open until the eve of the order's ready date, not 48
-- hours after the shop accepts. A slot can only start from the ready date's 8 AM (shop_delivery_slot_ok), so an
-- order accepted 8 days ahead closed 'unfilled' 6 days before any Helpr could deliver it, and the buyer was told to
-- pick it up instead. open_until is now least(latest pickup, greatest(now() + 48 h, the day before the ready date at
-- 8 PM Louisiana time)): an order ready within two days keeps its 48 hours, as before.
--
-- Restates 20261106194913's shop_delivery_open_task verbatim but for that one argument. Same signature, same grants
-- (service_role only). REPLAY-SAFETY: CREATE OR REPLACE; grants restated after it.

CREATE OR REPLACE FUNCTION public.shop_delivery_open_task(p_order_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  s public.shops;
  a public.shop_pickup_addresses;
  d public.shop_order_delivery_addresses;
  v_latest timestamptz;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.fulfillment <> 'helpr_delivers' OR o.captured_at IS NULL OR o.status <> 'accepted' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO s FROM public.shops WHERE id = o.shop_id;
  SELECT * INTO a FROM public.shop_pickup_addresses WHERE shop_id = o.shop_id;
  SELECT * INTO d FROM public.shop_order_delivery_addresses WHERE order_id = o.id;
  IF a.lat IS NULL OR d.order_id IS NULL THEN
    RAISE EXCEPTION 'helpr_delivery_addresses_missing' USING ERRCODE = '55000';
  END IF;
  v_latest := ((o.ready_date + 3)::timestamp + interval '20 hours') AT TIME ZONE 'America/Chicago';
  RETURN public.helpr_task_create('shop_delivery', o.id, 'small', left('Order from ' || COALESCE(s.name, 'a shop'), 300),
    COALESCE(a.city, 'Louisiana'),
    concat_ws(', ', a.line1, a.line2, a.city, 'LA ' || a.postal_code), a.lat, a.lng,
    COALESCE(d.city, 'Louisiana'),
    concat_ws(', ', d.line1, d.line2, d.city, 'LA ' || d.postal_code), d.lat, d.lng,
    o.delivery_miles::integer, o.delivery_cents, o.buyer_id, o.seller_id,
    least(v_latest, greatest(now() + interval '48 hours',
                             ((o.ready_date - 1)::timestamp + interval '20 hours') AT TIME ZONE 'America/Chicago')),
    v_latest, o.is_seed);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_open_task(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_open_task(uuid) TO service_role;
