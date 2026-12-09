-- JOB-137 (Jobs deep audit 12-03): applicants were not told when the poster changed the hours, materials, photo proof,
-- crew size or the date window of an open job they applied to. jobs_open_edit_tells_applicants compared only
-- date_needed, start_time, location, title and description, while enforce_poster_jobs_money_lock leaves the other
-- terms editable until someone is booked (EditJobDialog itself sends is_flexible_schedule, materials_note and
-- require_photo_proof on an open job). A poster could change "2 hours" to "6 hours" at the same pay after people
-- applied, and hiring them bound them to terms they never saw.
--
-- Now the same notice (same throttle, same words, same recipients) also fires when:
--   "the date and time": date_window_end or is_flexible_schedule changed;
--   "the details": estimated_hours, materials_note, special_requirements, require_photo_proof, helpers_needed,
--                  requires_w9, credential_tier, photos or scope_video_url changed.
-- Restated VERBATIM from its newest definition (20261203200000_passed_notice_and_offered_helpr_hears_edits.sql), with
-- only the v_when and v_details lines widened. The trigger is unchanged. Replay-safe: CREATE OR REPLACE; grants
-- restated as before.
-- Proof: node src/test/pglite/job137EditTellsEveryTerm.pglite.mjs (RED with NEW_MIGRATION=skip, 3x apply).

CREATE OR REPLACE FUNCTION public.jobs_open_edit_tells_applicants()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_server boolean := public.is_server_context();
  v_when boolean;
  v_place boolean;
  v_details boolean;
  v_what text;
  v_parts text[];
  v_app record;
  v_sent integer := 0;
  v_offered boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_server THEN
      NEW.last_edit_notice_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  -- Server-owned: a client value is never kept.
  IF NOT v_server THEN
    NEW.last_edit_notice_at := OLD.last_edit_notice_at;
  END IF;
  IF v_server THEN
    RETURN NEW;
  END IF;

  IF NEW.category IS DISTINCT FROM OLD.category
     AND EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = OLD.id) THEN
    RAISE EXCEPTION 'category_locked_after_applications' USING ERRCODE = '42501',
      HINT = 'People have applied to this kind of work, so the category stays. Post a new job for different work.';
  END IF;

  IF NEW.status::text <> 'open' OR NEW.helper_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  -- CHANGED (JOB-137): the date window and the flexible flag are part of "the date and time".
  v_when := NEW.date_needed IS DISTINCT FROM OLD.date_needed OR NEW.start_time IS DISTINCT FROM OLD.start_time
    OR NEW.date_window_end IS DISTINCT FROM OLD.date_window_end
    OR NEW.is_flexible_schedule IS DISTINCT FROM OLD.is_flexible_schedule;
  -- JOB-054 (audit 12-03): a pending direct offer's window never runs past the job's new start cutoff (the same
  -- LEAST restart_direct_offer_clock_on_funding takes; LEAST ignores the NULL cutoff of a job with no date).
  IF v_when AND NEW.direct_offer_status = 'pending' AND NEW.direct_offer_expires_at IS NOT NULL THEN
    NEW.direct_offer_expires_at := LEAST(NEW.direct_offer_expires_at, public.job_offer_cutoff(NEW.date_needed, NEW.start_time));
  END IF;
  v_place := NEW.location IS DISTINCT FROM OLD.location;
  -- CHANGED (JOB-137): every term a Helpr agrees to by being hired is part of "the details".
  v_details := NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.estimated_hours IS DISTINCT FROM OLD.estimated_hours
    OR NEW.materials_note IS DISTINCT FROM OLD.materials_note
    OR NEW.special_requirements IS DISTINCT FROM OLD.special_requirements
    OR NEW.require_photo_proof IS DISTINCT FROM OLD.require_photo_proof
    OR NEW.helpers_needed IS DISTINCT FROM OLD.helpers_needed
    OR NEW.requires_w9 IS DISTINCT FROM OLD.requires_w9
    OR NEW.credential_tier IS DISTINCT FROM OLD.credential_tier
    OR NEW.photos IS DISTINCT FROM OLD.photos
    OR NEW.scope_video_url IS DISTINCT FROM OLD.scope_video_url;
  IF NOT (v_when OR v_place OR v_details) THEN
    RETURN NEW;
  END IF;
  IF OLD.last_edit_notice_at > now() - interval '1 hour' AND OLD.last_edit_notice_at <= now() THEN
    RETURN NEW;
  END IF;

  v_parts := ARRAY_REMOVE(ARRAY[
    CASE WHEN v_when THEN 'the date and time' END,
    CASE WHEN v_place THEN 'the place' END,
    CASE WHEN v_details THEN 'the details' END
  ], NULL);
  -- "the place", "the date and time and the place", "the date and time, the place and the details".
  v_what := CASE cardinality(v_parts)
    WHEN 1 THEN v_parts[1]
    WHEN 2 THEN v_parts[1] || ' and ' || v_parts[2]
    ELSE v_parts[1] || ', ' || v_parts[2] || ' and ' || v_parts[3]
  END;

  FOR v_app IN
    SELECT a.helper_id FROM public.applications a
     WHERE a.job_id = OLD.id AND a.status = 'pending' AND a.helper_id IS NOT NULL
       AND NOT public.are_users_blocked(a.helper_id, OLD.customer_id)
  LOOP
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      v_app.helper_id, OLD.id,
      'A job you applied to changed',
      format('The person who posted "%s" changed %s. Check it still works for you.', COALESCE(NEW.title, 'the job'), v_what),
      'job_updates',
      '/jobs/' || OLD.id::text
    );
    v_sent := v_sent + 1;
  END LOOP;
  -- JOB-054: the Helpr holding a funded direct offer has no application row until they accept
  -- (respond_to_direct_offer inserts it), so the loop above never reached them and they could accept the old
  -- date, time or place. Same notice, same hour.
  v_offered := NEW.direct_offer_status = 'pending' AND NEW.offered_to_helper_id IS NOT NULL
    AND public.job_payment_is_listed(NEW.payment_status)
    AND NOT public.are_users_blocked(NEW.offered_to_helper_id, OLD.customer_id)
    AND NOT EXISTS (SELECT 1 FROM public.applications a
                     WHERE a.job_id = OLD.id AND a.helper_id = NEW.offered_to_helper_id AND a.status = 'pending');
  IF v_offered THEN
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      NEW.offered_to_helper_id, OLD.id,
      'A job offered to you changed',
      format('The person who posted "%s" changed %s. Check it still works for you.', COALESCE(NEW.title, 'the job'), v_what),
      'job_updates',
      '/jobs/' || OLD.id::text
    );
    v_sent := v_sent + 1;
  END IF;
  -- The hour is used only when someone was told (F4): an applicant who arrives later still hears the next edit.
  IF v_sent > 0 THEN
    NEW.last_edit_notice_at := now();
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_open_edit_tells_applicants() FROM PUBLIC, anon, authenticated;
