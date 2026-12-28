-- SSH-08 (audit 2026-12-27): from January 1, food from a home kitchen could be added to an order and filled in as normal,
-- and the buyer was refused only after tapping Send (cottage_year_unconfirmed, cottage_limit_reached). The item list
-- never said it. Now each home-food item says orders_closed, read from the very functions shops_request_order refuses by,
-- so the page shows "Not taking home-food orders right now" in place of Add to order.
-- The January pause and the yearly limit themselves do not change. Replay-safe.
-- Proof: src/test/pglite/shopsAudit1227.pglite.mjs (SSH-08).

-- Restated from 20261221210850_sho047_shop_owner_id_stays_private.sql.
CREATE OR REPLACE FUNCTION public.shops_shop_items(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_mine boolean;
  v_owner uuid;
  v_food_closed boolean := false;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- NEW (SHO-159): a member and a shop owner who blocked each other (either way) read each other's shop as not found,
  -- as Declutter does (declutter_set_watch). The owner never blocks themselves, so their own shop is unchanged.
  IF COALESCE(public.are_users_blocked(v_uid, (SELECT s.owner_id FROM public.shops s WHERE s.id = p_shop_id)), false) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_mine := EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid);
  -- NEW (SSH-08): asked once for the whole shop, and only when it lists home food.
  IF EXISTS (SELECT 1 FROM public.shop_items i WHERE i.shop_id = p_shop_id AND i.kind = 'home_food' AND i.status = 'live') THEN
    SELECT s.owner_id INTO v_owner FROM public.shops s WHERE s.id = p_shop_id;
    v_food_closed := NOT public.shop_cottage_confirmed(v_owner) OR public.shop_cottage_cap_reached(v_owner);
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id,
             'kind', i.kind,
             'subtype', i.subtype,
             'status', CASE WHEN v_mine THEN i.status ELSE 'live' END,
             'title', i.title,
             'description', i.description,
             'price_cents', i.price_cents,
             'lead_time_days', i.lead_time_days,
             'stock_count', i.stock_count,
             'home_kitchen', i.kind = 'home_food',
             -- NEW (SSH-08): no order for it would be taken right now (the January pause or the yearly limit).
             'orders_closed', i.kind = 'home_food' AND i.status = 'live' AND v_food_closed,
             -- CHANGED (SHO-353): done at the buyer's place, for any service (was carpet or furniture cleaning only).
             'at_buyer', i.at_buyer AND i.kind = 'service',
             'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                          -- CHANGED (SHO-047): the path (it starts with the owner's user id) only to the owner.
                                          || CASE WHEN v_mine THEN jsonb_build_object('storage_path', ph.storage_path)
                                                  ELSE jsonb_build_object('photo_ref', public.shops_item_photo_ref(ph.id)) END
                                          ORDER BY ph.position)
                                   FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
           ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
      FROM public.shop_items i
     WHERE i.shop_id = p_shop_id
       AND (CASE WHEN v_mine THEN i.status <> 'withdrawn'
                 -- D12: a shop that turned selling off shows visitors no items.
                 ELSE i.status = 'live' AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.offers_selling) END)), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_shop_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_items(uuid) TO authenticated, service_role;
