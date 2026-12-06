-- JOB-564 (audit 12-03, fix queue Q1-14 review): an admin who is on a job could force its status with the admin
-- bypass. enforce_job_status_transition lets every admin skip the move list, and AdminJobs' Manual Override
-- (handleStatusOverride) is a plain jobs UPDATE. So an admin who is the job's Helpr could move her own disputed job to
-- in_progress (auto-release-payment then pays an in_progress + escrow job) or straight to completed, and skip the
-- dispute. audit_admin_job_status_change (newest 20261031213213, NOID-23) only LOGS such a move; it never refused one.
-- create-payment's four admin money actions already refuse a party admin (same change, edge side).
--
-- Now, when the person making the change has the admin role AND is the job's poster (customer_id), its Helpr (helper_id
-- before or after the change) or on its crew (any group_job_helpers row for the job), the move must be one a member could
-- make: the member list of this same function, less every move out of 'disputed' (a dispute is settled by an admin
-- decision, never by someone on the job). The same list NOID-23 uses for "a member action, not an override". Two moves
-- stay open to her as a member:
--   * out of 'disputed' inside rpc_withdraw_dispute (its transaction-local app.dispute_withdraw_rpc flag, set only after
--     it checks auth.uid() is the dispute's opener): the opener dropping her own dispute is not a decision against the
--     other side;
--   * pending_approval -> open, approve_pending_job's move (a business approver approving a team post, never money).
-- Anything else raises "You're part of this job, so another admin has to do this. Nothing was changed." (42501), the
-- same words create-payment's party refusal uses. A service call (auth.uid() NULL) and an admin who is not on the job
-- are unchanged.
-- The admin test is public.has_role(auth.uid(), 'admin') alone: has_role is already false for a NULL uid, and a gate
-- of the form `auth.uid() IS NOT NULL AND ... THEN <guard>` is the shape scripts/ci/null-uid-trust.sql refuses.
--
-- Restated from its newest CREATE, 20260828020000_cancellation_requires_rpc (section 5; no later CREATE in the repo),
-- with the party branch added before the admin bypass. The trigger (trg_enforce_job_status_transition, BEFORE UPDATE OF
-- status) is unchanged. Grants restated: 20260505190000 revoked EXECUTE from PUBLIC, anon, authenticated.
-- Replay-safe: CREATE OR REPLACE; group_job_helpers exists from 20260311041556.
-- Proof: src/test/pglite/adminPartyCannotForceOwnJobStatus.pglite.mjs (applied 3x; NEW_MIGRATION=skip and mutants fail).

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

REVOKE ALL ON FUNCTION public.enforce_job_status_transition() FROM PUBLIC, anon, authenticated;
