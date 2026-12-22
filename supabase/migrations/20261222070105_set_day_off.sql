-- JOB-251 (final audit 2026-12-21): the Schedule calendar can mark one day "I'm not available this day".
-- helper_availability has always had a specific_date column (a dated row overrides the weekly hours, and
-- instant_book_helper_free_on already reads it that way), but nothing in the app could write one.
--
-- One call, one transaction, idempotent: ON leaves exactly one is_available = false row for that date, OFF
-- removes the caller's day-off rows for it, so the weekly hours decide again. SECURITY INVOKER: the table's own
-- policy (auth.uid() = helper_id) and its ban gate still govern every row, as in save_weekly_availability.
CREATE OR REPLACE FUNCTION public.set_day_off(p_date date, p_off boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_date IS NULL OR p_off IS NULL THEN
    RAISE EXCEPTION 'Choose a day first' USING ERRCODE = '22023';
  END IF;
  -- Louisiana's today. Clearing a past day stays allowed: it only removes the caller's own row.
  IF p_off AND p_date < (now() AT TIME ZONE 'America/Chicago')::date THEN
    RAISE EXCEPTION 'That day has already passed' USING ERRCODE = '22023';
  END IF;

  -- Two quick taps (or two devices) on the same day take turns, so ON never leaves two rows.
  PERFORM pg_advisory_xact_lock(hashtextextended('set_day_off:' || v_uid::text || ':' || p_date::text, 0));

  IF p_off THEN
    DELETE FROM public.helper_availability
     WHERE helper_id = v_uid
       AND specific_date = p_date;
    INSERT INTO public.helper_availability (helper_id, day_of_week, is_available, start_time, end_time, specific_date)
    VALUES (v_uid, extract(dow FROM p_date)::int, false, NULL, NULL, p_date);
  ELSE
    DELETE FROM public.helper_availability
     WHERE helper_id = v_uid
       AND specific_date = p_date
       AND is_available IS NOT TRUE;
  END IF;

  RETURN p_off;
END;
$$;

REVOKE ALL ON FUNCTION public.set_day_off(date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_day_off(date, boolean) TO authenticated, service_role;
