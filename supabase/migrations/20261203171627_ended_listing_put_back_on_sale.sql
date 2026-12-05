-- AN ENDED LISTING NO HAUL-AWAY HOLDS CAN BE PUT BACK ON SALE (fix queue 12-03, DEC-518 review follow-up).
--
-- What was broken: linking a haul-away moves a live listing to 'ended'. Undo, refund and the sweep put it back only
-- when it has 1-12 photos (20261203155736). Items already stranded by the old 3-12 rule, and any 0-photo item, stayed
-- 'ended' with no way back: declutter_relist_listing took only 'paused', declutter_reopen_listing only 'withdrawn',
-- and Selling and the item page gave an ended row no action. The 0-photo notice says the item "stays off sale until it
-- has a photo", yet nothing let the seller add one.
--
-- The fix:
--   1. declutter_relist_listing (newest 20261103085435) verbatim, plus one case: an 'ended' listing that no
--      declutter_haul_aways row holds, and that did not come down after its fourth round (relist_count >= 3 with
--      listed_until past: the owner's four-round rule, declutter_listing_rounds_sweep, stays as it is). With 1-12
--      photos (publish's rule) it goes back live, after the same pickup-time check a paused one gets. With no photo it
--      goes back to her draft and the app opens the sell form, where she adds one and posts it through the normal
--      publish path. It returns 'live' or 'draft'.
--   2. declutter_my_ended_put_back(): the seller's own ended listings that (1) would take, with their photo count, so
--      Selling and the item page show "Put back on sale" only where it works. A read of her own rows.
--
-- Replay-safe: CREATE OR REPLACE of the same signature; the new function is CREATE OR REPLACE too. Grants restated as
-- 20261103085435 left them; the new read: authenticated and service_role, never anon.

CREATE OR REPLACE FUNCTION public.declutter_relist_listing(p_item_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_photos integer;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (DEC-518 review): an ended listing no haul-away holds, and not ended by the four-round rule, comes back too.
  IF v_item.status = 'ended' THEN
    IF EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id)
       OR (v_item.relist_count >= 3 AND v_item.listed_until IS NOT NULL AND v_item.listed_until <= now()) THEN
      RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) INTO v_photos FROM public.declutter_item_photos ph WHERE ph.item_id = p_item_id;
    IF v_photos = 0 THEN
      -- No photo: back to her draft; the sell form adds one and posts it through declutter_publish_item.
      UPDATE public.declutter_items SET status = 'draft', updated_at = now() WHERE id = p_item_id;
      RETURN 'draft';
    END IF;
  ELSIF v_item.status <> 'paused' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- Publish's own checks (authz review 7): a pickup time on file. (No payout
  -- setup: owner 2026-10-27, list first, set up at first sale.)
  IF NOT EXISTS (SELECT 1 FROM public.declutter_pickup_windows w WHERE w.seller_id = v_uid) THEN
    RAISE EXCEPTION 'pickup_windows_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = p_item_id;
  RETURN 'live';
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_relist_listing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_relist_listing(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_my_ended_put_back()
RETURNS TABLE (item_id uuid, photo_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT i.id, (SELECT count(*)::integer FROM public.declutter_item_photos ph WHERE ph.item_id = i.id)
    FROM public.declutter_items i
   WHERE i.seller_id = (SELECT auth.uid()) AND i.status = 'ended'
     AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = i.id)
     AND NOT (i.relist_count >= 3 AND i.listed_until IS NOT NULL AND i.listed_until <= now())
   ORDER BY i.updated_at DESC
   LIMIT 200;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_ended_put_back() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_ended_put_back() TO authenticated, service_role;
