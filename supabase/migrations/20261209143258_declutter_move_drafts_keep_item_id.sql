-- DEC-306 (fix queue 1203, Q4-56): a moving-sale draft threw away the id its photos were uploaded under.
--
-- Sell a bunch picks one id per item before anything is saved, uploads the
-- photos early into that id's folder, and makes the draft WITH that id
-- (declutter_create_item_with_id), so a cut-off run asks again with the same id
-- and never makes a second draft. With a move-out date the run called this
-- function instead, which had no way to take the id: every draft got a fresh
-- one, so each early photo was uploaded a second time at List (and the early
-- copies were orphaned), and when the create committed but its answer was lost,
-- Try again made a second moving-sale draft that was then offered for listing.
--
-- Now each p_items element may carry "id" (a uuid). With it:
--   * no row has that id: the draft is made with it (declutter_create_item_with_id);
--   * it is the caller's own draft (a first try whose answer was lost): that draft
--     is updated with these fields (declutter_update_draft) and joins the sale;
--     no second row;
--   * anything else (the caller's posted item, or another seller's row):
--     item_id_taken, as declutter_create_item_with_id says. The app reads the row
--     and shows "Already posted", or asks again without the id.
-- Without "id" it is unchanged. The cap of 60 open moving-sale drafts does not
-- count a draft that is only being reused. The shape check now runs before the
-- cap (a bad element raises invalid_items, not a raw 22P02, either way).
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a function whose newest definition is
-- 20261103224955 (restated whole below); the functions it calls all exist from
-- 20261031160546 and 20261103224137.

CREATE OR REPLACE FUNCTION public.declutter_create_move_drafts(
  p_move_out_on date,
  p_area_label text,
  p_pickup_address text,
  p_pickup_lat numeric,
  p_pickup_lng numeric,
  p_items jsonb
)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_n integer;
  v_open integer;
  v_e jsonb;
  v_id uuid;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_given uuid[];
  v_want uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_moving_out');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);

  IF public.declutter_move_out_date_problem(p_move_out_on) IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_move_out_date'
      USING ERRCODE = '22023', HINT = 'Pick a move-out date from today to 6 months from now.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'invalid_items' USING ERRCODE = '22023';
  END IF;
  v_n := jsonb_array_length(p_items);
  IF v_n < 1 OR v_n > 15 THEN
    RAISE EXCEPTION 'too_many_items'
      USING ERRCODE = '22023', HINT = 'Save 1 to 15 items at a time.';
  END IF;

  -- Shape check of EVERY element before anything is written (a bad cast
  -- would otherwise surface as a raw 22P02).
  FOR v_e IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_e) <> 'object'
       OR jsonb_typeof(v_e->'title') IS DISTINCT FROM 'string'
       OR (v_e ? 'description' AND jsonb_typeof(v_e->'description') NOT IN ('string', 'null'))
       OR jsonb_typeof(v_e->'category') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_e->'delivery_size') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_e->'condition_stars') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_e->'price_cents') IS DISTINCT FROM 'number'
       OR jsonb_typeof(v_e->'floor_price_cents') IS DISTINCT FROM 'number'
       OR (v_e->>'condition_stars') !~ '^[0-9]{1,2}$'
       OR (v_e->>'price_cents') !~ '^[0-9]{1,9}$'
       OR (v_e->>'floor_price_cents') !~ '^[0-9]{1,9}$'
       OR (v_e ? 'id' AND jsonb_typeof(v_e->'id') <> 'null'
           AND (jsonb_typeof(v_e->'id') IS DISTINCT FROM 'string'
                OR (v_e->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) THEN
      RAISE EXCEPTION 'invalid_items' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Unfinished moving-sale drafts are capped (each one is a row and, once it
  -- has photos, storage): 60 is a full house; a 61st waits until some list.
  -- One seller's calls are serialised so two at once cannot both pass.
  SELECT COALESCE(array_agg((value->>'id')::uuid), ARRAY[]::uuid[]) INTO v_given
    FROM jsonb_array_elements(p_items)
   WHERE jsonb_typeof(value->'id') = 'string';
  PERFORM pg_advisory_xact_lock(hashtext('declutter_move_drafts:' || v_uid::text));
  SELECT count(*)::integer INTO v_open
    FROM public.declutter_items
   WHERE seller_id = v_uid AND status = 'draft' AND in_moving_sale
     AND id <> ALL (v_given);
  IF v_open + v_n > 60 THEN
    RAISE EXCEPTION 'move_draft_limit'
      USING ERRCODE = '22023', HINT = 'List or delete some unfinished items first (60 at most).';
  END IF;

  -- Each draft through the ONE create path, so every listing rule applies.
  FOR v_e IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_want := CASE WHEN jsonb_typeof(v_e->'id') = 'string' THEN (v_e->>'id')::uuid END;
    IF v_want IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.declutter_items WHERE id = v_want AND seller_id = v_uid AND status = 'draft') THEN
      -- DEC-306: the caller's own draft from a try whose answer was lost: the same item, never a second row.
      PERFORM public.declutter_update_draft(
        v_want,
        v_e->>'title',
        COALESCE(v_e->>'description', ''),
        v_e->>'category',
        (v_e->>'condition_stars')::integer,
        v_e->>'delivery_size',
        (v_e->>'price_cents')::integer,
        (v_e->>'floor_price_cents')::integer,
        p_area_label,
        p_pickup_address,
        p_pickup_lat,
        p_pickup_lng);
      v_id := v_want;
    ELSIF v_want IS NOT NULL THEN
      -- DEC-306: made with the id its photos went up under (item_id_taken if that id is anyone else's row).
      v_id := public.declutter_create_item_with_id(
        v_want,
        v_e->>'title',
        COALESCE(v_e->>'description', ''),
        v_e->>'category',
        (v_e->>'condition_stars')::integer,
        v_e->>'delivery_size',
        (v_e->>'price_cents')::integer,
        (v_e->>'floor_price_cents')::integer,
        p_area_label,
        p_pickup_address,
        p_pickup_lat,
        p_pickup_lng);
    ELSE
      v_id := public.declutter_create_item(
        v_e->>'title',
        COALESCE(v_e->>'description', ''),
        v_e->>'category',
        (v_e->>'condition_stars')::integer,
        v_e->>'delivery_size',
        (v_e->>'price_cents')::integer,
        (v_e->>'floor_price_cents')::integer,
        p_area_label,
        p_pickup_address,
        p_pickup_lat,
        p_pickup_lng);
    END IF;
    UPDATE public.declutter_items SET in_moving_sale = true
     WHERE id = v_id AND seller_id = v_uid AND status = 'draft';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;
    UPDATE public.declutter_item_private SET move_out_on = p_move_out_on
     WHERE item_id = v_id AND seller_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;
    v_ids := v_ids || v_id;
  END LOOP;

  RETURN v_ids;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_create_move_drafts(date, text, text, numeric, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_create_move_drafts(date, text, text, numeric, numeric, jsonb) TO authenticated, service_role;
