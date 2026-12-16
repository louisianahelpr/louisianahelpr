-- SHO-121 (Shops deep audit 12-03, Medium; owner 12-15 "launch an agent on medium and low"): an item's photos can be
-- put in order and a cover chosen. Until now shops_add_item_photo put a new photo in the lowest free position, so a
-- replacement photo became the cover (or not) by chance, and the cover is what every buyer card and the follower
-- notice lead with.
--
-- 1. shop_item_photos_position_key (UNIQUE (item_id, position), 20261017061157) becomes DEFERRABLE INITIALLY IMMEDIATE,
--    so one UPDATE can move every photo of an item at once (a non-deferrable unique index is checked row by row, and
--    the position CHECK 0..11 leaves no spare slot to swap through). Nothing uses it as an ON CONFLICT arbiter.
--    ACK-REASON: the constraint is dropped only to be re-added in the same block, same columns, now deferrable; every
--    existing row already satisfies it.
--    ACK-DATA-LOSS: none; no column, table or row is dropped.
-- 2. NEW public.shops_reorder_item_photos(p_item_id, p_photo_ids): the owner of a draft or live item rewrites its
--    photos' positions to 0..n-1 in the order given. The ids must be exactly the item's photos (photos_changed
--    otherwise: another tab added or removed one). Same checks as shops_remove_item_photo (20261112204756). The
--    same photos stay, so the AI verdict stands: shop_item_photos_void_ai_check fires on INSERT or DELETE only.
-- Replay-safe: the constraint swap runs only while it is not yet deferrable; CREATE OR REPLACE.
-- Proof: src/test/pglite/sho121ReorderItemPhotos.pglite.mjs.

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conname = 'shop_item_photos_position_key'
                AND conrelid = 'public.shop_item_photos'::regclass
                AND NOT condeferrable) THEN
    ALTER TABLE public.shop_item_photos DROP CONSTRAINT shop_item_photos_position_key;
    ALTER TABLE public.shop_item_photos
      ADD CONSTRAINT shop_item_photos_position_key UNIQUE (item_id, position) DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.shops_reorder_item_photos(p_item_id uuid, p_photo_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.shop_items%ROWTYPE;
  v_current uuid[];
  v_given uuid[];
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  -- As adding and removing: not while the item waits for an admin (the photos the admin is looking at stay put).
  IF v_item.status NOT IN ('draft', 'live') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_current
    FROM public.shop_item_photos WHERE item_id = p_item_id;
  SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::uuid[]) INTO v_given FROM unnest(COALESCE(p_photo_ids, ARRAY[]::uuid[])) AS x;
  -- Exactly the item's photos, each once (a duplicate makes the sorted lists differ in length or content).
  IF v_given IS DISTINCT FROM v_current THEN
    RAISE EXCEPTION 'photos_changed' USING ERRCODE = '22023', HINT = 'The photos changed. Reload and try again.';
  END IF;
  UPDATE public.shop_item_photos ph
     SET position = (o.ord - 1)::smallint
    FROM unnest(p_photo_ids) WITH ORDINALITY AS o(id, ord)
   WHERE ph.id = o.id AND ph.item_id = p_item_id;
  UPDATE public.shop_items SET updated_at = now() WHERE id = p_item_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_reorder_item_photos(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_reorder_item_photos(uuid, uuid[]) TO authenticated, service_role;
