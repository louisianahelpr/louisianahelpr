-- V-213 (fix queue 1203 Q4-17, first-time user audit): a guest on a Declutter item page saw no pickup hours and no
-- questions. Members read them through three RPCs that are granted to authenticated only:
--   declutter_item_pickup_places (newest 20261101054401), declutter_item_pickup_windows (newest 20261030080020) and
--   declutter_item_questions (newest 20261021122157, SECURITY INVOKER over a table anon has no grant on).
-- Each member read starts with require_feature('declutter'), and feature_enabled_for() is false without auth.uid(),
-- so granting those three to anon would only raise feature_disabled. They stay exactly as they are (nothing about a
-- member's read changes). A guest gets three separate reads instead, granted to anon only:
--
--   declutter_guest_item_pickup_places(item): the seller's pickup places for the item page: the CITY (area), the
--     days and the hours. label is always NULL (owner 2026-10-31: "Pickup places show the CITY only"); the address
--     column is never read.
--   declutter_guest_item_pickup_windows(item): the seller's usual pickup times (weekday, start, end), nothing else.
--   declutter_guest_item_questions(item): the item's public questions and answers, oldest first, with the same
--     columns as declutter_item_questions: never asker_id (lead ruling 2026-10-21, "Asked by a neighbor"), never a
--     removed question.
--
-- Which items: exactly the ones a guest may already open, the anon row policy "declutter items: guests read live"
-- (20261031060656): live or reserved, declutter_open_to_guests() (the switch is set to everyone), seller not hidden,
-- not test data (is_seed). An out seller's places and hours are never shown (as the member read). Any other item
-- answers zero rows (no error, so nothing tells a guest an id exists).
--
-- Who: anon only. A signed-in caller (auth.uid() set) gets zero rows and keeps using the member reads, which add the
-- block check. EXECUTE is revoked from PUBLIC and authenticated as well.
--
-- SECURITY DEFINER because anon has no grant on declutter_porch_places, declutter_pickup_windows or
-- declutter_questions (and must not get a table grant: a table grant would hand anon asker_id and address). The
-- visibility rule is restated in each WHERE and proven by src/test/pglite/declutterGuestItemReads.pglite.mjs.
-- Listed under "anon" in scripts/ci/definer-exec-allowlist.json (the app calls each by name).
--
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT restated. Helpers come from earlier migrations
-- (declutter_open_to_guests 20261031060656, declutter_seller_out 20261014210518,
-- declutter_place_windows_fill 20261031145652).

CREATE OR REPLACE FUNCTION public.declutter_guest_item_pickup_places(p_item_id uuid)
RETURNS TABLE (label text, area text, weekdays smallint[], windows jsonb)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller uuid;
BEGIN
  IF p_item_id IS NULL OR (SELECT auth.uid()) IS NOT NULL OR NOT public.declutter_open_to_guests() THEN
    RETURN;
  END IF;
  SELECT i.seller_id INTO v_seller FROM public.declutter_items i
   WHERE i.id = p_item_id
     AND i.status IN ('live', 'reserved')
     AND NOT i.seller_hidden
     AND NOT i.is_seed;
  IF v_seller IS NULL OR public.declutter_seller_out(v_seller) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT NULL::text, pl.area, pl.weekdays,
           coalesce(pl.windows, public.declutter_place_windows_fill(NULL, pl.seller_id, pl.weekdays))
      FROM public.declutter_porch_places pl
     WHERE pl.seller_id = v_seller
     ORDER BY pl.position;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_guest_item_pickup_places(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_guest_item_pickup_places(uuid) TO anon, service_role;
COMMENT ON FUNCTION public.declutter_guest_item_pickup_places(uuid) IS
  'V-213: a guest''s item page pickup places: city, days and hours only (label NULL, no address), for an item a guest may open.';

CREATE OR REPLACE FUNCTION public.declutter_guest_item_pickup_windows(p_item_id uuid)
RETURNS TABLE (weekday smallint, starts time, ends time)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller uuid;
BEGIN
  IF p_item_id IS NULL OR (SELECT auth.uid()) IS NOT NULL OR NOT public.declutter_open_to_guests() THEN
    RETURN;
  END IF;
  SELECT i.seller_id INTO v_seller FROM public.declutter_items i
   WHERE i.id = p_item_id
     AND i.status IN ('live', 'reserved')
     AND NOT i.seller_hidden
     AND NOT i.is_seed;
  IF v_seller IS NULL OR public.declutter_seller_out(v_seller) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.weekday, w.starts_local, w.ends_local
      FROM public.declutter_pickup_windows w
     WHERE w.seller_id = v_seller
     ORDER BY w.weekday, w.starts_local;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_guest_item_pickup_windows(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_guest_item_pickup_windows(uuid) TO anon, service_role;
COMMENT ON FUNCTION public.declutter_guest_item_pickup_windows(uuid) IS
  'V-213: a guest''s item page usual pickup times (weekday, start, end), for an item a guest may open.';

CREATE OR REPLACE FUNCTION public.declutter_guest_item_questions(p_item_id uuid)
RETURNS TABLE (id uuid, item_id uuid, question text, answer text, answered_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_item_id IS NULL OR (SELECT auth.uid()) IS NOT NULL OR NOT public.declutter_open_to_guests() THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT q.id, q.item_id, q.question, q.answer, q.answered_at, q.created_at
      FROM public.declutter_questions q
      JOIN public.declutter_items i ON i.id = q.item_id
     WHERE q.item_id = p_item_id
       AND q.removed_at IS NULL
       AND i.status IN ('live', 'reserved')
       AND NOT i.seller_hidden
       AND NOT i.is_seed
     ORDER BY q.created_at, q.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_guest_item_questions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_guest_item_questions(uuid) TO anon, service_role;
COMMENT ON FUNCTION public.declutter_guest_item_questions(uuid) IS
  'V-213: a guest''s read-only questions and answers on an item a guest may open; never asker_id, never a removed question.';
