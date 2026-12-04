-- FTU-0329 and JOB-054 (audits 12-03).
--
-- FTU-0329 notify_on_application: the "Not picked this time" notice said "They went with someone else for "X"" on
--   every decline with no Helpr on the job, so a poster who passed on an applicant on a job that is still open told
--   them someone else was picked. Now, when the job has no Helpr (jobs.helper_id NULL), it reads
--   "<Poster F.> passed on your application for "X"" (+ ": <reason>" when the poster gave one) ". Tap to see similar
--   open jobs." "They went with someone else" stays for a job a Helpr holds. Restated VERBATIM from its newest
--   definition (20261102043115_job_notices_say_the_next_step.sql; no in-place rewrite since), changing only that
--   sentence and the one lookup it needs. No branch, condition, preference, link, type or grant moves.
--
-- JOB-054 jobs_open_edit_tells_applicants: a direct offer has no application row until it is accepted, so the
--   Helpr holding a pending, funded direct offer was never told the poster changed the date, time, place or
--   details, and could accept on the old ones. They now get the same notice (titled "A job offered to you
--   changed"), under the same once-an-hour throttle. And a schedule change clamps a pending offer's
--   direct_offer_expires_at to job_offer_cutoff(new date, new time), so an offer window never runs past the new
--   start. Restated VERBATIM from its only definition (20261021111723_open_job_edit_tells_applicants.sql) with only
--   those additions. The trigger is unchanged.
--
-- Replay-safe: CREATE OR REPLACE of existing trigger functions; triggers untouched; grants restated as before.
-- Proof: node src/test/pglite/q416NoticesAndOfferEdits.pglite.mjs (RED with NEW_MIGRATION=skip, 3x apply).

CREATE OR REPLACE FUNCTION public.notify_on_application()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  job_title TEXT;
  job_owner UUID;
  job_helper UUID;
  job_offered UUID;
  job_offer_status TEXT;
  job_cat TEXT;
  v_user_id UUID;
  v_title TEXT;
  v_message TEXT;
  v_type TEXT;
  v_link TEXT;
  v_email_enabled BOOLEAN;
  v_profile RECORD;
  v_applicant TEXT;
  job_date DATE;
  job_start_time TIME;
  job_expires TIMESTAMPTZ;
  v_start TIMESTAMPTZ;
  v_pick_by TEXT;
  v_poster TEXT;
BEGIN
  SELECT title, customer_id, helper_id, offered_to_helper_id, direct_offer_status,
         COALESCE(public.job_category_group(category), category::text),
         date_needed, start_time, expires_at
    INTO job_title, job_owner, job_helper, job_offered, job_offer_status, job_cat,
         job_date, job_start_time, job_expires
    FROM public.jobs WHERE id = NEW.job_id;

  -- Q1185: only a real application (born 'pending') is news to the poster. A
  -- row born 'accepted' is the record of an accept (respond_to_direct_offer's
  -- completion, claim_series_dates), whose own notice tells the poster; this
  -- one said "Someone applied" first, and at a direct offer's pending tap it
  -- reached the poster before the Helpr's setup was done.
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    v_user_id := job_owner;
    v_title := 'New application';
    -- Owner 2026-10-21: say WHO applied, as "First L." (the member-name rule, member_display_name).
    -- Never across a block (RLS already refuses that apply, and the poster's applicant list hides a
    -- blocked applicant): NULL there, and from a context are_users_blocked will not answer for, reads
    -- "Someone". A blank name reads "Someone"; no profile row (an account mid-deletion) reads "A former member".
    IF NOT COALESCE(public.are_users_blocked(NEW.helper_id, job_owner), true) THEN
      SELECT public.member_display_name(p.full_name, 'Someone') INTO v_applicant
        FROM public.profiles p WHERE p.user_id = NEW.helper_id;
      IF NOT FOUND THEN
        v_applicant := 'A former member';
      END IF;
    END IF;
    -- A3-37: the pick-by is the start or the listing's close, whichever is first (src/lib/listingDeadline.ts).
    -- A start with no time is the end of its day. A passed start falls back to a still-open close; past both, no date.
    IF job_date IS NOT NULL THEN
      v_start := CASE WHEN job_start_time IS NOT NULL
                      THEN (job_date + job_start_time) AT TIME ZONE 'America/Chicago'
                      ELSE ((job_date + 1)::timestamp AT TIME ZONE 'America/Chicago') - interval '1 second' END;
    END IF;
    IF v_start IS NOT NULL AND v_start > now() AND (job_expires IS NULL OR v_start < job_expires) THEN
      v_pick_by := CASE WHEN job_start_time IS NOT NULL
                        THEN ' before it starts ' || to_char(v_start AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM')
                        ELSE ' before ' || to_char(job_date, 'Dy, Mon FMDD') END;
    ELSIF job_expires IS NOT NULL AND job_expires > now() THEN
      v_pick_by := ' by ' || to_char(job_expires AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM');
    END IF;
    v_message := COALESCE(v_applicant, 'Someone') || ' applied to "' || job_title || '". Next: review and pick a Helpr'
      || COALESCE(v_pick_by, '') || '.';
    v_type := 'application';
    v_link := '/posts?job=' || NEW.job_id::text;

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_user_id, v_title, v_message, v_type, v_link);

    SELECT email_job_applications INTO v_email_enabled
    FROM public.notification_preferences WHERE user_id = v_user_id;

    -- Owner 2026-10-25 (the admin account got 50 of these in one day): the
    -- FIRST applicant emails at once; later ones within 3 hours wait for one
    -- roundup ("You have N new applicants", send_application_roundups, cron
    -- application-roundups). In-app notices are unchanged: one per applicant.
    IF COALESCE(v_email_enabled, true) AND NOT public.application_email_should_wait(v_user_id) THEN
      SELECT email, full_name INTO v_profile FROM public.profiles WHERE user_id = v_user_id;
      IF v_profile.email IS NOT NULL THEN
        PERFORM net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
          ),
          body := jsonb_build_object(
            'user_id', v_user_id,
            'title', v_title,
            'message', v_message,
            'type', v_type,
            'link', v_link
          )
        );
      END IF;
    END IF;
  END IF;

  -- NO 'accepted' branch. The client (useOfferHandlers) is the single
  -- producer for an accept: only it knows the response deadline the poster
  -- picked, and only its link ('/jobs?filter=offered') reaches the screen
  -- where the helper can actually accept before that deadline runs out.

  IF TG_OP = 'UPDATE' AND NEW.status = 'rejected' AND OLD.status = 'pending' THEN
    -- ADDED 2026-09-23 (Q274): the backfill below closes applications on jobs
    -- that were cancelled long ago. Nobody is owed a notice for that.
    IF current_setting('app.q274_backfill', true) = 'on' THEN
      RETURN NEW;
    END IF;
    -- ADDED 2026-09-24 (Q345): closed because one of the two blocked the
    -- other. A notice would be contact the blocker asked not to have, and
    -- "not selected" would be false when the applicant is the one who blocked.
    IF NEW.closed_reason = 'party_blocked' THEN
      RETURN NEW;
    END IF;
    -- Owner, 2026-10-21: an applicant who was NOT hired or offered is not told the job was cancelled
    -- (no bell, push or email); their application reads "This job is no longer available" in the app.
    -- The offered Helpr (jobs.helper_id) is still told: they may be planning to show up.
    -- A pending direct offer counts as offered (lh-authz-rls review note 1): jobs.helper_id is NULL until
    -- they accept, and poster_cancel_job tells only helper_id, so they would otherwise hear nothing.
    IF NEW.closed_reason = 'job_cancelled' AND NEW.helper_id IS DISTINCT FROM job_helper
       AND NOT COALESCE(NEW.helper_id = job_offered AND job_offer_status = 'pending', false) THEN
      RETURN NEW;
    END IF;
    v_user_id := NEW.helper_id;
    v_title := 'Application update';
    -- A rejected application buckets to `cancelled` on the applied tab
    -- (appliedActivityBucket). '/home' showed the job board instead.
    v_link := '/jobs?job=' || NEW.job_id::text;
    -- ADDED 2026-09-23 (Q274): closed because the JOB was cancelled, not
    -- because anyone turned this applicant down. "Not selected" would be false.
    IF NEW.closed_reason = 'job_cancelled' THEN
      v_message := '"' || COALESCE(job_title, 'A job') || '" was cancelled, so your application is closed';
    ELSIF NEW.closed_reason IS NULL AND job_helper IS NOT NULL AND NEW.helper_id IS DISTINCT FROM job_helper
          AND (NEW.decline_reason IS NULL OR btrim(NEW.decline_reason) = '') THEN
      -- UX-3 (owner 2026-10-29): the job went to another Helpr (complete_job_accept closes the
      -- other pending applications). Said kindly, and the link opens similar open jobs.
      v_title := 'This job was filled';
      v_message := 'Thanks for applying to "' || COALESCE(job_title, 'this job')
        || '". They picked someone else this time. Tap to see similar open jobs.';
      v_link := '/jobs?tab=browse' || CASE WHEN job_cat IS NOT NULL THEN '&cat=' || job_cat ELSE '' END;
    ELSE
      v_title := 'Not picked this time';
      -- FTU-0329 (audit 12-03): nobody was hired (the poster passed on this applicant while the job is still open),
      -- so "They went with someone else" was false. Say who passed; keep "went with someone else" only once a
      -- Helpr holds the job.
      IF job_helper IS NULL THEN
        SELECT public.member_display_name(p.full_name, 'The person who posted this job') INTO v_poster
          FROM public.profiles p WHERE p.user_id = job_owner;
        v_message := COALESCE(v_poster, 'The person who posted this job') || ' passed on your application for "' || COALESCE(job_title, 'this job') || '"';
      ELSE
        v_message := 'They went with someone else for "' || COALESCE(job_title, 'this job') || '"';
      END IF;
      v_link := '/jobs?tab=browse' || CASE WHEN job_cat IS NOT NULL THEN '&cat=' || job_cat ELSE '' END;
      -- The poster's own words, when they left any. This is the whole reason
      -- the client used to fire a SECOND notification.
      IF NEW.decline_reason IS NOT NULL AND btrim(NEW.decline_reason) <> '' THEN
        v_message := v_message || ': ' || btrim(NEW.decline_reason);
      END IF;
      v_message := v_message || '. Tap to see similar open jobs.';
    END IF;
    v_type := 'info';

    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (v_user_id, v_title, v_message, v_type, v_link);

    SELECT email_job_applications INTO v_email_enabled
    FROM public.notification_preferences WHERE user_id = v_user_id;

    IF COALESCE(v_email_enabled, true) THEN
      PERFORM net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
        ),
        body := jsonb_build_object(
          'user_id', v_user_id, 'title', v_title, 'message', v_message, 'type', v_type, 'link', v_link
        )
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_on_application() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_on_application() TO service_role;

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
  v_when := NEW.date_needed IS DISTINCT FROM OLD.date_needed OR NEW.start_time IS DISTINCT FROM OLD.start_time;
  -- JOB-054 (audit 12-03): a pending direct offer's window never runs past the job's new start cutoff (the same
  -- LEAST restart_direct_offer_clock_on_funding takes; LEAST ignores the NULL cutoff of a job with no date).
  IF v_when AND NEW.direct_offer_status = 'pending' AND NEW.direct_offer_expires_at IS NOT NULL THEN
    NEW.direct_offer_expires_at := LEAST(NEW.direct_offer_expires_at, public.job_offer_cutoff(NEW.date_needed, NEW.start_time));
  END IF;
  v_place := NEW.location IS DISTINCT FROM OLD.location;
  v_details := NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description;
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
