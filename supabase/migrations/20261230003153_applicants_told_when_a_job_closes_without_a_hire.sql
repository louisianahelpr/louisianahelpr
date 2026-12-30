-- GRO-02 (b) (owner 2026-12-29: "those jobs were done long ago so don't send anything. But we can set it up for the
-- future"): when a job closes and nobody was hired, each person whose application was still open is told once, kindly.
--
-- Until now only the expiry sweep told them (auto-expire-jobs, JOB-412), and a job its poster cancelled told nobody
-- (owner 2026-10-21, 20261021072502). This replaces that rule for this one case. The notice is written here, by the
-- trigger that closes the applications, so every way a job can close is covered by one writer; the sweep's own copy goes in
-- the same change.
--
-- WHO: the applications this very statement moved from pending to closed. So never a job that closed before this ran
-- (the trigger fires only on the move INTO cancelled), and nobody who withdrew (the row is gone), was turned down
-- (already rejected) or was hired. Not when a Helpr had said yes (single job, crew spot or a later date of the series),
-- not the person with a pending direct offer (jobs_cancel_tells_offered_helpr tells them), never for a seed job or a test
-- account, never a job that was never listed, and once per person per job.
-- HOW: a bell row of type job_updates, so the push follows push_enabled, "Changes to my jobs" and quiet hours
-- (fan_out_push_on_notification, send-push-notification). No email: jobs_notice_email_type has no line for this title. No
-- text: sms_kind_for texts any other job_updates row with a job, so it gets its own NULL line below.
-- A notice that fails is logged and never stops the cancel or its refund.
--
-- notify_on_application is unchanged: it still says nothing for these, so nobody is told twice.
-- MONEY: none. REPLAY-SAFE: CREATE OR REPLACE; the rewrite finds its own text. Sends nothing by itself.
-- Proof: src/test/pglite/applicantsToldWhenNobodyHired.pglite.mjs. Guard: src/test/applicantsToldWhenNobodyHired.test.ts.
CREATE OR REPLACE FUNCTION public.close_pending_applications_on_job_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_closed uuid[];
BEGIN
  WITH closed AS (
    UPDATE public.applications
       SET status = 'rejected',
           closed_reason = 'job_cancelled'
     WHERE job_id = NEW.id
       AND status = 'pending'
    RETURNING helper_id
  )
  SELECT array_agg(DISTINCT c.helper_id) INTO v_closed FROM closed c;

  -- CHANGED (GRO-02 b): tell them, when nobody was hired.
  IF v_closed IS NULL OR COALESCE(NEW.is_seed, false)
     -- Never paid for, so never listed (owner 2026-10-09: such a job closes quietly).
     OR COALESCE(OLD.payment_status, 'unpaid') IN ('unpaid', 'abandoned')
     -- Somebody said yes: a started or accepted job, a crew spot, or another date of the same series.
     OR OLD.status::text NOT IN ('open', 'accepted')
     OR (OLD.status::text = 'accepted' AND OLD.helper_confirmed_at IS NOT NULL)
     OR NEW.recurring_helper_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF public.is_test_subject(NEW.customer_id)
       OR EXISTS (SELECT 1 FROM public.group_job_helpers g
                WHERE g.job_id = NEW.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NOT NULL)
       OR EXISTS (SELECT 1 FROM public.jobs k WHERE k.parent_job_id = NEW.id AND k.helper_id IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT a.helper_id, 'This job closed',
           format('"%s" closed without anyone being hired. It wasn''t about you, and thank you for offering to help. Tap to see open jobs.',
                  COALESCE(NEW.title, 'A job you applied to')),
           'job_updates', '/jobs?tab=browse', NEW.id
      FROM unnest(v_closed) AS a(helper_id)
     WHERE a.helper_id IS DISTINCT FROM NEW.customer_id
       AND a.helper_id IS DISTINCT FROM NEW.helper_id
       AND NOT (OLD.direct_offer_status IS NOT DISTINCT FROM 'pending' AND a.helper_id IS NOT DISTINCT FROM OLD.offered_to_helper_id)
       AND NOT public.is_test_subject(a.helper_id)
       AND NOT EXISTS (SELECT 1 FROM public.notifications n
                        WHERE n.user_id = a.helper_id AND n.job_id = NEW.id AND n.title = 'This job closed');
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.log_cron_defect('close_pending_applications_on_job_cancel', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.close_pending_applications_on_job_cancel() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_pending_applications_on_job_cancel() TO service_role;

DO $migrate$
DECLARE
  r      record;
  v_oid  oid;
  v_def  text;
  v_new  text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'sms_kind_for',
           $p$    -- Other updates on the member's own job\.
$p$,
           $q$    -- GRO-02 b (owner 2026-12-29): a job that closed with nobody hired is a bell and a push, never a text.
    WHEN p_type = 'job_updates' AND p_title = 'This job closed' THEN NULL
    -- Other updates on the member's own job.
$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind IN ('f', 'p')
    LOOP
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay).
      CONTINUE WHEN position(r.rep in v_def) > 0;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS NOT DISTINCT FROM v_def THEN
        -- Fail closed: a skipped line would text people.
        RAISE EXCEPTION 'job closed notice %: the text to change is not in public.%', r.ord, r.fn;
      END IF;
      EXECUTE v_new;
    END LOOP;
  END LOOP;
END
$migrate$;
