-- Fix queue 1203 Q4-33, DEC-319 (speed): Post on the one-item sell screen attached each photo with its own
-- declutter_add_item_photo call, one after another (4 photos = 4 round trips on top of the draft, the ways and the
-- price step), so a first sale could not finish under the owner's 2 s. The photos are already in storage by then
-- (LEAD-POST-SLOW (a): each goes up the moment it is added), so Post now attaches all of them in ONE call.
--
-- declutter_add_item_photos(item, paths) attaches every path, in the order given (cover first), under one lock on the
-- item, in one transaction: either every photo is attached or none is. Each attach is the real
-- declutter_add_item_photo (its newest definition, 20261103055505), so every check it makes is made here too (the
-- switch, the ban, the member gates, the caller's own item, the caller's own upload of an image in that item's folder,
-- the 12-photo cap). Drafts only: a live listing keeps the one-photo path, which sends it to the re-check and tells
-- buyers once per edit.
--
-- A path already attached to this item is not attached again (its id is returned), so a retry after an answer lost on
-- the wire never adds a photo twice. The app falls back to the one-photo path on any refusal or while this is not on
-- the server yet (PGRST202): useSellFlowState.uploadHeld, attachStagedPhotos in src/lib/declutter/api.ts.
--
-- No money moves, no fee, ID, policy or legal change. New function only; replay-safe (CREATE OR REPLACE).
-- Proof: src/test/pglite/declutterAddItemPhotosOneCall.pglite.mjs (3x replay, mutants must fail).

CREATE OR REPLACE FUNCTION public.declutter_add_item_photos(p_item_id uuid, p_paths text[])
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_status text;
  v_path text;
  v_id uuid;
  v_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  v_uid := (SELECT auth.uid());

  SELECT status INTO v_status FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  IF p_paths IS NULL OR cardinality(p_paths) = 0 THEN
    RETURN v_ids;
  END IF;
  IF cardinality(p_paths) > 12 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023', HINT = 'A listing has at most 12 photos.';
  END IF;

  FOREACH v_path IN ARRAY p_paths LOOP
    v_id := NULL;
    SELECT ph.id INTO v_id FROM public.declutter_item_photos ph
     WHERE ph.item_id = p_item_id AND ph.storage_path = v_path
     LIMIT 1;
    IF v_id IS NULL THEN
      v_id := public.declutter_add_item_photo(p_item_id, v_path);
    END IF;
    v_ids := v_ids || v_id;
  END LOOP;
  RETURN v_ids;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_add_item_photos(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_add_item_photos(uuid, text[]) TO authenticated, service_role;
