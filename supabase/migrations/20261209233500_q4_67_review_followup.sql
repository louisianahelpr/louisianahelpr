-- Fix queue 1203, packet Q4-67, review follow-up (JOB-288, JOB-298, JOB-050).
--
-- JOB-288. create-payment now refuses a poster's plain release before the Helpr marked the job done, and
-- auto-release-payment pays an approval only on top of the Helpr's done. A job that already carries a poster stamp
-- and no Helpr stamp (written by the old path) was then held forever with nobody told: the stalled sweep, the Stuck
-- jobs list and its pay button all required BOTH stamps to be empty. auto-release-payment now files such a job on the
-- Stuck jobs list (job_completion_nudges.escalated_at) and alerts the admins under "Approved before the Helpr marked
-- it done". Here the list (admin_stalled_job_queue) and its open-alert rule (admin_queue_still_pending 'stalled-job',
-- admin_alert_close_rule) keep a job whose only stamp is the poster's.
--
-- JOB-298. notify_poster_on_status_change checks the Helpr's done before the status -> in_progress branch, so a
-- done on a job that was still 'accepted' tells the poster "<Helpr> marked the job complete" (with the email)
-- instead of "Work has started".
--
-- JOB-050. jobs_location_rederives_place also runs BEFORE INSERT: a new job with no parish gets it from its ZIP.
--
-- Every function is restated from its newest definition with only the marked lines changed:
--   jobs_location_rederives_place      20261012070813_job_address_rederives_zip_and_parish.sql
--   notify_poster_on_status_change     20261203233936_arrival_notice_says_when_the_poster_must_confirm.sql
--   admin_stalled_job_queue            20261115185124_stalled_queue_drops_finished_jobs.sql
--   admin_queue_still_pending          20261203191654_declutter_held_listings_reach_the_admin.sql
--   admin_alert_close_rule             20261203191654_declutter_held_listings_reach_the_admin.sql
--
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Applied 3x in PGlite.
-- Proof: src/test/pglite/q467ReviewFollowup.pglite.mjs (RED with NEW_MIGRATION=skip).

-- 1. JOB-050
CREATE OR REPLACE FUNCTION public.jobs_location_rederives_place()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_zip  text;
  v_city text;
  v_parts text[];
BEGIN
  -- CHANGED 20261209233500 (JOB-050): a new job whose parish the client did not send (its ZIP lookup failed or was
  -- still running at Post) gets it from its ZIP here, so it reaches the Helprs in that parish. A parish the client
  -- sent is kept. The ZIP is the one the post sent, else the trailing five digits of the address. A ZIP Louisiana
  -- does not have leaves parish NULL (zz_jobs_address_in_louisiana refuses an out-of-state ZIP before this runs).
  IF TG_OP = 'INSERT' THEN
    IF NEW.parish IS NOT NULL THEN
      RETURN NEW;
    END IF;
    v_zip := NULLIF(substring(COALESCE(NEW.zip_code, '') FROM '^\s*(\d{5})'), '');
    IF v_zip IS NULL THEN
      v_zip := substring(COALESCE(NEW.location, '') FROM '(\d{5})(?:-\d{4})?\s*$');
    END IF;
    IF v_zip IS NOT NULL THEN
      SELECT z.parish INTO NEW.parish FROM public.louisiana_zip_parishes z WHERE z.zip_code = v_zip;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.location IS NOT DISTINCT FROM OLD.location THEN
    RETURN NEW;
  END IF;
  -- Account deletion redacts the poster's money-carrying jobs (location :=
  -- NULL) and keeps the rest of the financial record: the Helpr's earnings
  -- export groups sales tax by parish. A redaction is not a move.
  IF NEW.location IS NULL THEN
    RETURN NEW;
  END IF;

  v_zip := substring(COALESCE(NEW.location, '') FROM '(\d{5})(?:-\d{4})?\s*$');
  IF v_zip IS NULL AND NEW.zip_code IS DISTINCT FROM OLD.zip_code THEN
    v_zip := NULLIF(substring(COALESCE(NEW.zip_code, '') FROM '^\s*(\d{5})'), '');
  END IF;

  NEW.zip_code := v_zip;
  IF v_zip IS NOT NULL THEN
    SELECT z.parish INTO NEW.parish FROM public.louisiana_zip_parishes z WHERE z.zip_code = v_zip;
    IF NOT FOUND THEN
      NEW.parish := NULL;
    END IF;
  ELSE
    -- "street, city, LA" or "street, city": the city is the segment before
    -- the last one when the last is a state, else the last.
    v_parts := regexp_split_to_array(COALESCE(NEW.location, ''), '\s*,\s*');
    IF cardinality(v_parts) >= 3 AND btrim(v_parts[cardinality(v_parts)]) ~* '^(la|louisiana)$' THEN
      v_city := v_parts[cardinality(v_parts) - 1];
    ELSIF cardinality(v_parts) >= 2 THEN
      v_city := v_parts[cardinality(v_parts)];
    END IF;
    NEW.parish := CASE WHEN v_city IS NULL THEN NULL ELSE public.get_parish_for_city(v_city) END;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_location_rederives_place() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zzzzzz_jobs_location_rederives_place ON public.jobs;
CREATE TRIGGER zzzzzz_jobs_location_rederives_place
  BEFORE INSERT OR UPDATE OF location ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_location_rederives_place();

-- 2. JOB-298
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
    v_title := v_helper_name || ' is on the way';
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

-- 3. JOB-288
CREATE OR REPLACE FUNCTION public.admin_stalled_job_queue(p_include_resolved boolean DEFAULT false)
 RETURNS TABLE(job_id uuid, title text, customer_id uuid, helper_id uuid, budget numeric, date_needed date, start_time time without time zone, estimated_hours numeric, status text, payment_status text, first_sent_at timestamp with time zone, second_sent_at timestamp with time zone, escalated_at timestamp with time zone, resolved_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    n.job_id,
    j.title,
    j.customer_id,
    j.helper_id,
    j.budget,
    -- Owner bug 11-03: a job in progress with an open SET continue day is dated by that day.
    coalesce(c.new_date, j.date_needed),
    CASE WHEN c.new_date IS NOT NULL THEN c.new_start_time ELSE j.start_time END,
    j.estimated_hours,
    j.status::text,
    j.payment_status::text,
    n.first_sent_at,
    n.second_sent_at,
    n.escalated_at,
    n.resolved_at
  FROM public.job_completion_nudges n
  JOIN public.jobs j ON j.id = n.job_id
  LEFT JOIN LATERAL (
    SELECT d.new_date, d.new_start_time, d.status
      FROM public.job_continue_days d
     -- 20261108214605 (owner #4): a day closed as 'lapsed' by a missed-return report also dates the row.
     WHERE d.job_id = j.id AND j.status = 'in_progress'
       AND ((d.status = 'set' AND d.closed_at IS NULL) OR d.status = 'lapsed')
     ORDER BY d.created_at DESC
     LIMIT 1
  ) c ON true
  WHERE n.escalated_at IS NOT NULL
    -- Server-side authorization: non-admins get no rows, not an error.
    AND public.has_role(auth.uid(), 'admin')
    AND (coalesce(p_include_resolved, false) OR n.resolved_at IS NULL)
    -- CHANGED 20261115185124 (Q2789): the open list (and its rail badge) holds only jobs still in the trap: in
    -- progress and neither side's done stamp on. A job finished after it was escalated stays in the history tab.
    AND (coalesce(p_include_resolved, false)
         OR (j.status::text = 'in_progress' AND j.helper_completed_at IS NULL))
    -- CHANGED 20261209233500 (JOB-288): a poster's stamp alone does not take a job out of the trap. A job the poster
    -- approved before the Helpr marked it done is never paid by auto-release-payment; it files it here so an admin can
    -- pay the Helpr (create-payment release, forPoster + stalled) or reach out.
    -- Owner bug 11-03 (lead): a job whose open SET day is today or still ahead (Central) is not stalled. It is left
    -- out of the queue and its rail badge; it comes back once that day passes without the job finishing.
    -- 20261108214605: a LAPSED day (reported missed) is never "still ahead": its report is the queue item.
    AND NOT (c.status = 'set' AND c.new_date IS NOT NULL AND c.new_date >= (now() AT TIME ZONE 'America/Chicago')::date)
  ORDER BY n.escalated_at ASC, n.job_id ASC;
$function$;
REVOKE ALL ON FUNCTION public.admin_stalled_job_queue(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_stalled_job_queue(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_queue_still_pending(p_rule text, p_ref jsonb, p_since timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := (p_ref ->> 'user_id')::uuid;
  v_job  uuid := (p_ref ->> 'job_id')::uuid;
BEGIN
  IF p_rule = 'ban-review' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.user_violations v
       WHERE v.action_taken = 'pending_ban_review'
         AND (v.user_id = v_user
              OR NOT EXISTS (SELECT 1 FROM public.profiles p
                              WHERE p.user_id = v.user_id AND p.is_seed IS TRUE)));

  ELSIF p_rule = 'idv-review' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.idv_status = 'manual_review'
         AND (p.user_id = v_user OR p.is_seed IS NOT TRUE))
      OR EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.user_id = v_user
         AND p.idv_status = 'failed'
         AND NOT EXISTS (SELECT 1 FROM public.admin_audit_log a
                          WHERE a.target_id = v_user::text
                            AND a.action IN ('manual_verify_user', 'idv_reject', 'request_id_reupload')
                            AND a.created_at > p_since));

  ELSIF p_rule = 'reported-user' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.reports r
       CROSS JOIN LATERAL (
         SELECT CASE WHEN r.reported_type = 'user' THEN r.reported_id
                     ELSE (SELECT a.helper_id FROM public.applications a WHERE a.id = r.reported_id) END AS subject) s
       WHERE r.status IN ('pending', 'new', 'investigating')
         AND r.reported_type IN ('user', 'application')
         AND s.subject IS NOT NULL
         AND (s.subject = v_user
              OR NOT EXISTS (SELECT 1 FROM public.profiles p
                              WHERE p.user_id = s.subject AND p.is_seed IS TRUE)));

  ELSIF p_rule = 'dispute-open' THEN
    -- The whole /admin?view=disputes queue (AdminDisputes.tsx): a job still
    -- 'disputed', or a decided dispute whose settlement has not executed
    -- ("Dispute stuck" is also sent for split_pending, a decided split).
    RETURN EXISTS (
      SELECT 1 FROM public.jobs j
       WHERE j.status = 'disputed'
         AND (j.id = v_job OR j.is_seed IS NOT TRUE))
      OR public.admin_queue_still_pending('dispute-unsettled', p_ref, p_since);

  ELSIF p_rule = 'dispute-unsettled' THEN
    -- AdminDisputes' unsettled read: decided, execution NULL or not 'executed'.
    RETURN EXISTS (
      SELECT 1 FROM public.disputes d
        LEFT JOIN public.jobs j ON j.id = d.job_id
       WHERE d.status = 'decided'
         AND coalesce(d.execution_status, '') <> 'executed'
         AND (d.job_id = v_job OR j.is_seed IS NOT TRUE));

  ELSIF p_rule = 'stalled-job' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.job_completion_nudges n
        LEFT JOIN public.jobs j ON j.id = n.job_id
       WHERE n.escalated_at IS NOT NULL
         AND n.resolved_at IS NULL
         -- CHANGED 20261115185124 (Q2789): only while the job is STILL in the trap, the sweep's own predicate
         -- (completionStalled, supabase/functions/_shared/stalledCompletion.ts): in progress and neither side's
         -- done stamp on. A job the two sides finished themselves, or one that left in_progress any other way
         -- (cancelled, disputed: its own queue), no longer waits on an admin here.
         AND j.status::text = 'in_progress'
         AND j.helper_completed_at IS NULL
         -- CHANGED 20261209233500 (JOB-288): a poster's stamp with no Helpr done still waits on an admin.
         AND (n.job_id = v_job OR j.is_seed IS NOT TRUE));

  -- 20261023143240: open while the job's approval escalation is open AND the job still waits on an approval
  -- (live, escrow held, no poster stamp); closes once an admin resolves it or the poster approves.
  ELSIF p_rule = 'approval-escalation' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.job_approval_escalations e
        JOIN public.jobs j ON j.id = e.job_id
       WHERE e.resolved_at IS NULL
         AND j.status::text IN ('in_progress', 'revision_requested', 'accepted')
         AND j.payment_status::text = 'escrow'
         AND j.poster_completed_at IS NULL
         AND (e.job_id = v_job OR j.is_seed IS NOT TRUE));

  -- 20261030221720: open while any real ticket is pending, the queue the Support tab's Pending filter shows; closes once
  -- every one is resolved. A guest has no account, so a nil reporter keeps it open; a seed or test reporter never does.
  ELSIF p_rule = 'support-ticket' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.reports r
        LEFT JOIN public.profiles p ON p.user_id = r.reporter_id
       WHERE r.reported_type = 'support'
         AND r.status = 'pending'
         AND p.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(r.reporter_id));

  -- Q1324 (20261006030849): still pending while any ban settlement review is
  -- open; closes once every review is confirmed or lifted.
  ELSIF p_rule = 'ban-settlement-review' THEN
    RETURN EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.review_state = 'open');

  -- Rentals slice 3: open while any property's ownership proof waits.
  ELSIF p_rule = 'rentals-ownership-review' THEN
    -- Test (seed) owners never hold a real alert open (as idv-review and the job
    -- rules); a LEFT JOIN, so an owner with no profile row keeps it open.
    RETURN EXISTS (SELECT 1 FROM public.rental_properties rp
                     LEFT JOIN public.profiles p ON p.user_id = rp.owner_id
                    WHERE rp.ownership_status = 'pending_review' AND p.is_seed IS NOT TRUE);

  -- Landlord ID (20261019051407): open while any landlord's ID photo waits;
  -- test (seed) landlords never hold a real alert open, as the rule above.
  ELSIF p_rule = 'rentals-landlord-id-review' THEN
    RETURN EXISTS (SELECT 1 FROM public.landlord_id_reviews lr
                     LEFT JOIN public.profiles p ON p.user_id = lr.user_id
                    WHERE lr.status = 'pending_review' AND p.is_seed IS NOT TRUE);

  -- CHANGED 20261203191654 (DEC-568): open while any real listing is held for an admin (flagged, or its check failed
  -- 3 times with no result); a seed listing or a test account's never holds it open.
  ELSIF p_rule = 'declutter-held-listings' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.declutter_items i
        JOIN public.declutter_item_private pv ON pv.item_id = i.id
       WHERE i.status = 'pending_review'
         AND (pv.ai_flag_reason IS NOT NULL OR (pv.ai_checked_at IS NULL AND pv.ai_check_attempts >= 3))
         AND NOT coalesce(i.is_seed, false)
         AND NOT public.is_test_subject(i.seller_id));

  ELSIF p_rule = 'stuck-payment' THEN
    RETURN public.ops_alert_condition('detect_stuck_payments', '{}'::jsonb, p_since, false);

  -- Q355 part 2 (20260926035647): the posts that name no queue. Each asks
  -- about every subject the item was raised for (admin_alert_subjects).
  ELSIF p_rule = 'notice' THEN
    -- Informational: nothing to act on.
    RETURN false;

  ELSIF p_rule IN ('money-held', 'arrival-unconfirmed') THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
                    WHERE s.job_id IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
        JOIN public.jobs j ON j.id = s.job_id
       WHERE j.is_seed IS NOT TRUE
         AND CASE p_rule
               WHEN 'money-held' THEN
                 j.payment_status IN ('escrow', 'payout_pending')
                 -- a group job released before every roster member was paid
                 OR (j.is_group_job IS TRUE AND j.payment_status = 'released'
                     AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                                  WHERE g.job_id = j.id AND g.helper_id IS NOT NULL
                                    AND NOT EXISTS (SELECT 1 FROM public.payout_transfers pt
                                                     WHERE pt.job_id = j.id AND pt.helper_id = g.helper_id
                                                       AND pt.status IN ('pending', 'paid'))))
               ELSE j.status IN ('accepted', 'in_progress')
                    AND j.helper_arrived_at IS NOT NULL
                    AND j.poster_confirmed_arrival_at IS NULL
             END);

  ELSIF p_rule IN ('restriction-review', 'repeat-offender', 'low-rating') THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
                    WHERE s.user_id IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
        JOIN public.profiles p ON p.user_id = s.user_id
       WHERE p.is_seed IS NOT TRUE
         -- a moderation DECISION on the person after the alert is the review
         AND NOT EXISTS (SELECT 1 FROM public.admin_audit_log a
                          WHERE a.target_id = s.user_id::text
                            AND a.action IN ('set_ban_status', 'ban_user', 'unban_user', 'reverse_auto_ban',
                                             'reverse_violation', 'restrict_applications', 'formal_warning',
                                             'final_warning', 'auto_suspend_3_strikes', 'confirm_message_ban',
                                             'dismiss_message_ban_review')
                            AND a.created_at > s.alerted_at)
         AND CASE p_rule
               WHEN 'restriction-review' THEN
                 p.ban_status = 'temp_banned'
                 AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())
               WHEN 'repeat-offender' THEN
                 coalesce(p.ban_status, '') NOT IN ('banned', 'permanently_banned')
               ELSE EXISTS (SELECT 1 FROM public.user_violations v
                             WHERE v.user_id = s.user_id AND v.violation_type = 'low_ratings')
             END);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_queue_still_pending(text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_queue_still_pending(text, jsonb, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_alert_close_rule(p_title text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT r.rule
    FROM (VALUES
      ('ban review needed',                         'ban-review'),
      ('identity verification needs review',        'idv-review'),
      ('user flagged',                              'reported-user'),
      ('dispute escalated',                         'dispute-open'),
      ('escalated dispute overdue',                 'dispute-open'),
      ('dispute stuck — escrow cannot auto-settle', 'dispute-open'),
      ('dispute split did not settle',              'dispute-unsettled'),
      ('job stalled — nobody marked it done',       'stalled-job'),
      ('stuck payment — webhook may be failing',    'stuck-payment'),
      ('payout blocked — ',                          'money-held'),
      ('scheduled payout failed',                   'money-held'),
      ('transfer failed',                           'money-held'),
      ('arrival not confirmed in ',                 'arrival-unconfirmed'),
      ('arrival near a wrong pin not confirmed',    'arrival-unconfirmed'),
      ('auto-restricted (',                         'restriction-review'),
      ('repeat offender: ',                         'repeat-offender'),
      ('low rating alert',                          'low-rating'),
      -- 20261031152136: one daily summary replaces the one-by-one notice.
      ('new member summary',                        'notice'),
      ('dispute auto-resolved',                     'notice'),
      -- Q1324: an account banned on a card / bank match waits for an admin.
      ('ban settlement review',                     'ban-settlement-review'),
      -- Rentals slice 3: a landlord's ownership proof waits for an admin.
      ('ownership proof waits for review',          'rentals-ownership-review'),
      -- Landlord ID (20261019051407): a landlord's photo ID waits for an admin.
      ('landlord id waits for review',              'rentals-landlord-id-review'),
      -- 20261023143240: a job whose poster did not approve in time waits for Helpr support.
      ('job waiting on approval',                   'approval-escalation'),
      -- 20261030221720: a support ticket waits for an answer.
      ('new support message',                       'support-ticket'),
      -- CHANGED 20261203191654 (DEC-568): a Declutter listing held for an admin.
      ('declutter listings waiting for you',        'declutter-held-listings'),
      -- CHANGED 20261209233500 (JOB-288): auto-release-payment files a job the poster approved before the Helpr
      -- marked it done on the Stuck jobs list, under this title.
      ('approved before the helpr marked it done',  'stalled-job')
    ) AS r(prefix, rule)
   WHERE public.ops_alert_normalise(p_title) LIKE r.prefix || '%'
   LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.admin_alert_close_rule(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_alert_close_rule(text) TO service_role;
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_read_only_user') THEN
    GRANT EXECUTE ON FUNCTION public.admin_alert_close_rule(text) TO supabase_read_only_user;
  END IF;
END
$grant$;
