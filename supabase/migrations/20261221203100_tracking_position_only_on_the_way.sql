-- JOB-260: a Helpr's position is kept only while they are on the way.
--
--   * The poster read the tracking row forever. Now only while the job is hired, being worked, being fixed or
--     disputed. The Helpr reads their own rows and an admin reads all of them, both as before.
--   * A position was stored on any step of any job. Now it is stored only while the row says 'on_the_way' on a job
--     that is accepted or in progress and the Helpr has not arrived. The write itself still goes through, without the
--     position: the app sends one along with 'arrived' and 'working', and an installed older app must not fail there.
--   * Nothing removed it at arrival or when the job finished (20261209212000 did it for a cancel and a Helpr who left).
--     Now arrival, and any end of the active job, clears it. A one-time pass clears the rows already stored.
--
-- A job continued on another day keeps day 1's arrival stamp, so while a continue day is set, driving there counts as
-- not arrived yet.
--
-- REPLAY-SAFETY: functions are CREATE OR REPLACE; the policy and triggers are DROP IF EXISTS then CREATE; the one-time
-- pass only touches rows that still hold a position they should not.

DROP POLICY IF EXISTS "Job participants can view tracking" ON public.job_tracking;
CREATE POLICY "Job participants can view tracking"
  ON public.job_tracking
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = helper_id
    OR EXISTS (
      SELECT 1 FROM public.jobs j
       WHERE j.id = job_tracking.job_id
         AND j.customer_id = (SELECT auth.uid())
         AND j.status::text IN ('accepted', 'in_progress', 'revision_requested', 'disputed')
    )
    OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
  );

-- May this Helpr's position be kept for this job right now?
CREATE OR REPLACE FUNCTION public.tracking_position_allowed(p_job_id uuid, p_helper_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM public.jobs j
      LEFT JOIN public.group_job_helpers g
        ON j.is_group_job IS TRUE AND g.job_id = j.id AND g.helper_id = p_helper_id
     WHERE j.id = p_job_id
       AND p_helper_id IS NOT NULL
       AND j.status::text IN ('accepted', 'in_progress')
       AND ((CASE WHEN j.is_group_job IS TRUE THEN g.helper_arrived_at ELSE j.helper_arrived_at END) IS NULL
            OR EXISTS (SELECT 1 FROM public.job_continue_days c WHERE c.job_id = j.id AND c.status = 'set'))
  );
$fn$;
REVOKE ALL ON FUNCTION public.tracking_position_allowed(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tracking_position_only_on_the_way()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF (NEW.latitude IS NOT NULL OR NEW.longitude IS NOT NULL OR NEW.eta_minutes IS NOT NULL)
     AND (NEW.status IS DISTINCT FROM 'on_the_way'
          OR NOT public.tracking_position_allowed(NEW.job_id, NEW.helper_id)) THEN
    NEW.latitude := NULL;
    NEW.longitude := NULL;
    NEW.eta_minutes := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.tracking_position_only_on_the_way() FROM PUBLIC, anon, authenticated;

-- Named to run last (BEFORE triggers run in name order): after the arrival gate and the ETA trigger.
DROP TRIGGER IF EXISTS trg_job_tracking_zz_position_rules ON public.job_tracking;
CREATE TRIGGER trg_job_tracking_zz_position_rules
  BEFORE INSERT OR UPDATE ON public.job_tracking
  FOR EACH ROW EXECUTE FUNCTION public.tracking_position_only_on_the_way();

-- Restated from 20261209212000: it cleared on a cancel and when the Helpr left.
CREATE OR REPLACE FUNCTION public.clear_tracking_position_on_job_exit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF to_regclass('public.job_tracking') IS NULL THEN
    RETURN NULL;
  END IF;
  -- CHANGED: any end of the active job (cancelled, done and paid, disputed, sent back), not only a cancel. Nobody is on
  -- the way any more; every row on the job keeps its step but loses its position.
  IF NEW.status::text IN ('cancelled', 'completed', 'disputed', 'revision_requested')
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.job_tracking
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
     WHERE job_id = NEW.id
       AND (latitude IS NOT NULL OR longitude IS NOT NULL OR eta_minutes IS NOT NULL);
  -- The Helpr left (no-show, reopen, reassign), or (ADDED) the Helpr arrived: their rows lose the position.
  ELSIF OLD.helper_id IS NOT NULL
        AND (NEW.helper_id IS DISTINCT FROM OLD.helper_id
             OR (NEW.helper_arrived_at IS NOT NULL AND OLD.helper_arrived_at IS NULL)) THEN
    UPDATE public.job_tracking
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
     WHERE job_id = NEW.id
       AND helper_id = OLD.helper_id
       AND (latitude IS NOT NULL OR longitude IS NOT NULL OR eta_minutes IS NOT NULL);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.clear_tracking_position_on_job_exit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_tracking_position_on_job_exit ON public.jobs;
CREATE TRIGGER trg_clear_tracking_position_on_job_exit
  AFTER UPDATE OF status, helper_id, helper_arrived_at ON public.jobs
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status OR NEW.helper_id IS DISTINCT FROM OLD.helper_id
        OR NEW.helper_arrived_at IS DISTINCT FROM OLD.helper_arrived_at)
  EXECUTE FUNCTION public.clear_tracking_position_on_job_exit();

-- A crew member arrives, or leaves the crew, on their own roster row.
CREATE OR REPLACE FUNCTION public.clear_tracking_position_on_crew_arrival()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' OR (NEW.helper_arrived_at IS NOT NULL AND OLD.helper_arrived_at IS NULL) THEN
    UPDATE public.job_tracking
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
     WHERE job_id = OLD.job_id
       AND helper_id = OLD.helper_id
       AND (latitude IS NOT NULL OR longitude IS NOT NULL OR eta_minutes IS NOT NULL);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.clear_tracking_position_on_crew_arrival() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_tracking_position_on_crew_arrival ON public.group_job_helpers;
CREATE TRIGGER trg_clear_tracking_position_on_crew_arrival
  AFTER DELETE OR UPDATE OF helper_arrived_at ON public.group_job_helpers
  FOR EACH ROW EXECUTE FUNCTION public.clear_tracking_position_on_crew_arrival();

-- One time: the positions already stored that nobody needs.
UPDATE public.job_tracking t
   SET latitude = NULL, longitude = NULL, eta_minutes = NULL
 WHERE (t.latitude IS NOT NULL OR t.longitude IS NOT NULL OR t.eta_minutes IS NOT NULL)
   AND (t.status IS DISTINCT FROM 'on_the_way' OR NOT public.tracking_position_allowed(t.job_id, t.helper_id));
