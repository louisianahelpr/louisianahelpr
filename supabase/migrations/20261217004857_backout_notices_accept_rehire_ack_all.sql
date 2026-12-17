-- Jobs deep audit 12-03, lane job-10: three back-out notice fixes.
--
-- JOB-437: record_backout_notice's cancel branch did not check OLD.helper_confirmed_at, so a poster cancelling an
--   offer the Helpr never accepted sent that offeree "<Name> cancelled this job. Don't go.", an email, and a push
--   every 2 hours inside 24 hours until Got It, on top of poster_cancel_job's own "...before you accepted it" row.
--   The back-out contract covers cancels after an accept only. Restated from 20261202015407 with that one condition.
--
-- JOB-438: the "open to everyone again" kinds (offer_declined, offer_expired, helper_cancelled, helper_unconfirmed)
--   closed only when the job was completed or cancelled. After the poster rehires, the 2-hourly push and the red
--   banner kept saying the job was open. close_moot_backout_notices now also closes those kinds once the job has a
--   Helpr again (any helper_id: the actor came off the job when the notice was written; a direct offer keeps
--   helper_id NULL), and a trigger runs it the moment helper_id is set. A poster_cancelled notice is unchanged.
--
-- JOB-442: the card shows only the newest open notice per job, and Got It acknowledged only that id, so an older,
--   stale notice for the same job resurfaced and needed a second Got It. ack_backout_notice now acknowledges every
--   open notice of the caller's for that job.
--
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Grants restated. Data step: closes notices already moot by
-- the new rule (acknowledged_at only; nothing deleted).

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
BEGIN
  IF OLD.is_group_job IS TRUE OR OLD.parent_job_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- A10 (20261017073146): a setup job the Declutter seller's backing out
  -- cancelled is not the poster's cancel; declutter_refund_cancels_setup_jobs
  -- tells the Helpr itself, in the right words (lh-silent-failure review of
  -- c57d948d0 #2: this said "<poster> cancelled").
  IF COALESCE(current_setting('app.declutter_seller_fault_cancel', true), '') = 'on' THEN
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
  SELECT * INTO v_text FROM public.backout_notice_text(v_kind, v_actor_name, OLD.title);
  PERFORM public.send_backout_email(v_recipient, OLD.id, v_text.title, v_text.message, v_link);
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.record_backout_notice() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.close_moot_backout_notices(p_job uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_closed integer;
BEGIN
  UPDATE public.backout_notices n
     SET acknowledged_at = now()
    FROM public.jobs j
   WHERE j.id = n.job_id
     AND (p_job IS NULL OR n.job_id = p_job)
     AND n.acknowledged_at IS NULL
     AND (NOT public.backout_notice_applies(n.backout_kind, j.status::text)
          -- JOB-438: rehired. "It's open to everyone again" is no longer true.
          OR (n.backout_kind IN ('offer_declined', 'offer_expired', 'helper_cancelled', 'helper_unconfirmed')
              AND j.helper_id IS NOT NULL));
  GET DIAGNOSTICS v_closed = ROW_COUNT;
  RETURN v_closed;
END;
$fn$;
REVOKE ALL ON FUNCTION public.close_moot_backout_notices(uuid) FROM PUBLIC, anon, authenticated;

-- JOB-438: the moment a job gets a Helpr again, its "open again" notices close (the banner reads
-- acknowledged_at IS NULL, so it clears too). zz_ so it runs after trg_jobs_record_backout_notice.
CREATE OR REPLACE FUNCTION public.close_backout_notices_on_rehire()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public.close_moot_backout_notices(NEW.id);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.close_backout_notices_on_rehire() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_zz_close_backout_notices_on_rehire ON public.jobs;
CREATE TRIGGER trg_jobs_zz_close_backout_notices_on_rehire
  AFTER UPDATE OF helper_id ON public.jobs
  FOR EACH ROW
  WHEN (NEW.helper_id IS NOT NULL AND NEW.helper_id IS DISTINCT FROM OLD.helper_id)
  EXECUTE FUNCTION public.close_backout_notices_on_rehire();

-- JOB-442: Got It clears every open notice of the caller's on that job (a second tap is a no-op).
CREATE OR REPLACE FUNCTION public.ack_backout_notice(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  UPDATE public.backout_notices n
     SET acknowledged_at = now()
   WHERE n.user_id = auth.uid()
     AND n.acknowledged_at IS NULL
     AND n.job_id = (SELECT o.job_id FROM public.backout_notices o WHERE o.id = p_id AND o.user_id = auth.uid());
END;
$fn$;
REVOKE ALL ON FUNCTION public.ack_backout_notice(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ack_backout_notice(uuid) TO authenticated, service_role;

-- ONE-TIME DATA STEP: close the notices already moot by the rehire rule. acknowledged_at only; nothing deleted.
SELECT public.close_moot_backout_notices(NULL);
