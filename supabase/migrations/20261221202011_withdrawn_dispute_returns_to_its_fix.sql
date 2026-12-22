-- JOB-487: withdrawing a dispute that was filed during a fix puts the job back in that fix.
--
-- rpc_withdraw_dispute derived the status it restores ('completed' or 'in_progress') and could not tell that the
-- job was in a fix (revision_requested) when the dispute froze it. Withdrawing then dropped the fix the poster had
-- asked for, with its deadline.
--
-- disputes.prior_status records it, stamped by a trigger from the job row (open_dispute_as inserts the dispute
-- before it flips the job, under the jobs lock) and never writable by a caller. The withdrawal restores
-- 'revision_requested' only while that fix still has time on its clock.
--
-- Restated from their newest definitions: rpc_withdraw_dispute (20260915071502), enforce_job_status_transition
-- (20261205172905), set_revision_deadline and track_revision_scope_creep (20261203200339).
-- Replay-safe.

ALTER TABLE public.disputes ADD COLUMN IF NOT EXISTS prior_status text;
COMMENT ON COLUMN public.disputes.prior_status IS
  'The job status this dispute froze (JOB-487). Stamped by trg_disputes_prior_status; read by rpc_withdraw_dispute.';

CREATE OR REPLACE FUNCTION public.stamp_dispute_prior_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- FOR UPDATE: the status stamped is the one the dispute froze (jobs before disputes, open_dispute_as's order).
  IF TG_OP = 'UPDATE' THEN
    NEW.prior_status := OLD.prior_status;
    RETURN NEW;
  END IF;
  SELECT NULLIF(j.status::text, 'disputed') INTO NEW.prior_status FROM public.jobs j WHERE j.id = NEW.job_id FOR UPDATE;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.stamp_dispute_prior_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_disputes_prior_status ON public.disputes;
CREATE TRIGGER trg_disputes_prior_status
  BEFORE INSERT OR UPDATE OF prior_status ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.stamp_dispute_prior_status();

CREATE OR REPLACE FUNCTION public.set_revision_deadline()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- JOB-487: a withdrawn dispute puts the job back in the SAME fix, so its clock is kept, not restarted.
  IF COALESCE(current_setting('app.dispute_withdraw_rpc', true), '') = '1' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'revision_requested'
     AND (OLD.status IS DISTINCT FROM 'revision_requested'
          OR NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at) THEN
    NEW.revision_deadline := now() + interval '72 hours';
    NEW.revision_completed_at := NULL;
    NEW.revision_acceptance_deadline := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.track_revision_scope_creep()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- JOB-487: a withdrawn dispute going back to its fix is not another ask.
  IF COALESCE(current_setting('app.dispute_withdraw_rpc', true), '') = '1' THEN
    RETURN NEW;
  END IF;

  -- Detect a NEW revision request: a transition into revision_requested, or a new revision_requested_at stamped
  -- while it stays there (JOB-285: the second "Something's not right" after a fix was sent).
  IF NEW.status = 'revision_requested'
     AND (OLD.status IS DISTINCT FROM 'revision_requested'
          OR NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at) THEN
    NEW.revision_count := COALESCE(OLD.revision_count, 0) + 1;

    -- Flag scope creep at 3+ revisions
    IF NEW.revision_count >= 3 THEN
      INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
      VALUES (
        NEW.customer_id,
        'scope_creep',
        'Job "' || NEW.title || '" has been revised ' || NEW.revision_count || ' times. Possible scope creep or dispute brewing.',
        NEW.id
      );

      -- Notify both parties + admins via in-app notification
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        NEW.customer_id,
        'Several changes asked on this job',
        'You''ve asked for ' || NEW.revision_count || ' changes on "' || NEW.title || '". If it still isn''t right, you can approve the work or ask our team to step in.',
        'warning',
        '/posts?job=' || NEW.id::text,
        NEW.id
      );

      IF NEW.helper_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (
          NEW.helper_id,
          'Several changes asked on your job',
          NEW.revision_count || ' changes were asked on "' || NEW.title || '". Our team can see this and will step in if needed. Keep messages in the app.',
          'warning',
          '/jobs?job=' || NEW.id::text,
          NEW.id
        );
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_job_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  -- has_role is false for a NULL uid (20261012184600: `_user_id IS NOT NULL AND ...`), so a service call never takes
  -- the admin bypass: it follows the member matrix below, as before.
  IF public.has_role(auth.uid(), 'admin'::app_role) THEN
    -- JOB-564: an admin on this job is a member here. Only a member's move, never a dispute decision.
    IF (auth.uid() = OLD.customer_id OR auth.uid() = NEW.customer_id
        OR auth.uid() = OLD.helper_id OR auth.uid() = NEW.helper_id
        OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = OLD.id AND g.helper_id = auth.uid()))
       AND NOT (OLD.status::text = 'disputed'
                AND COALESCE(current_setting('app.dispute_withdraw_rpc', true), '') = '1')
       AND (OLD.status::text, NEW.status::text) NOT IN (
         ('open', 'accepted'), ('open', 'cancelled'), ('pending_approval', 'cancelled'), ('pending_approval', 'open'),
         ('accepted', 'open'), ('accepted', 'in_progress'), ('accepted', 'completed'), ('accepted', 'cancelled'),
         ('accepted', 'disputed'),
         ('in_progress', 'completed'), ('in_progress', 'revision_requested'), ('in_progress', 'cancelled'),
         ('in_progress', 'disputed'), ('in_progress', 'open'),
         ('revision_requested', 'in_progress'), ('revision_requested', 'completed'), ('revision_requested', 'cancelled'),
         ('revision_requested', 'disputed'),
         ('completed', 'disputed')
       ) THEN
      RAISE EXCEPTION 'You''re part of this job, so another admin has to do this. Nothing was changed.'
        USING ERRCODE = '42501',
              HINT = 'JOB-564: an admin who is the poster, the Helpr or on the crew cannot force this job''s status.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM (VALUES
      ('open',                'accepted'),
      ('open',                'cancelled'),
      ('pending_approval',    'cancelled'),
      ('accepted',            'open'),
      ('accepted',            'in_progress'),
      ('accepted',            'completed'),
      ('accepted',            'cancelled'),
      ('accepted',            'disputed'),
      ('in_progress',         'completed'),
      ('in_progress',         'revision_requested'),
      ('in_progress',         'cancelled'),
      ('in_progress',         'disputed'),
      ('in_progress',         'open'),
      ('revision_requested',  'in_progress'),
      ('revision_requested',  'completed'),
      ('revision_requested',  'cancelled'),
      ('revision_requested',  'disputed'),
      ('disputed',            'completed'),
      ('disputed',            'cancelled'),
      ('disputed',            'in_progress'),
      -- JOB-487: a withdrawn dispute that was filed during a fix.
      ('disputed',            'revision_requested'),
      ('completed',           'disputed')
    ) AS allowed(from_status, to_status)
    WHERE allowed.from_status = OLD.status::text
      AND allowed.to_status   = NEW.status::text
  ) THEN
    RAISE EXCEPTION
      'Invalid job status transition: % -> % (job_id=%)',
      OLD.status, NEW.status, OLD.id
      USING
        ERRCODE = 'check_violation',
        HINT = 'See enforce_job_status_transition() in the migrations for the allowed transition matrix. Admins bypass this check.';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_withdraw_dispute(_job_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _opener uuid;
  _dispute_id uuid;
  _restored text;
  _fix_open boolean;
  _prior text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- The status this job held before the dispute froze it. See the header for
  -- why it is derived rather than read, and why only two values are reachable.
  -- Lock order jobs -> disputes (lh-authz-rls review of the rebase): the same
  -- order as open_dispute_as and claim_dispute_settlement, so no pairing of
  -- dispute RPCs can deadlock. The live body took disputes first.
  SELECT CASE
           WHEN j.poster_completed_at IS NOT NULL
             OR j.payout_scheduled_at IS NOT NULL
             OR COALESCE(j.payment_status, '') IN ('payout_pending', 'released')
           THEN 'completed'
           ELSE 'in_progress'
         END,
         -- JOB-487: the fix round on this job still has time on its clock: the Helpr's to send it, or, once
         -- sent, the poster's to check it.
         COALESCE(CASE WHEN j.revision_completed_at IS NOT NULL THEN j.revision_acceptance_deadline
                       ELSE j.revision_deadline END > now(), false)
    INTO _restored, _fix_open
    FROM public.jobs j
   WHERE j.id = _job_id
     FOR UPDATE;

  SELECT id, opener_id, prior_status INTO _dispute_id, _opener, _prior
    FROM public.disputes
   WHERE job_id = _job_id AND status = 'open'
   ORDER BY created_at DESC
   LIMIT 1
     FOR UPDATE;

  IF _dispute_id IS NULL THEN
    RAISE EXCEPTION 'no open dispute for this job';
  END IF;

  -- Only whoever raised it may withdraw it. The other party's route out is
  -- the admin decision path, not a unilateral close.
  IF _opener IS DISTINCT FROM _uid THEN
    RAISE EXCEPTION 'only the party who opened this dispute may withdraw it';
  END IF;

  -- 20260915034822 (round 3, H1): not while this escrow is being settled.
  -- An EXPIRED claim that never stamped a money step (any sweep, or a holder
  -- that died before its Stripe call) moved nothing and does not block.
  IF EXISTS (
    SELECT 1 FROM public.dispute_settlement_claims c
     WHERE c.job_id = _job_id
       AND NOT (c.claimed_at < now() - public.dispute_settlement_claim_ttl()
                AND (c.action = 'sweep' OR c.money_step_at IS NULL))
  ) THEN
    RAISE EXCEPTION 'dispute_settlement_in_progress'
      USING HINT = 'An admin is settling this dispute''s payment right now, so it can''t be withdrawn. Refresh in a few minutes.';
  END IF;

  -- JOB-487: a dispute filed during a fix goes back to that fix, with its own deadline, while there is time
  -- left on it. Out of time, or already approved or paid: the answer above stands.
  IF _restored = 'in_progress' AND _prior = 'revision_requested' AND _fix_open THEN
    _restored := 'revision_requested';
  END IF;

  UPDATE public.disputes
     SET status = 'withdrawn',
         decided_at = now()
   WHERE id = _dispute_id;

  -- Transaction-local, and set only here — after the opener check above.
  -- enforce_helper_jobs_column_whitelist reads it to let THIS statement stamp
  -- jobs.dispute_resolved_at when the opener is the assigned helper.
  PERFORM set_config('app.dispute_withdraw_rpc', '1', true);

  UPDATE public.jobs
     SET status = _restored::job_status,
         dispute_status = 'resolved',
         dispute_resolved_at = now()
   WHERE id = _job_id;

  -- Closed immediately rather than left to the end of the transaction: the
  -- flag must not still be open for whatever the caller does next in the same
  -- statement batch.
  PERFORM set_config('app.dispute_withdraw_rpc', '0', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_revision_deadline() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.track_revision_scope_creep() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_job_status_transition() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_withdraw_dispute(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_withdraw_dispute(uuid) TO authenticated, service_role;
