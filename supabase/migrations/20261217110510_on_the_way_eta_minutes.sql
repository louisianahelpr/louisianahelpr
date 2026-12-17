-- JOB-274 (Jobs deep audit 12-03; folds its duplicate #36/#14): TrackingStatusLine draws "~N min" while the Helpr
-- is on the way, but nothing ever wrote job_tracking.eta_minutes (0 of 33 rows on prod). It is now computed on the
-- server on every write of the row: road miles from the Helpr's last position to the job's map pin
-- (declutter_road_miles, the Declutter delivery estimate: straight line x 1.3), at an average 30 mph (2 min a mile).
-- NULL whenever the row is not 'on_the_way', has no position, or the job has no pin, so a stale number never shows.
-- A client value is never trusted: the trigger always overwrites it.
--
-- BEFORE trigger named after trg_job_tracking_arrival_gate (alphabetical order), so the gate still sees the row the
-- client sent; its clear-position pass (latitude, longitude, ETA all NULL) stays NULL here too.
-- Replay-safe: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.
CREATE OR REPLACE FUNCTION public.job_tracking_set_eta_minutes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_lat numeric;
  v_lng numeric;
  v_miles integer;
BEGIN
  NEW.eta_minutes := NULL;
  IF NEW.status::text IS DISTINCT FROM 'on_the_way' OR NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT j.latitude, j.longitude INTO v_lat, v_lng FROM public.jobs j WHERE j.id = NEW.job_id;
  IF v_lat IS NULL OR v_lng IS NULL THEN
    RETURN NEW;
  END IF;
  v_miles := public.declutter_road_miles(NEW.latitude, NEW.longitude, v_lat, v_lng);
  IF v_miles IS NOT NULL THEN
    NEW.eta_minutes := least(v_miles * 2, 600);
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.job_tracking_set_eta_minutes() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_job_tracking_set_eta ON public.job_tracking;
CREATE TRIGGER trg_job_tracking_set_eta
  BEFORE INSERT OR UPDATE ON public.job_tracking
  FOR EACH ROW EXECUTE FUNCTION public.job_tracking_set_eta_minutes();
