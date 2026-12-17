-- JOB-277 (Jobs deep audit 12-03): "Access notes updated ... Open the job to see them" went to every Helpr on the
-- job, but can_read_job_access_notes (20261120205350, owner 11-20) returns the notes only once the Helpr accepted /
-- the crew member confirmed. An offered-but-not-accepted Helpr or an unconfirmed crew member opened the job to
-- nothing. The notice now goes only to people who can read the notes: the job's Helpr once helper_confirmed_at is
-- set, the series' standing Helpr, crew members with their own helper_confirmed_at, and a visit's Helpr once that
-- visit is confirmed. Nothing else moves.
--
-- RESTATED VERBATIM from the newest definition, checked by name:
--   job_access_notes_changed() from 20261021061341_member_display_name.sql
-- changing only the recipient list (marked CHANGED JOB-277). Grants restated as in 20261006204113.
-- Replay-safe: CREATE OR REPLACE only. Guard: src/test/accessNotesNoticeOnlyToReaders.test.ts.

CREATE OR REPLACE FUNCTION public.job_access_notes_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_job      uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.job_id ELSE NEW.job_id END;
  v_customer uuid;
  v_helper   uuid;
  v_helper_confirmed timestamptz;
  v_series   uuid;
  v_status   text;
  v_title    text;
  v_visit    record;
  v_visits   uuid[] := '{}';
  v_visit_helprs uuid[] := '{}';
  v_poster_name text;
BEGIN
  IF current_setting('app.access_notes_server_write', true) = '1' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.notes IS NOT DISTINCT FROM OLD.notes THEN
    RETURN NULL;
  END IF;

  SELECT j.customer_id, j.helper_id, j.helper_confirmed_at, j.recurring_helper_id, j.status::text, j.title
    INTO v_customer, v_helper, v_helper_confirmed, v_series, v_status, v_title
    FROM public.jobs j WHERE j.id = v_job
     FOR SHARE;
  -- A job inserted in this same transaction by the legacy route trigger is
  -- not visible yet (NOT FOUND): it is new, so nobody is booked on it.
  IF NOT FOUND OR v_status IN ('completed', 'cancelled') THEN
    RETURN NULL;
  END IF;
  -- After the FOUND test above (this SELECT would reset it): the poster's
  -- name for the notice, never a role word.
  SELECT public.member_display_name(p.full_name, NULL) INTO v_poster_name FROM public.profiles p WHERE p.user_id = v_customer;

  -- The series' live visits (locked like the job) carry the same notes.
  FOR v_visit IN
    SELECT c.id, c.helper_id, c.helper_confirmed_at FROM public.jobs c
     WHERE c.parent_job_id = v_job AND c.status::text NOT IN ('completed', 'cancelled')
       FOR SHARE
  LOOP
    v_visits := v_visits || v_visit.id;
    -- CHANGED JOB-277: only a visit's confirmed Helpr can read its notes.
    IF v_visit.helper_confirmed_at IS NOT NULL THEN
      v_visit_helprs := v_visit_helprs || v_visit.helper_id;
    END IF;
  END LOOP;
  PERFORM set_config('app.access_notes_server_write', '1', true);
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.job_access_notes n WHERE n.job_id = ANY (v_visits);
  ELSE
    INSERT INTO public.job_access_notes (job_id, notes)
    SELECT v.id, NEW.notes FROM unnest(v_visits) AS v(id)
    ON CONFLICT (job_id) DO UPDATE SET notes = EXCLUDED.notes;
  END IF;
  PERFORM set_config('app.access_notes_server_write', '', true);

  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  SELECT DISTINCT r.uid,
         'Access notes updated',
         COALESCE(v_poster_name, 'The person who posted it') || ' updated the access and parking notes for "' || COALESCE(v_title, 'your job')
           || '". Open the job to see them before you go.',
         'job_updates',
         '/jobs?job=' || v_job::text,
         v_job
    FROM (
      -- CHANGED JOB-277: the same people can_read_job_access_notes lets read the notes.
      SELECT CASE WHEN v_helper_confirmed IS NOT NULL THEN v_helper END AS uid
      UNION ALL SELECT v_series
      UNION ALL SELECT g.helper_id FROM public.group_job_helpers g WHERE g.job_id = v_job AND g.helper_confirmed_at IS NOT NULL
      UNION ALL SELECT unnest(v_visit_helprs)
    ) r
   WHERE r.uid IS NOT NULL
     AND r.uid IS DISTINCT FROM v_customer
     -- One unread notice per Helpr per job per 10 minutes: a poster typing a
     -- few edits in a row does not flood them (lh-authz-rls re-review, should-fix).
     AND NOT EXISTS (SELECT 1 FROM public.notifications x
                      WHERE x.user_id = r.uid AND x.job_id = v_job
                        AND x.title = 'Access notes updated' AND NOT x.read
                        AND x.created_at > now() - interval '10 minutes');

  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.job_access_notes_changed() FROM PUBLIC, anon, authenticated;
