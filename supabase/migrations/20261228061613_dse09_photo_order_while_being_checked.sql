-- DSE-09: a seller can pick the cover and the order of the photos of a listing that is already up (Edit listing). Adding a
-- photo sends the listing through the quick automatic check first, so its new order is saved while it is 'pending_review'.
-- Restated from 20261213071322_declutter_set_photo_order.sql; the status list is the only change. Safe to apply again.
CREATE OR REPLACE FUNCTION public.declutter_set_photo_order(p_item_id uuid, p_photo_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_status text;
  v_have int;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  v_uid := (SELECT auth.uid());

  SELECT i.status INTO v_status
    FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.seller_id = v_uid
   FOR UPDATE;
  -- CHANGED (DSE-09): and while its new photos are being checked.
  IF NOT FOUND OR v_status NOT IN ('draft', 'live', 'pending_review') THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;

  SELECT count(*) INTO v_have FROM public.declutter_item_photos ph WHERE ph.item_id = p_item_id;
  -- Exactly this item's photos, each once: never a partial list, a repeat, or another item's photo.
  IF p_photo_ids IS NULL
     OR cardinality(p_photo_ids) <> v_have
     OR (SELECT count(DISTINCT x) FROM unnest(p_photo_ids) x) <> v_have
     OR EXISTS (SELECT 1 FROM unnest(p_photo_ids) x
                 WHERE NOT EXISTS (SELECT 1 FROM public.declutter_item_photos ph WHERE ph.id = x AND ph.item_id = p_item_id))
  THEN
    RAISE EXCEPTION 'photos_changed' USING ERRCODE = '22023', HINT = 'The photos changed. Refresh and try again.';
  END IF;

  SET CONSTRAINTS public.declutter_item_photos_position_key DEFERRED;
  UPDATE public.declutter_item_photos ph
     SET position = (o.ord - 1)::smallint
    FROM unnest(p_photo_ids) WITH ORDINALITY AS o(id, ord)
   WHERE ph.id = o.id AND ph.item_id = p_item_id AND ph.position <> (o.ord - 1);
  SET CONSTRAINTS public.declutter_item_photos_position_key IMMEDIATE;

  UPDATE public.declutter_items SET updated_at = now() WHERE id = p_item_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_set_photo_order(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_set_photo_order(uuid, uuid[]) TO authenticated, service_role;
