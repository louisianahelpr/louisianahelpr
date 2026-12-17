-- JOB-051 (Jobs deep audit 12-03): a real Louisiana ZIP, 71749 (Junction City, Union Parish), could not post.
-- jobs_address_in_louisiana (20261021110531) and detail_change_address_in_louisiana (20261021111244) refused any
-- ZIP outside 70000-71499, but the app's own louisiana_zip_parishes table holds 71749 (20260907051306, the one row
-- GeoNames does not supply) and the client resolves it to a parish, so a Junction City poster filled every step
-- and was told at Pay to use a Louisiana address. 71749 is the only Louisiana ZIP outside that range, so both
-- rules now allow it by name (the functions are SECURITY INVOKER and louisiana_zip_parishes is owner-only, so a
-- table lookup would need a definer; one named ZIP keeps the rule as it was). Nothing else changes.
-- Replay-safe: CREATE OR REPLACE only; the triggers from the earlier files keep pointing at these functions.
-- Guard: src/test/jobsAddressInLouisiana.test.ts (every louisiana_zip_parishes ZIP passes both rules).

CREATE OR REPLACE FUNCTION public.jobs_address_in_louisiana()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_loc text := btrim(COALESCE(NEW.location, ''));
  v_state text;
  v_zip text;
BEGIN
  IF public.is_server_context() OR COALESCE(NEW.is_seed, false) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.location IS NOT DISTINCT FROM OLD.location
     AND NEW.latitude IS NOT DISTINCT FROM OLD.latitude
     AND NEW.longitude IS NOT DISTINCT FROM OLD.longitude THEN
    RETURN NEW;
  END IF;

  -- The state: "…, XX 12345" or a last segment that is only a state word.
  v_state := substring(v_loc FROM ',\s*([A-Za-z]{2})\s+\d{5}(?:-\d{4})?\s*$');
  IF v_state IS NULL THEN
    v_state := substring(v_loc FROM ',\s*([A-Za-z]{2}|[A-Za-z ]{4,})\s*$');
    -- A last segment is a state only when it is a two-letter code (a city name is not a state).
    IF v_state IS NOT NULL AND length(btrim(v_state)) <> 2 AND lower(btrim(v_state)) <> 'louisiana' THEN
      v_state := NULL;
    END IF;
  END IF;
  IF v_state IS NOT NULL AND lower(btrim(v_state)) NOT IN ('la', 'louisiana') THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;

  v_zip := substring(v_loc FROM '(\d{5})(?:-\d{4})?\s*$');
  IF v_zip IS NOT NULL AND (v_zip < '70000' OR v_zip > '71499') AND v_zip <> '71749' THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;

  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL
     AND (NEW.latitude::float8 NOT BETWEEN 28.8 AND 33.1 OR NEW.longitude::float8 NOT BETWEEN -94.1 AND -88.7) THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_address_in_louisiana() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.detail_change_address_in_louisiana()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_loc text := btrim(COALESCE(NEW.new_location, ''));
  v_state text;
  v_zip text;
BEGIN
  IF NOT ('location' = ANY (COALESCE(NEW.changed_fields, ARRAY[]::text[]))) THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = NEW.job_id AND COALESCE(j.is_seed, false)) THEN
    RETURN NEW;
  END IF;

  v_state := substring(v_loc FROM ',\s*([A-Za-z]{2})\s+\d{5}(?:-\d{4})?\s*$');
  IF v_state IS NULL THEN
    v_state := substring(v_loc FROM ',\s*([A-Za-z]{2}|[A-Za-z ]{4,})\s*$');
    IF v_state IS NOT NULL AND length(btrim(v_state)) <> 2 AND lower(btrim(v_state)) <> 'louisiana' THEN
      v_state := NULL;
    END IF;
  END IF;
  IF v_state IS NOT NULL AND lower(btrim(v_state)) NOT IN ('la', 'louisiana') THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;

  v_zip := substring(v_loc FROM '(\d{5})(?:-\d{4})?\s*$');
  IF v_zip IS NOT NULL AND (v_zip < '70000' OR v_zip > '71499') AND v_zip <> '71749' THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;

  IF NEW.new_latitude IS NOT NULL AND NEW.new_longitude IS NOT NULL
     AND (NEW.new_latitude::float8 NOT BETWEEN 28.8 AND 33.1 OR NEW.new_longitude::float8 NOT BETWEEN -94.1 AND -88.7) THEN
    RAISE EXCEPTION 'job_address_not_louisiana' USING ERRCODE = '23514',
      HINT = 'Helpr is in Louisiana only for now. Use a Louisiana address.';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.detail_change_address_in_louisiana() FROM PUBLIC, anon, authenticated;
