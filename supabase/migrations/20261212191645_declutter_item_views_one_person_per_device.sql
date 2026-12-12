-- DEC-033 (Declutter deep audit 12-03, fix round 2 12-12): unique views counted one person twice (a guest view, then
-- the same person signed in) and counted the seller's own signed-out look. declutter_record_item_view restated from
-- 20261105163501_declutter_item_views.sql with one change: a member's call carries the device id, and guest rows from
-- that device on this item and on the member's own items are removed. Grants restated as before.
-- Proof: src/test/pglite/declutterItemViewsOnePerson.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).
CREATE OR REPLACE FUNCTION public.declutter_record_item_view(p_item_id uuid, p_device_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
BEGIN
  IF p_item_id IS NULL OR (v_uid IS NULL AND p_device_id IS NULL) THEN
    RETURN;
  END IF;
  IF v_uid IS NULL THEN
    IF NOT public.declutter_open_to_guests() THEN RETURN; END IF;
  ELSIF NOT public.feature_enabled_for('declutter') THEN
    RETURN;
  END IF;

  SELECT i.seller_id INTO v_seller
    FROM public.declutter_items i
   WHERE i.id = p_item_id
     AND i.status IN ('live', 'reserved')
     AND i.is_seed IS NOT TRUE
     AND i.seller_hidden IS NOT TRUE;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_uid IS NOT NULL THEN
    -- DEC-033 (new): a member now sends the device id too. A guest view from this device of this item
    -- is the same person, so it goes; so do guest views from this device of the member's OWN items (the seller looking
    -- while signed out). Only deletes; the device id is never stored on a member row.
    IF p_device_id IS NOT NULL THEN
      DELETE FROM public.declutter_item_views v
       USING public.declutter_items i
       WHERE v.device_id = p_device_id AND v.viewer_id IS NULL AND i.id = v.item_id
         AND (i.id = p_item_id OR i.seller_id = v_uid);
    END IF;
    IF v_uid = v_seller
       OR COALESCE(public.has_role(v_uid, 'admin'::public.app_role), false)
       OR public.is_test_member(v_uid) THEN
      RETURN;
    END IF;
    INSERT INTO public.declutter_item_views (item_id, viewer_id)
    VALUES (p_item_id, v_uid)
    ON CONFLICT (item_id, viewer_id) WHERE viewer_id IS NOT NULL DO NOTHING;
  ELSE
    -- The guest cap (lh-authz-rls review): a device id is the caller's own choice, so at most 30 NEW guest views per
    -- item per hour count; a script sending random ids cannot push a count up without limit.
    IF (SELECT count(*) FROM public.declutter_item_views v
         WHERE v.item_id = p_item_id AND v.device_id IS NOT NULL AND v.created_at > now() - interval '1 hour') >= 30 THEN
      RETURN;
    END IF;
    INSERT INTO public.declutter_item_views (item_id, device_id)
    VALUES (p_item_id, p_device_id)
    ON CONFLICT (item_id, device_id) WHERE device_id IS NOT NULL DO NOTHING;
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_record_item_view(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_record_item_view(uuid, uuid) TO anon, authenticated, service_role;
