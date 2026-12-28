-- JPO-16 (audit 2026-12-27): a crew job offered to one Helpr could never be accepted.
--
-- A direct offer books a job by writing jobs.helper_id (complete_direct_offer_accept), and a crew never has one
-- (trg_group_job_has_no_lead refuses it for every writer), so the Helpr's Accept was refused. Until the offer ran out,
-- up to 48 hours, the pending offer also hid the job from everybody else, though the crew's other spots were free.
--
-- NOW: when the money of a crew job arrives (held or paid), its offer becomes ONE unanswered crew spot, exactly as if the
-- poster had picked that Helpr from the applicants (accept_group_application): the same reply deadline, the same notice,
-- the same Accept (rpc_group_member_confirm, charged first by create-payment capture_hold), the same decline and the same
-- hourly expiry with no strike. The job itself carries no offer any more, so every feed lists it and nearby Helprs are
-- told about the other spots at once.
--
-- TWO TRIGGERS, because the job's own row must already be clean when the broadcast triggers read it:
--   BEFORE  jobs_crew_offer_leaves_the_job   clears the three offer columns on the row being written;
--   AFTER   jobs_crew_offer_takes_a_spot     gives the Helpr OLD named their spot.
-- An offer that cannot become a spot (a block, a closed account, the crew is full, a licence rule) never stops the
-- payment write: the job is open to everyone and the poster is told.
--
-- Production, SELECT on 2026-12-28: 0 of 957 jobs were stuck this way. The last statement still repairs any that appear
-- before this lands.

CREATE OR REPLACE FUNCTION public.jobs_crew_offer_leaves_the_job()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NEW.is_group_job IS TRUE
     AND NEW.status::text = 'open'
     AND NEW.offered_to_helper_id IS NOT NULL
     AND NEW.direct_offer_status = 'pending'
     AND public.job_payment_is_listed(NEW.payment_status) THEN
    NEW.offered_to_helper_id := NULL;
    NEW.direct_offer_status := NULL;
    NEW.direct_offer_expires_at := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_crew_offer_leaves_the_job() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jobs_crew_offer_takes_a_spot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_helper uuid := OLD.offered_to_helper_id;
  v_needed int := COALESCE(NEW.helpers_needed, 1);
  v_cutoff timestamptz;
  v_deadline timestamptz;
  v_slot int;
  v_seated boolean := false;
BEGIN
  v_cutoff := public.job_offer_cutoff(NEW.date_needed, NEW.start_time);
  -- Money that lands inside 15 minutes of the start: accept_group_application refuses a hire then too, and nobody can
  -- be told "open to everyone" about a job that is starting. The offer simply ends.
  IF v_cutoff IS NOT NULL AND v_cutoff <= now() + interval '15 minutes' THEN
    RETURN NULL;
  END IF;

  -- Its own subtransaction: whatever refuses the spot, the money write it rides on goes through.
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('helpr_schedule:' || v_helper::text));

    -- The gates a direct offer's accept asks (direct_accept_block_reason) and the hire's own.
    IF NEW.customer_id IS NOT NULL
       AND NEW.customer_id <> v_helper
       AND NOT public.are_users_blocked(v_helper, NEW.customer_id)
       AND NOT public.is_helper_shadowbanned(v_helper)
       AND (COALESCE(NEW.credential_tier, 0) = 0
            OR COALESCE(public.get_user_credential_tier(v_helper), 0) >= NEW.credential_tier)
       AND EXISTS (SELECT 1 FROM public.profiles p
                    WHERE p.user_id = v_helper
                      AND (COALESCE(p.ban_status, 'active') NOT IN ('banned', 'temp_banned', 'permanently_banned')
                           OR (p.ban_status = 'temp_banned' AND p.auto_suspended_until <= now()))) THEN

      -- The lowest free spot (accept_group_application's rule); none left means the crew is full.
      SELECT min(s) INTO v_slot
        FROM generate_series(0, v_needed - 1) AS s
       WHERE NOT EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = NEW.id AND g.slot_no = s)
         AND NOT EXISTS (SELECT 1 FROM public.crew_block_fees b WHERE b.job_id = NEW.id AND b.slot_no = s);

      IF v_slot IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = NEW.id AND g.helper_id = v_helper) THEN
        INSERT INTO public.applications (job_id, helper_id, message, status)
        VALUES (NEW.id, v_helper, NULL, 'accepted')
        ON CONFLICT (job_id, helper_id) DO UPDATE SET status = 'accepted';

        INSERT INTO public.group_job_helpers (job_id, helper_id, slot_no, share_cents)
        VALUES (NEW.id, v_helper, v_slot,
                public.crew_slot_share_cents(round(COALESCE(NEW.budget, 0) * 100)::bigint, v_needed, v_slot));

        -- The window the poster picked, from the moment the money arrived (restart_direct_offer_clock_on_funding's
        -- rule); an offer already running on a listed job keeps the end it had. At least 55 minutes, never past the
        -- start. This UPDATE is what tells the Helpr (trg_notify_helper_on_crew_offer).
        v_deadline := CASE
          WHEN public.job_payment_is_listed(OLD.payment_status) THEN OLD.direct_offer_expires_at
          ELSE now() + (OLD.direct_offer_expires_at - OLD.created_at)
        END;
        v_deadline := LEAST(GREATEST(LEAST(COALESCE(v_deadline, now() + interval '24 hours'),
                                           now() + interval '48 hours'),
                                     now() + interval '55 minutes'), v_cutoff);
        UPDATE public.group_job_helpers
           SET response_deadline = v_deadline
         WHERE job_id = NEW.id AND slot_no = v_slot;

        -- They have an offer for this job, so the "new job near you" alert queued a moment ago is not for them.
        DELETE FROM public.parish_match_alert_queue WHERE user_id = v_helper AND job_id = NEW.id;
        DELETE FROM public.saved_search_alert_queue WHERE user_id = v_helper AND job_id = NEW.id;
        v_seated := true;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_seated := false;
    -- A seed job logs under the '-seed' source, which error_log_is_seed() keeps out of Slack and the alert ledger.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES (
      CASE WHEN COALESCE(NEW.is_seed, false) THEN 'info' ELSE 'error' END,
      'crew offer could not become a spot',
      jsonb_build_object('source', 'jobs_crew_offer_takes_a_spot' || CASE WHEN COALESCE(NEW.is_seed, false) THEN '-seed' ELSE '' END,
                         'seed', COALESCE(NEW.is_seed, false), 'job_id', NEW.id::text),
      jsonb_build_object('job_id', NEW.id, 'helper_id', v_helper, 'err', SQLERRM, 'sqlstate', SQLSTATE)
    );
  END;

  IF NOT v_seated AND NEW.customer_id IS NOT NULL THEN
    -- The same words whatever refused it, so nobody learns of a block or a closed account from them.
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (NEW.customer_id, 'Direct offer closed',
            'The Helpr you offered "' || COALESCE(NEW.title, 'your job')
              || '" to can''t take it. Every spot still free is open to all Helprs.',
            'job_updates', '/posts?job=' || NEW.id::text, NEW.id);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_crew_offer_takes_a_spot() FROM PUBLIC, anon, authenticated;

-- Named to run after trg_restart_direct_offer_clock_on_funding and the client column locks (trigger-name order).
DROP TRIGGER IF EXISTS zz_jobs_crew_offer_leaves_the_job ON public.jobs;
CREATE TRIGGER zz_jobs_crew_offer_leaves_the_job
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW
  WHEN (NEW.is_group_job IS TRUE AND NEW.offered_to_helper_id IS NOT NULL AND NEW.direct_offer_status = 'pending')
  EXECUTE FUNCTION public.jobs_crew_offer_leaves_the_job();

-- Named to run after the two broadcast triggers (trg_notify_...), whose queue rows for this Helpr it removes.
DROP TRIGGER IF EXISTS zz_jobs_crew_offer_takes_a_spot ON public.jobs;
CREATE TRIGGER zz_jobs_crew_offer_takes_a_spot
  AFTER UPDATE ON public.jobs
  FOR EACH ROW
  WHEN (NEW.is_group_job IS TRUE
        AND OLD.offered_to_helper_id IS NOT NULL AND OLD.direct_offer_status = 'pending'
        AND NEW.offered_to_helper_id IS NULL AND NEW.direct_offer_status IS NULL
        AND NEW.status = 'open'::public.job_status)
  EXECUTE FUNCTION public.jobs_crew_offer_takes_a_spot();

-- Any job already stuck: a write that changes nothing runs the two triggers above. Safe to run again (nothing matches).
UPDATE public.jobs
   SET direct_offer_status = direct_offer_status
 WHERE is_group_job IS TRUE
   AND status = 'open'::public.job_status
   AND offered_to_helper_id IS NOT NULL
   AND direct_offer_status = 'pending'
   AND public.job_payment_is_listed(payment_status);
