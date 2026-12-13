-- DEC-065 (Declutter deep audit 12-03): the item page drew "Seller delivers" with no price or range. Helpr delivery
-- shows its price by size, but the seller's own rate and range (declutter_seller_delivery) first showed at checkout,
-- and the only buyer read of it (declutter_seller_delivery_offer) needs lines in the cart.
--
-- declutter_item_seller_delivery_terms(p_item_id): the seller's public delivery terms for one listing a viewer may
-- open: rate (0 = free), range in miles, and the "free on orders of $X or more" amount. Never an address, a schedule
-- or a slot. Zero rows unless the listing is live or reserved, has the seller_delivery way ticked, and the seller's
-- delivery is on. A guest reads it while Declutter and seller delivery are open to everyone; a member while both
-- switches are on for them, never for a blocked pair or a seller who is out. Test (is_seed) listings follow the
-- discovery rule the member item reads use.
CREATE OR REPLACE FUNCTION public.declutter_item_seller_delivery_terms(p_item_id uuid)
RETURNS TABLE (rate_cents integer, radius_miles integer, free_over_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_seed boolean;
BEGIN
  IF p_item_id IS NULL THEN
    RETURN;
  END IF;
  IF v_uid IS NULL THEN
    IF NOT public.declutter_open_to_guests()
       OR NOT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = 'declutter_seller_delivery' AND s.audience = 'everyone') THEN
      RETURN;
    END IF;
  ELSIF NOT public.feature_enabled_for('declutter') OR NOT public.feature_enabled_for('declutter_seller_delivery') THEN
    RETURN;
  END IF;

  SELECT i.seller_id, i.is_seed INTO v_seller, v_seed
    FROM public.declutter_items i
   WHERE i.id = p_item_id
     AND i.status IN ('live', 'reserved')
     AND NOT i.seller_hidden
     AND 'seller_delivery' = ANY (COALESCE(i.handovers, '{}'::text[]));
  IF v_seller IS NULL OR public.declutter_seller_out(v_seller) THEN
    RETURN;
  END IF;
  IF v_uid IS NULL THEN
    IF v_seed THEN
      RETURN;
    END IF;
  ELSIF v_uid <> v_seller AND (public.are_users_blocked(v_uid, v_seller)
        OR (v_seed IS TRUE AND public.seed_hidden_in_discovery())) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT d.rate_cents, d.radius_miles, d.free_over_cents
      FROM public.declutter_seller_delivery d
     WHERE d.seller_id = v_seller AND d.enabled;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_item_seller_delivery_terms(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_item_seller_delivery_terms(uuid) TO anon, authenticated, service_role;
