-- JOB-275 (Jobs deep audit 12-03): the poster's on-the-way push read '<Helpr> is on the way' while the arrival push
-- leads with the job (F435), so two jobs on the same day read alike on a lock screen. The on-the-way title now uses
-- the same 22-character job prefix: '<Job>: <Helpr> is on the way'.
--
-- JOB-293: a poster with Instant Release on (profiles.auto_release_on_complete) read 'approve by <tomorrow 3:00 PM>'
-- when auto-release-payment approves their job on its next half-hourly run. The marked-done notice now says so,
-- under the same conditions the instant set uses (status in_progress, no "come back and finish" refund request).
--
-- RESTATED VERBATIM from the newest definition, checked by name:
--   notify_poster_on_status_change() from 20261209233500_q4_67_review_followup.sql
-- changing only the on-the-way title and the marked-done message (marked CHANGED JOB-275 / JOB-293). Grants restated.
-- Replay-safe: CREATE OR REPLACE only. Proof: src/test/pglite/onTheWayTitleInstantReleaseNotice.pglite.mjs
-- (RED with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.notify_poster_on_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_helper_name text;
  v_category text;
  v_title text;
  v_msg text;
  v_link text;
  v_after int;
  v_approve_by text;
  v_moved_day date;
BEGIN
  IF NEW.helper_id IS NULL OR NEW.customer_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- The poster's active job lives in the "Scheduled" bucket of My Posts
  -- (postedActivityBucket: in_progress → scheduled). The old
  -- '/posts?job=<id>' used a param the page never reads and landed on the
  -- default "Needs you" list, which hides in-progress jobs.
  v_link := '/posts?job=' || NEW.id::text;
  SELECT public.member_display_name(full_name, 'Your Helpr') INTO v_helper_name
  FROM public.profiles WHERE user_id = NEW.helper_id;
  -- No profiles row: SELECT INTO leaves NULL (member_display_name never runs), every sentence would be NULL, and
  -- notifications.title/message are NOT NULL, so the INSERT would roll back the Helpr's own jobs UPDATE (mark done
  -- included). Same words as member_display_name's fallback. (code-review on this migration, 2026-10-23.)
  v_helper_name := COALESCE(v_helper_name, 'Your Helpr');

  -- Helper on the way
  IF NEW.helper_on_the_way_at IS DISTINCT FROM OLD.helper_on_the_way_at AND NEW.helper_on_the_way_at IS NOT NULL THEN
    v_category := 'transit_updates';
    -- CHANGED JOB-275: the title leads with the job, the same prefix as the arrival title.
    v_title := CASE WHEN char_length(btrim(COALESCE(NEW.title, ''))) > 22
                    THEN rtrim(substr(btrim(NEW.title), 1, 21)) || '…'
                    ELSE NULLIF(btrim(COALESCE(NEW.title, '')), '') END;
    v_title := COALESCE(v_title || ': ', '') || v_helper_name || ' is on the way';
    -- A3-36: says whether the poster has anything to do.
    v_msg := v_helper_name || ' is heading to your job: "' || NEW.title || '". Next: nothing for you to do until they arrive.';

  -- Helper arrived
  ELSIF NEW.helper_arrived_at IS DISTINCT FROM OLD.helper_arrived_at AND NEW.helper_arrived_at IS NOT NULL THEN
    v_category := 'transit_updates';
    -- CHANGED 20261111194335 (F435): the title leads with the job, so arrivals on different jobs differ at a glance.
    v_title := CASE WHEN char_length(btrim(COALESCE(NEW.title, ''))) > 22
                    THEN rtrim(left(btrim(NEW.title), 21)) || '…'
                    ELSE NULLIF(btrim(COALESCE(NEW.title, '')), '') END;
    v_title := COALESCE(v_title || ': ', '') || v_helper_name || ' has arrived';
    -- CHANGED 20261203233936 (JOB-255): the 10-08 rule ("GPS skips it"). Only an arrival the server measured at the
    -- job, or one the poster already confirmed, leaves the poster nothing to do. Any other arrival (no location, too
    -- far, or a job with no map pin) waits on the poster's "Confirm they've arrived" tap, so the notice asks for it.
    IF NEW.helper_arrival_verified_at IS NOT NULL THEN
      v_msg := v_helper_name || ' has arrived for "' || NEW.title || '". Their location confirmed they''re there. Nothing for you to do; they mark it done when they finish.';
    ELSIF NEW.poster_confirmed_arrival_at IS NOT NULL THEN
      v_msg := v_helper_name || ' has arrived for "' || NEW.title || '". Next: nothing for you to do; they mark it done when they finish.';
    ELSE
      v_msg := v_helper_name || ' checked in for "' || NEW.title || '". Tap Confirm they''ve arrived on the job so they can start.';
    END IF;

  -- Helper marked completed
  -- CHANGED 20261209233500 (JOB-298): checked BEFORE the status -> in_progress branch. A Helpr who marks done while
  -- the job is still 'accepted' writes status = 'in_progress' and helper_completed_at in one update; the in_progress
  -- branch used to win, so the poster got "Work has started" (and no email) and never the "marked the job complete"
  -- notice. create-payment no longer sends its own copy of that notice, so this is the only one.
  ELSIF NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at AND NEW.helper_completed_at IS NOT NULL THEN
    v_category := 'work_status';
    v_title := v_helper_name || ' marked the job complete';
    -- A3-36: the approval deadline the job page counts down (autoCompleteAt: helper_completed_at +
    -- APPROVAL_WINDOW_HOURS), in Louisiana time.
    v_approve_by := to_char((NEW.helper_completed_at + interval '24 hours') AT TIME ZONE 'America/Chicago',
                            'Dy, Mon FMDD "at" FMHH12:MI AM');
    -- Q2361: the photos waiting for the poster, counted from the row the completion wrote. Blank or NULL entries
    -- are not photos (cardinality() would count them).
    v_after := (SELECT count(*) FROM unnest(COALESCE(NEW.proof_after_urls, '{}'::text[])) AS p(path) WHERE COALESCE(btrim(p.path), '') <> '');
    IF v_after > 0 THEN
      v_msg := v_helper_name || ' finished "' || NEW.title || '" and added ' || v_after::text
        || CASE WHEN v_after = 1 THEN ' after photo' ELSE ' after photos' END
        || '. Next: review them and approve by ' || v_approve_by || '. If you don''t, our team reviews it and tells you what happens next.';
    ELSE
      v_msg := v_helper_name || ' has finished "' || NEW.title || '". Next: check the work and approve by '
        || v_approve_by || '. If you don''t, our team reviews it and tells you what happens next.';
    END IF;
    -- CHANGED JOB-293: Instant Release approves on auto-release-payment's next run (every 30 minutes) when the job is
    -- in progress and no "come back and finish" was agreed (loadComeBackJobs). Say that, not a 24-hour window.
    IF NEW.status = 'in_progress'::job_status
       AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = NEW.customer_id AND pr.auto_release_on_complete)
       AND NOT EXISTS (SELECT 1 FROM public.refund_requests rr
                        WHERE rr.job_id = NEW.id AND (rr.status = 'coming_back' OR rr.closed_reason = 'coming_back')) THEN
      v_msg := v_helper_name || ' finished "' || NEW.title || '". Instant Release approves it for you within 30 minutes. Something wrong? Open the job now and tap Something''s not right.';
    END IF;
    -- CHANGED 20261108160000 (lead 11-08): a done on a continue day without a new after photo says so first.
    SELECT c.new_date INTO v_moved_day
      FROM public.job_continue_days c
     WHERE c.job_id = NEW.id AND c.done_without_new_photo_at = NEW.helper_completed_at
     ORDER BY c.created_at DESC LIMIT 1;
    IF v_moved_day IS NOT NULL THEN
      v_msg := 'No new photos from ' || to_char(v_moved_day, 'FMDy FMMM/FMDD') || ' — check the work before approving. ' || v_msg;
    END IF;
    -- A completed claim IS the poster's move — send them where the confirm
    -- action lives.
    v_link := '/posts?job=' || NEW.id::text;

  -- Helper started working (status -> in_progress)
  ELSIF NEW.status = 'in_progress'::job_status AND OLD.status IS DISTINCT FROM 'in_progress'::job_status THEN
    v_category := 'work_status';
    -- CHANGED 20261029160717 (audit 2026-10-29 A2-B12): auto_start_due_jobs
    -- sets in_progress at the start time whether or not the Helpr came. With
    -- no arrival recorded (theirs or the poster's word) the notice says so,
    -- never that work started.
    -- CHANGED 20261102235342 (Q2640): a job with no start time is started at the Central midnight that ENDS its day
    -- (20261102100421), so it has no start time to have passed; the notice says its day is over.
    IF NEW.helper_arrived_at IS NULL AND NEW.poster_confirmed_arrival_at IS NULL THEN
      IF NEW.start_time IS NULL THEN
        v_title := 'Job day ended';
        v_msg := v_helper_name || ' hasn''t checked in for "' || NEW.title || '", and its day is over. Open the job to message them or report a no-show.';
      ELSE
        v_title := 'Start time passed';
        v_msg := v_helper_name || ' hasn''t checked in for "' || NEW.title || '". Open the job to message them or report a no-show.';
      END IF;
    ELSE
      v_title := 'Work has started';
      v_msg := v_helper_name || ' has started working on "' || NEW.title || '"';
    END IF;

  ELSE
    RETURN NEW;
  END IF;

  -- CHANGED 20261108160000 (owner 11-08, F5): the in-app row is ALWAYS written. The poster's switch for the category
  -- ("Helpr on the way" = transit_updates, "Work status" = work_status) gates the PUSH only, which
  -- fan_out_push_on_notification already does through notification_type_pref_map. Before, a switch that was off
  -- skipped the row itself, so the notifications list had no record that the Helpr set out or arrived.
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (NEW.customer_id, v_title, v_msg, v_category, v_link, NEW.id);
  PERFORM public.log_notification(NEW.customer_id, v_category, 'in_app', 'sent', v_title, NEW.id);

  -- CHANGED 20261108160000 (F5/F6): on the way and arrived email under "Helpr on the way" (email_transit_updates),
  -- marked complete under "Work status" (email_work_status). send-notification-email reads the switch for the type,
  -- the email master switch, and refuses test and seed recipients; "Work has started" keeps its own path.
  IF v_category = 'transit_updates'
     OR (NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at AND NEW.helper_completed_at IS NOT NULL) THEN
    PERFORM public.send_notice_email(NEW.customer_id, v_title, v_msg, v_category, v_link, NEW.id);
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_poster_on_status_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_poster_on_status_change() TO service_role;
