-- SHO-120: "Take down" destroyed the item. shops_withdraw_item (20261103083559) deleted every photo row, the owner's list
-- hid it for good, and nothing could bring it back, so a seasonal item had to be rebuilt from nothing.
--
-- CHANGED shops_withdraw_item: a LISTED item keeps its photos (and its options and preorder setup, which were never
--   deleted) and returns no photo paths, so the client removes no files. A draft is still deleted. An item that was never
--   on the shop (waiting for a review, or not approved) still loses its photos: the owner chose Delete.
-- NEW shops_my_taken_down_items: the owner's taken-down items that still have their photos (one taken down before this,
--   or deleted, has none and stays out).
-- NEW shops_relist_item: withdrawn -> draft, with the owner's statements and any admin approval cleared, so the normal
--   Publish (photos, statements, word check, photo check, the 30-day hold after a rejection) decides again.
-- NEW shops_item_open_orders: how many of the owner's open orders name the item, for the take-down question.
--
-- Replay-safe: CREATE OR REPLACE, REVOKE and GRANT only.

CREATE OR REPLACE FUNCTION public.shops_withdraw_item(p_item_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.shop_items%ROWTYPE;
  v_paths text[];
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id AND owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status = 'withdrawn' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (SHO-120): a listed item comes off the shop whole, so it can be listed again.
  IF v_item.status = 'live' THEN
    UPDATE public.shop_items SET status = 'withdrawn', live_at = NULL, updated_at = now() WHERE id = p_item_id;
    RETURN ARRAY[]::text[];
  END IF;
  SELECT COALESCE(array_agg(storage_path ORDER BY position), ARRAY[]::text[]) INTO v_paths
    FROM public.shop_item_photos WHERE item_id = p_item_id;
  IF v_item.status = 'draft' THEN
    DELETE FROM public.shop_items WHERE id = p_item_id;
  ELSE
    DELETE FROM public.shop_item_photos WHERE item_id = p_item_id;
    UPDATE public.shop_items SET status = 'withdrawn', live_at = NULL, updated_at = now() WHERE id = p_item_id;
  END IF;
  RETURN v_paths;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_withdraw_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_withdraw_item(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_my_taken_down_items()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id,
             'title', i.title,
             'cover_path', (SELECT ph.storage_path FROM public.shop_item_photos ph
                             WHERE ph.item_id = i.id ORDER BY ph.position LIMIT 1))
           ORDER BY i.updated_at DESC, i.id)
      FROM public.shop_items i
     WHERE i.owner_id = v_uid
       AND i.status = 'withdrawn'
       AND EXISTS (SELECT 1 FROM public.shop_item_photos ph WHERE ph.item_id = i.id)), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_taken_down_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_taken_down_items() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_relist_item(p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  -- A second tap, or another tab: already back. Not an error.
  IF v_item.status = 'draft' THEN
    RETURN;
  END IF;
  IF v_item.status <> 'withdrawn'
     OR NOT EXISTS (SELECT 1 FROM public.shop_item_photos ph WHERE ph.item_id = p_item_id) THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  -- The owner confirms the statements again, and Publish decides again. The photo check's verdict stays: it read these
  -- same photos (a photo change voids it), and clearing a flag here would let a flagged item skip its review.
  DELETE FROM public.shop_item_attestations WHERE item_id = p_item_id;
  UPDATE public.shop_items
     SET status = 'draft', live_at = NULL, submitted_at = NULL, admin_approved_at = NULL, updated_at = now()
   WHERE id = p_item_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_relist_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_relist_item(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_item_open_orders(p_item_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- Someone else's item counts nothing, the same answer as an item with no orders.
  RETURN (SELECT count(DISTINCT o.id)::integer
            FROM public.shop_orders o
            JOIN public.shop_order_lines l ON l.order_id = o.id
           WHERE l.item_id = p_item_id
             AND o.seller_id = v_uid
             -- Not handed over yet: a finished order is 'handed_over'.
             AND o.status IN ('held', 'accepted'));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_item_open_orders(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_item_open_orders(uuid) TO authenticated, service_role;
