-- Fix queue 1203 Q4-64, DEC-386: the "Ask for it" sheet offered times the giver's pick could not book.
--
-- A giver with no pickup places gets asks at any time inside their usual pickup times
-- (declutter_seller_slot_open, 20261101174857). A free listing is porch-only, and the pick
-- (declutter_pick_free_request, 20261209105001) books a porch pickup on a giver with no places only on one of their
-- porch days (declutter_is_porch_day). A giver who set their own porch days could get an ask on a non-porch day; the
-- pick then found no way to book it and fell back to the 48-hour cart path, so the asker lost the time they had been
-- told "is already set".
--
-- declutter_free_ask_weekdays(item) answers the weekdays (0 = Sunday .. 6 = Saturday, Central time) on which the pick
-- can book this item, by the pick's own CASE: porch when the item takes porch and the giver has places or it is one of
-- their porch days; otherwise the giver's home when the item takes it. A giver with places gets all seven (their
-- places' hours already limit the times). The Ask sheet keeps only those days, and declutter_request_free_at refuses
-- any other day with pickup_time_unavailable, the error it already raises for a time outside the giver's hours.
--
-- declutter_request_free_at is restated VERBATIM from its newest definition, 20261101174857_free_ask_picks_a_pickup_time.sql,
-- plus the one IF marked "CHANGED 20261209211500".
--
-- MONEY: none. No fee, ID or policy change. REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.
-- Proof: src/test/pglite/declutterFreeAskBookableDays.pglite.mjs (3x replay, mutants must fail).

CREATE OR REPLACE FUNCTION public.declutter_free_ask_weekdays(p_item_id uuid)
RETURNS smallint[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item public.declutter_items%ROWTYPE;
  v_has_places boolean;
BEGIN
  PERFORM public.require_feature('declutter');
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- The same items declutter_item_pickup_windows answers for (the sheet reads both).
  SELECT i.* INTO v_item FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.status IN ('live', 'reserved') AND NOT i.seller_hidden;
  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_has_places := EXISTS (SELECT 1 FROM public.declutter_porch_places pl WHERE pl.seller_id = v_item.seller_id);
  -- declutter_pick_free_request's CASE, one weekday at a time.
  RETURN COALESCE((
    SELECT array_agg(g.d::smallint ORDER BY g.d)
      FROM generate_series(0, 6) AS g(d)
     WHERE (v_item.porch_ok AND (v_item.handovers IS NULL OR 'porch' = ANY (v_item.handovers))
            AND (v_has_places OR COALESCE(public.declutter_is_porch_day(v_item.seller_id, g.d::smallint), false)))
        OR v_item.handovers IS NULL OR 'pickup_home' = ANY (v_item.handovers)
  ), ARRAY[]::smallint[]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_free_ask_weekdays(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_free_ask_weekdays(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_request_free_at(p_item_id uuid, p_pickup_at timestamptz)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_pickup_at IS NULL OR p_pickup_at <= now() OR p_pickup_at > now() + interval '8 days' THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  -- Every guard of the ask itself first (ban, member, item visible and live, own item, free, pause, 3 at a time), so
  -- a hidden or unknown item answers item_not_found exactly as before, never a time error that says it exists.
  v_id := public.declutter_request_free(p_item_id);
  SELECT i.seller_id INTO v_seller FROM public.declutter_items i WHERE i.id = p_item_id;
  -- A time outside the giver's hours raises, which rolls back the ask and its notice with it (one statement).
  IF NOT public.declutter_seller_slot_open(v_seller, p_pickup_at) THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  -- CHANGED 20261209211500 (DEC-386): a day the pick could not book (a porch-only item on a giver with no places, on a
  -- day that is not one of their porch days) is refused too, so the asked time is never silently dropped at the pick.
  -- IS NOT TRUE, not NOT (...): a NULL on either side refuses instead of skipping the RAISE (refusalsFailClosedOnNull).
  IF (extract(dow FROM p_pickup_at AT TIME ZONE 'America/Chicago')::smallint
          = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN
    RAISE EXCEPTION 'pickup_time_unavailable' USING ERRCODE = '22023',
      HINT = 'Pick one of the giver''s pickup times in the next week.';
  END IF;
  UPDATE public.declutter_free_requests r SET pickup_at = p_pickup_at
   WHERE r.id = v_id AND r.requester_id = v_uid AND r.status = 'open';
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_request_free_at(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_request_free_at(uuid, timestamptz) TO authenticated, service_role;
