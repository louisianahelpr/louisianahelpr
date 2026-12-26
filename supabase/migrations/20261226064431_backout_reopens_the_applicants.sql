-- When a booked job goes back to open (jobs audit 12-25: JOBS-12, 13, 02, 04, 14).
--
-- JOBS-12. complete_job_accept closed every other applicant as 'rejected' the moment a Helpr accepted. When that Helpr
-- then backed out, the job reopened but those people stayed closed for good: accept_application refused them
-- (application_not_pending), apply_to_job refused them (Already applied), and the poster was told to "pick someone new
-- from your applicants". Now that close says why (closed_reason 'filled') and one trigger on jobs puts exactly those
-- applications back to 'pending' whenever a booked job reopens, whichever path reopened it (the Helpr's cancel or
-- abort, a no-show report, the 2-hour repost, a ban, a block, a returned bank payment). The payment is not touched:
-- it stays held on the job, so the poster picks someone else without paying again.
--   Not reopened: an applicant the poster passed on, one whose offer lapsed or was withdrawn, the Helpr who left, and
--   anyone blocked either way or banned since.
--   Each person put back is told once ("This job is open again"), unless the start has passed (nobody can be hired
--   until the poster picks a new date, and jobs_open_edit_tells_applicants tells them about that date) or the job is
--   not paid for.
-- JOBS-13. The back-out email said "It's open to everyone again" after the start had passed, whether the Helpr had
-- accepted or never answered. It now says the one thing to do: pick a new date (with the deadline where one is running).
-- Before that it says how many applicants can still be hired. job_reopen_state and backout_notice_text_now are the
-- messages branch's (20261226052718, MSG-01), restated here with an "any day this week" job read on its days left, and
-- record_backout_notice carries that branch's three changes word for word, so either order of landing keeps both.
-- JOBS-02. "Any day this week" lost its other days when an offer was SENT, and a hire on the day the Helpr picked moved
-- the first day too. The whole window (first day, time, last day) is kept aside until the Helpr accepts, and comes back
-- (with the listing's expiry) when the offer is declined, expires or is withdrawn.
-- WITHDRAW. rpc_poster_withdraw_offer was refused on every paid job ("Posters may not modify jobs.helper_id once
-- checkout has opened"): the poster money lock lets a server function unassign only under its flag, which it never set.
-- JOBS-04. helper_abort_job said "nothing was charged" about a charged card.
-- JOBS-14. confirm_job_continue_day took "I'll be there" for a day already gone.
--
-- Proof: src/test/pglite/backoutReopensApplicants.pglite.mjs. Replay-safe: every statement can run again.

-- 1. The reason.
ALTER TABLE public.applications DROP CONSTRAINT IF EXISTS applications_closed_reason_check;
ALTER TABLE public.applications ADD CONSTRAINT applications_closed_reason_check
  CHECK (closed_reason IS NULL OR closed_reason IN ('job_cancelled', 'party_blocked', 'offer_expired', 'not_confirmed', 'no_show', 'helper_cancelled', 'offer_withdrawn', 'filled'));

-- 2. The accept writes it.

CREATE OR REPLACE FUNCTION public.complete_job_accept(p_job_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_job  record;
  v_name text;
  v_done boolean;
  v_split boolean;
BEGIN
  -- Q1187: this UPDATE is the accept, so jobs_award_gate lets it confirm the
  -- job (app.accept_rpc). On for this one statement only: cleared before
  -- anything else runs, so no other write in the transaction inherits it.
  PERFORM set_config('app.accept_rpc', '1', true);
  UPDATE public.jobs
     SET helper_confirmed_at = now(),
         response_deadline = NULL
   WHERE id = p_job_id
     AND status = 'accepted'
     AND helper_id IS NOT NULL
     AND helper_confirmed_at IS NULL
     AND (response_deadline IS NULL OR response_deadline > now())
     -- the server path (the profiles trigger) skips enforce_job_funded_before_award
     AND public.job_payment_is_funded(payment_status::text)
  RETURNING id, helper_id, customer_id, title, series_split_ok, is_recurring, parent_job_id INTO v_job;
  -- FOUND before the PERFORM below, which would reset it.
  v_done := FOUND;
  PERFORM set_config('app.accept_rpc', '0', true);
  IF NOT v_done THEN
    RETURN false;
  END IF;

  -- The other applicants learn the spot is taken (reject_other_applications_on_accept's rule).
  -- JOB-500 / JOB-501 (audit 12-03): on a series parent whose days may be split (series_split_ok), the first hire
  -- takes the first visit, not the series. The other applicants stay pending, so the poster can still offer them the
  -- open dates, and a Helpr who already holds dates or has an offer keeps them; each is told the first visit is
  -- filled instead of "not selected". Any other job: unchanged.
  v_split := COALESCE(v_job.series_split_ok, false) AND COALESCE(v_job.is_recurring, false) AND v_job.parent_job_id IS NULL;
  IF v_split THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT a.helper_id, 'First visit filled',
           'The first visit of "' || COALESCE(v_job.title, 'the job') || '" is filled. You may still be offered other dates.',
           -- Their Working list: the parent opens for them once they hold a date or have an offer (below).
           'job_updates', '/jobs', p_job_id
      FROM public.applications a
     WHERE a.job_id = p_job_id
       AND a.helper_id IS DISTINCT FROM v_job.helper_id
       AND a.status = 'pending';
  ELSE
    UPDATE public.applications
       -- CHANGED 20261226064431 (JOBS-12): the close says why, so reopen_filled_applications can put them back.
       SET status = 'rejected', closed_reason = 'filled', updated_at = now()
     WHERE job_id = p_job_id
       AND helper_id IS DISTINCT FROM v_job.helper_id
       AND status = 'pending'
       -- JOB-501: a Helpr who holds a future date of this series, or has a date offer on it, is never turned down.
       AND NOT EXISTS (SELECT 1 FROM public.series_visit_holds h
                        WHERE h.parent_job_id = p_job_id AND h.helper_id = applications.helper_id AND h.visit_date >= (now() AT TIME ZONE 'America/Chicago')::date)
       AND NOT EXISTS (SELECT 1 FROM public.series_date_offers o
                        WHERE o.parent_job_id = p_job_id AND o.helper_id = applications.helper_id);
  END IF;

  IF v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'Your Helpr') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_job.helper_id;
    v_name := COALESCE(v_name, 'Your Helpr');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      v_name || ' accepted your offer',
      v_name || ' accepted "' || COALESCE(v_job.title, 'your job') || '". You''re all set.',
      'job_updates',
      '/posts?job=' || p_job_id::text,
      p_job_id
    );
  END IF;
  RETURN true;
END;
$fn$;

REVOKE ALL ON FUNCTION public.complete_job_accept(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_job_accept(uuid) TO service_role;

-- 3. "This job was filled" keeps its words: 'filled' is the close that used to carry no reason.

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
    -- CHANGED 20261207173930 (FTU-0245): "Next: review and pick a Helpr" opens that job's applicants, not only its card.
    v_link := '/posts?job=' || NEW.job_id::text || '&applicants=1';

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
    ELSIF (NEW.closed_reason IS NULL OR NEW.closed_reason = 'filled') AND job_helper IS NOT NULL AND NEW.helper_id IS DISTINCT FROM job_helper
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

-- 4. A booked job that reopens gives its other applicants back.
CREATE OR REPLACE FUNCTION public.reopen_filled_applications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_app record;
  v_tell boolean;
BEGIN
  -- A series visit is offered inside its series, never picked from applicants.
  IF NEW.parent_job_id IS NOT NULL OR NEW.customer_id IS NULL THEN
    RETURN NULL;
  END IF;
  v_tell := public.job_payment_is_listed(NEW.payment_status)
    AND (NEW.date_needed IS NULL
         OR public.job_offer_cutoff(COALESCE(NEW.date_window_end, NEW.date_needed), NEW.start_time) > now());
  FOR v_app IN
    UPDATE public.applications a
       SET status = 'pending', closed_reason = NULL
     WHERE a.job_id = NEW.id
       AND a.status = 'rejected'
       AND a.closed_reason = 'filled'
       AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                        WHERE (b.blocker_id = a.helper_id AND b.blocked_id = NEW.customer_id)
                           OR (b.blocker_id = NEW.customer_id AND b.blocked_id = a.helper_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles p
                        WHERE p.user_id = a.helper_id AND p.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                          AND (p.ban_status <> 'temp_banned' OR p.auto_suspended_until IS NULL OR p.auto_suspended_until > now()))
    RETURNING a.helper_id
  LOOP
    IF v_tell THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (v_app.helper_id, 'This job is open again',
              '"' || COALESCE(NEW.title, 'A job you applied to') || '" is open again and your application is back in. You don''t need to do anything. If you can''t do it now, withdraw your application.',
              'job_updates', '/jobs?job=' || NEW.id::text, NEW.id);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.reopen_filled_applications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_filled_applications() TO service_role;

-- Named to run before trg_jobs_record_backout_notice (triggers run in name order), whose email counts who is waiting.
DROP TRIGGER IF EXISTS trg_jobs_a_reopen_filled_applications ON public.jobs;
CREATE TRIGGER trg_jobs_a_reopen_filled_applications
  AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW
  WHEN (NEW.status::text = 'open' AND OLD.status::text IS DISTINCT FROM 'open')
  EXECUTE FUNCTION public.reopen_filled_applications();

-- Jobs booked before this migration closed the others with no reason. After an accept nobody is left to decline, so a
-- no-reason close at or after the accept is this one. (Live on 12-26: 0 such rows; this covers a hire made before the
-- deploy.) The status does not change, so nobody is told anything.
UPDATE public.applications a
   SET closed_reason = 'filled'
  FROM public.jobs j
 WHERE j.id = a.job_id
   AND j.status::text IN ('accepted', 'in_progress', 'revision_requested')
   AND j.helper_id IS NOT NULL
   AND j.helper_confirmed_at IS NOT NULL
   AND a.helper_id IS DISTINCT FROM j.helper_id
   AND a.status = 'rejected'
   AND a.closed_reason IS NULL
   AND a.decline_reason IS NULL
   AND a.updated_at >= j.helper_confirmed_at;

-- 5. The back-out email. First, one rule each for "can this day still be booked" and "what can the poster do now".

-- accept_application_at_suggested_time's floor: a day (at its time, or its end when none is set) 2 hours away or more.
CREATE OR REPLACE FUNCTION public.job_day_can_be_booked(p_day date, p_start time without time zone)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  SELECT COALESCE(((p_day + COALESCE(p_start, '23:59'::time)) AT TIME ZONE 'America/Chicago') >= now() + interval '2 hours', false);
$fn$;
REVOKE ALL ON FUNCTION public.job_day_can_be_booked(date, time without time zone) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_day_can_be_booked(date, time without time zone) TO service_role;

CREATE OR REPLACE FUNCTION public.job_reopen_state(p_job uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT CASE
           WHEN j.payment_status = 'failed' THEN 'unpaid'
           -- accept_application's rule (Q1889): past it, nobody else can be hired for this start.
           WHEN public.job_offer_cutoff(j.date_needed, j.start_time) <= now() + interval '15 minutes' THEN 'late'
           ELSE 'open'
         END
    -- ADDED 20261226064431 (JOBS-13): an "any day this week" job is judged by its last day while that can be booked.
    FROM (SELECT x.payment_status, x.start_time,
                 CASE WHEN public.job_day_can_be_booked(x.date_window_end, x.start_time) THEN x.date_window_end ELSE x.date_needed END AS date_needed
            FROM public.jobs x WHERE x.id = p_job) j;
$fn$;
REVOKE ALL ON FUNCTION public.job_reopen_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_reopen_state(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.backout_notice_text_now(p_kind text, p_actor text, p_title text, p_visit_date date, p_state text)
RETURNS TABLE (title text, message text)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  SELECT t.title,
         CASE
           -- One visit of a series: only the "offer that date to someone new" line can be out of date.
           WHEN p_visit_date IS NOT NULL AND p_state = 'late'
             THEN replace(t.message, ' Offer that date to someone new.', ' It''s too late to find someone else for that day.')
           WHEN p_visit_date IS NOT NULL THEN t.message
           -- The same sentences as expire_unanswered_offers' bell notice.
           WHEN p_kind = 'offer_expired' AND p_state = 'unpaid'
             THEN 'Your payment for "' || COALESCE(p_title, 'your job') || '" didn''t go through before the offer ran out, so nobody was hired. Open the job to pay again.'
           WHEN p_kind = 'offer_expired' AND p_state = 'late'
             THEN 'Your Helpr didn''t answer in time for "' || COALESCE(p_title, 'your job') || '", and it''s too late to hire someone else for that time. Pick a new date to keep it.'
           -- ADDED 20261226064431 (JOBS-13): "we reposted it to other Helprs" is as untrue then.
           WHEN p_kind = 'helper_unconfirmed' AND p_state = 'late'
             THEN COALESCE(p_actor, 'Your Helpr') || ' didn''t confirm "' || COALESCE(p_title, 'your job') || '", and it''s too late to hire someone else for that time. Pick a new date to keep it.'
           WHEN p_state = 'unpaid'
             THEN replace(t.message, ' It''s open to everyone again.', ' Your payment for it didn''t go through, so nobody can be hired yet. Open the job to pay again.')
           WHEN p_state = 'late'
             THEN replace(t.message, ' It''s open to everyone again.', ' It''s too late to hire someone else for that time. Pick a new date to keep it.')
           ELSE t.message
         END
    FROM public.backout_notice_text(p_kind, p_actor, p_title, p_visit_date) AS t;
$fn$;
REVOKE ALL ON FUNCTION public.backout_notice_text_now(text, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backout_notice_text_now(text, text, text, date, text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_backout_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_kind text;
  v_recipient uuid;
  v_actor uuid;
  v_actor_name text;
  v_link text;
  v_text record;
  v_support boolean := false;
  v_visit date;
  v_member uuid;
  v_waiting integer;
  v_job record;
BEGIN
  -- CHANGED 20261221203010 (JOB-419): a series visit files the same notices as a one-off job; its words name the date.
  IF OLD.parent_job_id IS NOT NULL THEN
    v_visit := OLD.date_needed;
  END IF;
  -- A10 (20261017073146): a setup job the Declutter seller's backing out
  -- cancelled is not the poster's cancel; declutter_refund_cancels_setup_jobs
  -- tells the Helpr itself, in the right words (lh-silent-failure review of
  -- c57d948d0 #2: this said "<poster> cancelled").
  IF COALESCE(current_setting('app.declutter_seller_fault_cancel', true), '') = 'on' THEN
    RETURN NULL;
  END IF;

  -- ADDED 20261221203010 (JOB-419): a crew has no lead (Q407), so its cancel is read from the roster: every hired
  -- member who accepted gets "Don't go." and the email. A member leaving is told by its own functions (Q1409).
  IF OLD.is_group_job IS TRUE THEN
    IF NEW.status::text IS DISTINCT FROM 'cancelled' OR OLD.status::text NOT IN ('open', 'accepted', 'in_progress') THEN
      RETURN NULL;
    END IF;
    v_actor := COALESCE(NEW.cancelled_by, OLD.customer_id);
    IF NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.customer_id THEN
      v_actor_name := 'Helpr support';
    ELSE
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_actor_name
        FROM public.profiles p WHERE p.user_id = v_actor;
    END IF;
    SELECT * INTO v_text FROM public.backout_notice_text('poster_cancelled', v_actor_name, OLD.title, v_visit);
    FOR v_member IN
      SELECT g.helper_id
        FROM public.group_job_helpers g
       WHERE g.job_id = OLD.id
         AND g.helper_id IS NOT NULL
         AND g.helper_confirmed_at IS NOT NULL
         AND g.helper_id IS DISTINCT FROM NEW.cancelled_by
    LOOP
      INSERT INTO public.backout_notices (job_id, user_id, actor_name, backout_kind)
      VALUES (OLD.id, v_member, v_actor_name, 'poster_cancelled');
      IF COALESCE(current_setting('app.cancel_notice_emailed', true), '') IS DISTINCT FROM OLD.id::text THEN -- MSG-06
        PERFORM public.send_backout_email(v_member, OLD.id, v_text.title, v_text.message, '/jobs?job=' || OLD.id::text);
      END IF;
    END LOOP;
    RETURN NULL;
  END IF;

  IF OLD.helper_id IS NOT NULL AND NEW.helper_id IS NULL
     AND OLD.status::text IN ('accepted', 'in_progress') AND NEW.status::text = 'open' THEN
    -- The booked (or offered) Helpr is off the job and it reopened.
    v_recipient := OLD.customer_id;
    v_actor := OLD.helper_id;
    v_kind := CASE
      WHEN COALESCE(current_setting('app.repost_unconfirmed', true), '') = '1' THEN 'helper_unconfirmed'
      -- A2-B15: the poster reopened it themself (a no-show report, a block):
      -- nobody backed out on them, so they get no notice about their own act.
      WHEN auth.uid() IS NOT NULL AND auth.uid() = OLD.customer_id THEN NULL
      WHEN OLD.helper_confirmed_at IS NOT NULL THEN 'helper_cancelled'
      WHEN auth.uid() IS NOT DISTINCT FROM OLD.helper_id THEN 'offer_declined'
      ELSE 'offer_expired' END;
    IF v_kind IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF OLD.direct_offer_status = 'pending' AND NEW.direct_offer_status IN ('declined', 'expired')
     AND OLD.offered_to_helper_id IS NOT NULL
     -- Q2131: "<Helpr> declined your offer ... open to everyone again" only
     -- about a funded job (the notification row says "was declined." alone).
     AND public.job_payment_is_listed(NEW.payment_status) THEN
    -- Q2132: a ban's settlement closes a pending offer TO the banned account
    -- as 'declined'. The Helpr declined nothing; the poster's own notification
    -- ("can no longer use Louisiana Helpr, so the offer is closed") says what
    -- happened, so no "declined your offer" banner or email.
    IF NEW.direct_offer_status = 'declined' AND EXISTS (
         SELECT 1 FROM public.profiles bp
          WHERE bp.user_id = OLD.offered_to_helper_id
            AND bp.ban_status IN ('banned', 'permanently_banned')) THEN
      RETURN NULL;
    END IF;
    v_recipient := OLD.customer_id;
    v_actor := OLD.offered_to_helper_id;
    v_kind := CASE WHEN NEW.direct_offer_status = 'declined' THEN 'offer_declined' ELSE 'offer_expired' END;
  ELSIF NEW.status::text = 'cancelled' AND OLD.status::text IN ('accepted', 'in_progress')
     AND OLD.helper_id IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.helper_id
     -- JOB-437: only a Helpr who ACCEPTED is told "Don't go." (banner, email, 2-hourly pushes). An offeree who never
     -- answered already gets poster_cancel_job's "...before you accepted it" row.
     AND OLD.helper_confirmed_at IS NOT NULL THEN
    v_recipient := OLD.helper_id;
    v_actor := COALESCE(NEW.cancelled_by, OLD.customer_id);
    v_kind := 'poster_cancelled';
    -- Walk 3 (2026-12-01): somebody who is neither the poster nor the Helpr
    -- cancelled it (support, from the admin tools). The Helpr is told it was
    -- Helpr support, never the staff member's first name.
    v_support := NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.customer_id;
  ELSE
    RETURN NULL;
  END IF;

  IF v_recipient IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_support THEN
    v_actor_name := 'Helpr support';
  ELSE
    SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_actor_name
      FROM public.profiles p WHERE p.user_id = v_actor;
  END IF;

  INSERT INTO public.backout_notices (job_id, user_id, actor_name, backout_kind)
  VALUES (OLD.id, v_recipient, v_actor_name, v_kind);

  v_link := CASE WHEN v_recipient = OLD.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || OLD.id::text;
  -- ADDED 20261226052718 (MSG-01): the words follow the job: pay again, or pick a new date, not always "open to everyone".
  SELECT * INTO v_text FROM public.backout_notice_text_now(v_kind, v_actor_name, OLD.title, v_visit, public.job_reopen_state(OLD.id));
  IF v_visit IS NULL AND v_recipient = OLD.customer_id THEN
    IF v_kind = 'helper_cancelled' AND NEW.no_show_reported_at IS NOT NULL
       AND NEW.no_show_reported_at IS DISTINCT FROM OLD.no_show_reported_at THEN
      -- ADDED 20261226064431 (JOBS-13): they left after the start (helper_cancel_booking and helper_abort_job stamp the
      -- marker then), so the 24 hours to pick a new date are running, and the email says until when, as the bell does.
      v_text.message := COALESCE(v_actor_name, 'Your Helpr') || ' cancelled "' || COALESCE(OLD.title, 'your job')
        || '" and won''t be coming. ' || public.pick_new_date_by_words(now());
    ELSIF public.job_reopen_state(OLD.id) = 'open' THEN
      -- The row as it is now: trg_jobs_a_restore_held_date_window may have given an "any day this week" job its days back.
      SELECT j.date_needed, j.start_time, j.date_window_end INTO v_job FROM public.jobs j WHERE j.id = OLD.id FOR SHARE;
      IF v_job.date_window_end IS NOT NULL
         AND public.job_offer_cutoff(v_job.date_needed, v_job.start_time) <= now() + interval '15 minutes' THEN
        v_text.message := replace(v_text.message, ' It''s open to everyone again.',
          ' The days left, through ' || to_char(v_job.date_window_end, 'FMDy, FMMon FMDD') || ', are open to everyone again.');
      END IF;
      -- ADDED 20261226064431 (JOBS-12): the applicants who can be hired now, those trg_jobs_a_reopen_filled_applications
      -- just put back included: accept_application's rule for the job's own time, accept_application_at_suggested_time's
      -- for a day they offered.
      SELECT count(*) INTO v_waiting FROM public.applications a
       WHERE a.job_id = OLD.id AND a.status = 'pending'
         AND CASE WHEN a.suggested_date IS NULL
                  THEN COALESCE(public.job_offer_cutoff(v_job.date_needed, v_job.start_time) > now() + interval '15 minutes', true)
                  ELSE public.job_day_can_be_booked(a.suggested_date, COALESCE(a.suggested_start_time, v_job.start_time)) END;
      IF v_waiting > 0 THEN
        v_text.message := v_text.message || CASE WHEN v_waiting = 1 THEN ' 1 person who applied is still waiting for you to pick.'
          ELSE ' ' || v_waiting || ' people who applied are still waiting for you to pick.' END;
      END IF;
    END IF;
  END IF;
  -- ADDED 20261226052718 (MSG-06): the cancel that set this emails its own notice, which says "Don't go." and the pay.
  IF v_kind = 'poster_cancelled' AND COALESCE(current_setting('app.cancel_notice_emailed', true), '') = OLD.id::text THEN
    RETURN NULL;
  END IF;
  PERFORM public.send_backout_email(v_recipient, OLD.id, v_text.title, v_text.message, v_link);
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.record_backout_notice() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_backout_notice() TO service_role;

-- 6. The other days of an "any day this week" job, kept aside while an offer is out. Server only: no client reads it.
CREATE TABLE IF NOT EXISTS public.job_held_date_windows (
  job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  -- The window as the poster set it.
  first_day date NOT NULL,
  first_start time without time zone,
  window_end date NOT NULL,
  -- The day and time the offer is for: given back only while the job is still on them.
  offered_day date NOT NULL,
  offered_start time without time zone,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.job_held_date_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.job_held_date_windows FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.job_held_date_windows TO service_role;
COMMENT ON TABLE public.job_held_date_windows IS 'JOBS-02: the "any day this week" window of a job whose offer is out, given back if the offer ends without an accept. Written only by clear_job_date_window and accept_application_at_suggested_time; read by restore_held_date_window.';
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END;
$gate$;


CREATE OR REPLACE FUNCTION public.clear_job_date_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  -- A booked (or cancelled, done...) job's day is locked (schedule_locked, 20261018024950): a window can never be
  -- added to it or moved on it, by anyone.
  IF NEW.date_window_end IS NOT NULL
     AND NEW.date_window_end IS DISTINCT FROM OLD.date_window_end
     AND OLD.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'schedule_locked: a window cannot be added to a job that is not open (job_id=%)', OLD.id
      USING ERRCODE = '22023';
  END IF;
  -- A job booked from an agreed quote (book_accepted_quote) keeps the quote's day: no window is added to it later.
  IF NEW.date_window_end IS NOT NULL
     AND OLD.date_window_end IS NULL
     AND EXISTS (SELECT 1 FROM public.job_quote_requests r WHERE r.job_id = OLD.id) THEN
    RAISE EXCEPTION 'window_not_allowed: a job booked from a quote keeps its day (job_id=%)', OLD.id
      USING ERRCODE = '22023';
  END IF;
  IF NEW.date_window_end IS NOT NULL
     AND OLD.date_window_end IS NOT NULL
     AND (NEW.date_needed IS DISTINCT FROM OLD.date_needed OR NEW.status IS DISTINCT FROM 'open') THEN
    -- ADDED 20261226064431 (JOBS-02): an offer is not a booking yet, so its other days are kept aside.
    IF OLD.status::text = 'open' AND NEW.status::text = 'accepted' AND NEW.helper_confirmed_at IS NULL
       AND NEW.date_needed IS NOT DISTINCT FROM OLD.date_needed THEN
      INSERT INTO public.job_held_date_windows (job_id, first_day, first_start, window_end, offered_day, offered_start)
      VALUES (NEW.id, NEW.date_needed, NEW.start_time, OLD.date_window_end, NEW.date_needed, NEW.start_time)
      ON CONFLICT (job_id) DO UPDATE SET first_day = EXCLUDED.first_day, first_start = EXCLUDED.first_start, window_end = EXCLUDED.window_end,
        offered_day = EXCLUDED.offered_day, offered_start = EXCLUDED.offered_start, created_at = now()
        -- An offer at the Helpr's own time on the same day already kept the poster's time (accept_application_at_suggested_time).
        WHERE (job_held_date_windows.offered_day, job_held_date_windows.offered_start) IS DISTINCT FROM (EXCLUDED.offered_day, EXCLUDED.offered_start);
    END IF;
    NEW.date_window_end := NULL;
  ELSIF OLD.status::text = 'accepted'
     AND (NEW.status::text NOT IN ('accepted', 'open')
          OR (OLD.helper_confirmed_at IS NULL AND NEW.helper_confirmed_at IS NOT NULL)) THEN
    -- Accepted, cancelled or started: the other days are gone for good. Back to open: restore_held_date_window.
    DELETE FROM public.job_held_date_windows h WHERE h.job_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.clear_job_date_window() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_job_date_window() TO service_role;

-- The offer ended with a no, ran out or was taken back: the first day, the time and the other days come back together,
-- and enforce_job_expiry_floor takes the listing to the last day again. A second UPDATE on the reopened row, not a change
-- to the ending one: that one runs as the Helpr or the poster, who may not move a booked job's day.
CREATE OR REPLACE FUNCTION public.restore_held_date_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_held public.job_held_date_windows%ROWTYPE;
BEGIN
  SELECT * INTO v_held FROM public.job_held_date_windows h WHERE h.job_id = NEW.id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- Still on the offered day (nobody moved it since), and the last day can still be booked.
  IF OLD.helper_confirmed_at IS NULL AND NEW.helper_id IS NULL AND NEW.date_window_end IS NULL
     AND NEW.date_needed = v_held.offered_day AND NEW.start_time IS NOT DISTINCT FROM v_held.offered_start
     AND public.job_day_can_be_booked(v_held.window_end, v_held.first_start) THEN
    UPDATE public.jobs
       SET date_needed = v_held.first_day, start_time = v_held.first_start, date_window_end = v_held.window_end
     WHERE id = NEW.id AND status = 'open' AND helper_id IS NULL;
  END IF;
  -- After the UPDATE: jobs_open_edit_tells_applicants reads the row to know this is not the poster's edit.
  DELETE FROM public.job_held_date_windows h WHERE h.job_id = NEW.id;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.restore_held_date_window() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_held_date_window() TO service_role;

-- Named to run before trg_jobs_record_backout_notice, whose email reads the days left.
DROP TRIGGER IF EXISTS trg_jobs_a_restore_held_date_window ON public.jobs;
CREATE TRIGGER trg_jobs_a_restore_held_date_window
  AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW
  WHEN (NEW.status::text = 'open' AND OLD.status::text = 'accepted')
  EXECUTE FUNCTION public.restore_held_date_window();

-- A hire on the day the Helpr picked keeps the window aside BEFORE it moves the job (clear_job_date_window ends it then).
CREATE OR REPLACE FUNCTION public.accept_application_at_suggested_time(p_application_id uuid, p_deadline timestamp with time zone, p_offer_message text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_job_id uuid;
  v_status text;
  v_date date;
  v_time time;
  v_customer uuid;
  v_job_status text;
  v_job record;
BEGIN
  SELECT a.job_id, a.status, a.suggested_date, a.suggested_start_time
    INTO v_job_id, v_status, v_date, v_time
    FROM public.applications a WHERE a.id = p_application_id;
  IF v_job_id IS NULL THEN
    RAISE EXCEPTION 'application_not_found';
  END IF;

  SELECT j.customer_id, j.status, j.is_group_job, j.parent_job_id, j.is_recurring, j.recurrence_days, j.pricing_mode, j.start_time,
         j.date_needed, j.date_window_end
    INTO v_job
    FROM public.jobs j WHERE j.id = v_job_id FOR UPDATE;
  v_customer := v_job.customer_id;
  v_job_status := v_job.status;
  IF v_customer IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'job_not_open';
  END IF;
  IF v_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'application_not_pending';
  END IF;
  IF v_date IS NULL THEN
    RAISE EXCEPTION 'no_suggested_time' USING HINT = 'This applicant did not suggest a different time.';
  END IF;
  -- Still a single job? A poster can turn an open job into a crew, a series or a quote job after people
  -- apply, and the series lock does not run for this definer (header), so it is checked here.
  IF COALESCE(v_job.is_group_job, false) OR v_job.parent_job_id IS NOT NULL
     OR COALESCE(v_job.is_recurring, false) OR v_job.recurrence_days IS NOT NULL OR v_job.pricing_mode = 'quotes' THEN
    RAISE EXCEPTION 'suggestion_not_allowed' USING ERRCODE = '22023',
      HINT = 'This job now keeps one time for everyone, so their suggested time can''t be used.';
  END IF;
  -- The posting notice floor, at hire time (a suggestion is only checked when it is made).
  IF ((v_date + COALESCE(v_time, v_job.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago') < now() + interval '2 hours' THEN
    RAISE EXCEPTION 'suggestion_too_soon' USING ERRCODE = '22023',
      HINT = 'Their suggested time is less than 2 hours away.';
  END IF;

  -- ADDED 20261226064431 (JOBS-02): an "any day this week" job gets its days back if this offer ends without an accept.
  IF v_job.date_window_end IS NOT NULL THEN
    INSERT INTO public.job_held_date_windows (job_id, first_day, first_start, window_end, offered_day, offered_start)
    VALUES (v_job_id, v_job.date_needed, v_job.start_time, v_job.date_window_end, v_date, COALESCE(v_time, v_job.start_time))
    ON CONFLICT (job_id) DO UPDATE SET first_day = EXCLUDED.first_day, first_start = EXCLUDED.first_start, window_end = EXCLUDED.window_end,
      offered_day = EXCLUDED.offered_day, offered_start = EXCLUDED.offered_start, created_at = now();
  END IF;

  -- The poster's date edit: the jobs guards listed in the header run on it.
  UPDATE public.jobs
     SET date_needed = v_date,
         start_time = COALESCE(v_time, start_time)
   WHERE id = v_job_id;

  PERFORM public.accept_application(p_application_id, p_deadline, p_offer_message);
END;
$function$;
REVOKE ALL ON FUNCTION public.accept_application_at_suggested_time(uuid, timestamp with time zone, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_application_at_suggested_time(uuid, timestamp with time zone, text) TO authenticated, service_role;

-- The bell for an offer that ran out said "too late to hire someone else" about a job whose other days come back a
-- statement later. Changed in place (one condition), so the messages branch's own wording changes to it stay.
DO $migrate$
DECLARE
  r      record;
  v_oid  oid;
  v_def  text;
  v_new  text;
  v_done boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'expire_unanswered_offers',
           $p$      v_too_late := public\.job_offer_cutoff\(v_locked\.date_needed, v_locked\.start_time\) <= now\(\) \+ interval '15 minutes';$p$,
           $q$      v_too_late := public.job_offer_cutoff(v_locked.date_needed, v_locked.start_time) <= now() + interval '15 minutes'
        AND NOT EXISTS (SELECT 1 FROM public.job_held_date_windows w
                         WHERE w.job_id = v_locked.id AND public.job_day_can_be_booked(w.window_end, w.first_start));$q$, 'g')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_done := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind IN ('f', 'p')
    LOOP
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay).
      IF position(r.rep in v_def) > 0 THEN
        v_done := true;
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;
    IF NOT v_done THEN
      -- Fail closed: the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'held window %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;

-- The poster's Withdraw offer.
CREATE OR REPLACE FUNCTION public.rpc_poster_withdraw_offer(p_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_hold record;
  v_helpr uuid;
  v_kind text;
  v_listed boolean;
  v_poster text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT j.id, j.customer_id, j.title, j.status::text AS status, j.helper_id, j.helper_confirmed_at,
         j.offered_to_helper_id, j.direct_offer_status, j.is_group_job, j.payment_status
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  -- One refusal for "no such job" and "not yours": a stranger learns nothing.
  IF NOT FOUND OR v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(v_job.is_group_job, false) THEN
    RAISE EXCEPTION 'group_job_not_supported' USING ERRCODE = '22023';
  END IF;

  IF v_job.status = 'accepted' AND v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NULL THEN
    v_kind := 'offer';
    v_helpr := v_job.helper_id;
  ELSIF v_job.status = 'open' AND v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending' THEN
    v_kind := 'direct';
    v_helpr := v_job.offered_to_helper_id;
  ELSE
    RAISE EXCEPTION 'offer_not_active' USING ERRCODE = '22023';
  END IF;

  -- The hold, locked after the job (header: THE MONEY).
  SELECT h.state, h.updated_at INTO v_hold
    FROM public.job_card_holds h
   WHERE h.job_id = p_job_id
   FOR UPDATE;
  IF FOUND AND (v_hold.state = 'capturing'
                OR (v_hold.state = 'captured' AND v_hold.updated_at > now() - interval '30 minutes')) THEN
    RAISE EXCEPTION 'offer_being_accepted' USING ERRCODE = '55006';
  END IF;

  v_listed := public.job_payment_is_listed(v_job.payment_status);

  IF v_kind = 'offer' THEN
    UPDATE public.applications
       SET status = 'rejected', closed_reason = 'offer_withdrawn'
     WHERE job_id = p_job_id AND helper_id = v_helpr AND status = 'accepted';
    -- record_backout_notice files nothing: auth.uid() is the poster (A2-B15).
    -- ADDED 20261226064431: enforce_poster_jobs_money_lock lets the poster's own request unassign a Helpr on a paid job
    -- only under this flag (as report_helper_no_show and block_user_and_settle do), so this was refused every time.
    PERFORM set_config('app.trusted_ladder_write', 'on', true);
    UPDATE public.jobs
       SET status = 'open',
           helper_id = NULL,
           response_deadline = NULL
     WHERE id = p_job_id;
    PERFORM set_config('app.trusted_ladder_write', 'off', true);
    DELETE FROM public.job_accept_pending WHERE job_id = p_job_id;
  ELSE
    UPDATE public.jobs
       SET offered_to_helper_id = NULL,
           direct_offer_status = NULL,
           direct_offer_expires_at = NULL,
           instant_decline_until = NULL
     WHERE id = p_job_id;
    DELETE FROM public.job_accept_pending WHERE job_id = p_job_id;
  END IF;

  -- The Helpr is told when the offer was ever shown to them: a direct offer on
  -- a job whose money never arrived was not (get_my_pending_direct_offers).
  IF v_kind = 'offer' OR v_listed THEN
    SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_poster
      FROM public.profiles p WHERE p.user_id = v_uid;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_helpr,
            'Offer withdrawn',
            COALESCE(v_poster, 'The person who posted it') || ' withdrew the offer for "' || COALESCE(v_job.title, 'a job')
              || '". Nothing is owed and no strike.',
            'job_updates',
            '/jobs?job=' || p_job_id::text,
            p_job_id);
  END IF;

  RETURN jsonb_build_object('kind', v_kind, 'open_to_everyone', v_listed);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rpc_poster_withdraw_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_poster_withdraw_offer(uuid) TO authenticated;

-- The days coming back are not an edit by the poster: only a job that was already open tells its applicants.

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

  IF NEW.status::text <> 'open' OR OLD.status::text <> 'open' OR NEW.helper_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  -- An offer going out on one day of an "any day this week" job, or its days coming back, is not the poster's edit.
  IF EXISTS (SELECT 1 FROM public.job_held_date_windows h WHERE h.job_id = OLD.id) THEN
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
GRANT EXECUTE ON FUNCTION public.jobs_open_edit_tells_applicants() TO service_role;

-- 7. JOBS-04.

CREATE OR REPLACE FUNCTION public.helper_abort_job(p_job_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_uid uuid := auth.uid();
  v_reason text;
  v_work_started boolean;
  v_dispute_id uuid;
  v_result jsonb;
  v_after_start boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'reason_required'
      USING HINT = 'Tell the person who posted it why you can''t finish.';
  END IF;
  -- Keep it a sentence, not an essay dumped into a notification body.
  v_reason := left(v_reason, 1000);

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status,
         j.helper_arrived_at, j.helper_completed_at,
         j.proof_before_urls, j.proof_after_urls, j.date_needed, j.start_time, j.parent_job_id
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  -- Server owns the decision: only the ASSIGNED helper, only from a state
  -- this exit is actually for. A poster (or any third party) hitting this
  -- gets not_authorized, not a partial write.
  IF v_job.helper_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  IF v_job.status NOT IN ('in_progress', 'revision_requested') THEN
    RAISE EXCEPTION 'not_abortable'
      USING HINT = 'Only a job that is underway can be abandoned this way.';
  END IF;

  v_work_started :=
        v_job.helper_arrived_at IS NOT NULL
     OR v_job.helper_completed_at IS NOT NULL
     OR COALESCE(array_length(v_job.proof_before_urls, 1), 0) > 0
     OR COALESCE(array_length(v_job.proof_after_urls, 1), 0) > 0;

  -- The strike lands first and identically in both branches — the ladder does
  -- not care which settlement path the money takes.
  v_result := public.apply_job_denial_consequence(
    v_uid, v_job.id,
    'Abandoned a job in progress: "' || COALESCE(v_job.title, 'Unknown')
      || '" — ' || v_reason);

  IF v_work_started THEN
    -- ── Branch B: partial work exists → a human decides who gets what. ──
    v_dispute_id := public.rpc_open_dispute(
      v_job.id,
      'Helpr could not finish the job: ' || v_reason,
      '{}'::text[]);

    -- Admin-only from here (see header): never auto-release to the abandoner.
    UPDATE public.jobs
       SET dispute_status = 'escalated'
     WHERE id = v_job.id;

    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      'Your Helpr couldn''t finish',
      'Your Helpr had to stop work on "' || COALESCE(v_job.title, 'your job')
        || '": ' || v_reason
        || ' Because work had already started, we''re reviewing it. Your payment stays on hold until a decision is made, and you don''t need to do anything.',
      'warning',
      '/posts?job=' || v_job.id::text,
      v_job.id
    );

    RETURN v_result || jsonb_build_object(
      'outcome', 'disputed',
      'dispute_id', v_dispute_id);
  END IF;

  -- ── Branch A: nothing was done → reopen, no money moves. ──
  -- JOB-408 (owner Q6 answer A): past the start, nobody new can be hired (Browse hides it, auto-expire-jobs cancels
  -- it within the hour), so the Helpr walking away is treated like a no-show: the server-owned marker the refund
  -- paths read (no_show_reported_at; void-cancelled-payments and create-payment cancel_quote) is stamped, and the
  -- poster gets every cent back, fees included, when it is cancelled with nobody hired.
  -- A job with no start time is due at the end of its day (20261102100421): never "after the start" on its day.
  v_after_start := v_job.date_needed IS NOT NULL
    AND now() >= (CASE WHEN v_job.start_time IS NULL THEN (v_job.date_needed + 1) + '00:00'::time ELSE v_job.date_needed + v_job.start_time END) AT TIME ZONE 'America/Chicago';

  -- JOB-408: the close says why, as helper_cancel_booking's does (20261031013445).
  UPDATE public.applications
     SET status = 'rejected',
         closed_reason = 'helper_cancelled'
   WHERE job_id = v_job.id AND helper_id = v_uid AND status = 'accepted';

  -- Same clean slate helper_cancel_booking leaves, so the day-of machinery
  -- runs fresh for the next helper rather than inheriting this one's stamps.
  -- The marker is field-locked; report_helper_no_show's transaction-local flag lets this one server write through.
  IF v_after_start THEN
    PERFORM set_config('app.no_show_report_rpc', '1', true);
  END IF;
  -- ADDED: the whitelist lets this flag clear the reminder stamps and the fix request below, never stamp them.
  PERFORM set_config('app.helper_cancel_rpc', '1', true);
  UPDATE public.jobs
     SET status = 'open',
         no_show_reported_at = CASE WHEN v_after_start THEN now() ELSE no_show_reported_at END,
         helper_id = NULL,
         response_deadline = NULL,
         helper_confirmed_at = NULL,
         helper_dayof_confirmed_at = NULL,
         helper_on_the_way_at = NULL,
         helper_arrived_at = NULL,
         dayof_confirm_reminder_sent_at = NULL,
         dayof_unanswered_poster_alert_sent_at = NULL,
         start_reminder_sent_at = NULL,
         revision_requested_at = NULL,
         revision_note = NULL,
         revision_deadline = NULL
   WHERE id = v_job.id;
  PERFORM set_config('app.no_show_report_rpc', '', true);
  PERFORM set_config('app.helper_cancel_rpc', '0', true);

  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_job.customer_id,
    'Your Helpr couldn''t finish',
    'Your Helpr had to drop "' || COALESCE(v_job.title, 'your job')
      || '": ' || v_reason
      || CASE WHEN v_after_start
           THEN ' They never started, and the start time has passed. '
             -- A series visit keeps its date (its poster has no date to pick): the old sentence, still true for it.
             || CASE WHEN v_job.parent_job_id IS NULL THEN public.pick_new_date_by_words(now())
                     ELSE 'If you don''t hire someone else, the job is cancelled and you get every cent back, fees included.' END
           ELSE ' They never started. The job is open to everyone again. Your payment stays held for whoever you pick next, or cancel for a refund.'
         END,
    'warning',
    '/posts?job=' || v_job.id::text,
    v_job.id
  );

  RETURN v_result || jsonb_build_object('outcome', 'reopened', 'full_refund', v_after_start);
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_abort_job(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_abort_job(uuid, text) TO authenticated, service_role;

-- 8. JOBS-14.

CREATE OR REPLACE FUNCTION public.confirm_job_continue_day(p_continue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_row record;
  v_job record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT c.job_id INTO v_row FROM public.job_continue_days c WHERE c.id = p_continue_id;
  IF v_row.job_id IS NULL THEN
    RAISE EXCEPTION 'continue_day_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status INTO v_job
    FROM public.jobs j WHERE j.id = v_row.job_id FOR UPDATE;
  SELECT c.* INTO v_row FROM public.job_continue_days c WHERE c.id = p_continue_id FOR UPDATE;
  IF v_uid IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF v_row.status <> 'set' THEN
    RAISE EXCEPTION 'continue_day_not_set' USING ERRCODE = '22023';
  END IF;
  IF v_row.helper_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('helper_confirmed_at', v_row.helper_confirmed_at, 'changed', false);
  END IF;
  -- ADDED 20261226064431 (JOBS-14): "I'll be there" is about a day still to come.
  IF ((v_row.new_date + v_row.new_start_time) AT TIME ZONE 'America/Chicago') <= now() THEN
    RAISE EXCEPTION 'continue_day_passed' USING ERRCODE = '22023';
  END IF;
  UPDATE public.job_continue_days SET helper_confirmed_at = now() WHERE id = v_row.id;
  INSERT INTO public.job_continue_events (job_id, continue_id, actor_id, action) VALUES (v_job.id, v_row.id, v_uid, 'helpr_confirmed');
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (v_job.customer_id, v_job.id, 'Your Helpr confirmed',
          format('Your Helpr confirmed they''ll be back for "%s" %s.', COALESCE(v_job.title, 'your job'),
                 public.continue_day_label(v_row.new_date, v_row.new_start_time)),
          'job_updates', '/posts?job=' || v_job.id::text);
  RETURN jsonb_build_object('helper_confirmed_at', now(), 'changed', true);
END;
$fn$;

REVOKE ALL ON FUNCTION public.confirm_job_continue_day(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_job_continue_day(uuid) TO authenticated, service_role;
