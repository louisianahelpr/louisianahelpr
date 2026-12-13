-- DEC-330 (Declutter deep audit 12-03): on a saved draft, photos already uploaded could only be removed. "Make cover"
-- and drag-to-reorder worked only for photos still on the device, so a draft made by Sell a bunch or by a Helpr's
-- "Sell it for me" kept whatever photo landed first as its cover.
--
-- declutter_set_photo_order(p_item_id, p_photo_ids): the seller's own draft or live listing; p_photo_ids must be
-- exactly that item's photos, each once; they get positions 0..n-1 in that order (position 0 is the cover).
--
-- Positions are UNIQUE (item_id, position) and CHECK 0..11, so a permutation cannot pass through spare numbers. The
-- constraint becomes DEFERRABLE INITIALLY IMMEDIATE (each other statement still checks it, at the end of that statement) and
-- this function alone defers it to its own commit. Nothing uses it as an ON CONFLICT arbiter (grep of migrations,
-- functions and src, 12-13). Only UPDATEs move rows: the INSERT/DELETE triggers (photo purge queue, AI check void)
-- do not fire, since the photos are the same photos.
DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'declutter_item_photos_position_key'
       AND conrelid = 'public.declutter_item_photos'::regclass
       AND NOT condeferrable
  ) THEN
    ALTER TABLE public.declutter_item_photos DROP CONSTRAINT declutter_item_photos_position_key;
    ALTER TABLE public.declutter_item_photos
      ADD CONSTRAINT declutter_item_photos_position_key UNIQUE (item_id, position) DEFERRABLE INITIALLY IMMEDIATE;
  END IF;
END
$do$;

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
  IF NOT FOUND OR v_status NOT IN ('draft', 'live') THEN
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
