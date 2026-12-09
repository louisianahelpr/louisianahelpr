-- FTU-0391 (fix queue 1203 Q3-32, review 12-9): who decides a job dispute has one name in every member notice,
-- "Helpr support". The newest rpc_escalate_dispute (20261109215021_notices_our_team_and_no_strike.sql) still told both
-- parties (and every other crew member) "Our team will decide this dispute" / "... was escalated. Our team will decide
-- it — the payment stays on hold until then.", while the 72-hour sweep (auto-resolve-disputes) says "Helpr support will
-- decide this dispute" for the same kind of event. WORDING ONLY: the two party notice titles and bodies change.
--   title:   'Helpr support will decide this dispute'
--   message: 'The dispute on "<title>" was escalated. Helpr support will decide it. The payment stays on hold until then.'
-- The admin fan-out ("Dispute escalated", "needs an admin decision") is admin-facing and unchanged.
-- Body = the newest repo definition byte for byte with only those literals changed. Grants restated as before
-- (20261109215021: REVOKE FROM PUBLIC, anon; EXECUTE to authenticated, service_role). Replay-safe: CREATE OR REPLACE.
-- MONEY: none. AUTHZ: none.
-- Proof: src/test/pglite/escalateDisputeNoticeHelprSupport.pglite.mjs (3x replay; wording-only shape check; --before red).

CREATE OR REPLACE FUNCTION public.rpc_escalate_dispute(_job_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _customer uuid;
  _helper uuid;
  _title text;
  _status text;
  _dispute_status text;
  _other uuid;
  _admin uuid;
  _is_group boolean;
  _on_crew boolean := false;
  _member uuid;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- FOR UPDATE for the same reason rpc_open_dispute takes it: two parties can
  -- escalate the same dispute at the same instant, and the second one must
  -- read the first one's write rather than both fanning out to every admin.
  SELECT customer_id, helper_id, title, status::text, dispute_status, is_group_job
    INTO _customer, _helper, _title, _status, _dispute_status, _is_group
    FROM public.jobs WHERE id = _job_id FOR UPDATE;

  IF _customer IS NULL THEN
    RAISE EXCEPTION 'job not found';
  END IF;

  -- NULL-safe and roster-aware (Q728): on a crew jobs.helper_id is NULL, so
  -- `_uid <> _helper` was NULL and ANY signed-in account could escalate a
  -- crew's dispute (which stops the 72h sweep and holds the crew's pay).
  _on_crew := _is_group IS TRUE AND EXISTS (
    SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id AND g.helper_id = _uid);
  IF _uid IS DISTINCT FROM _customer
     AND (_helper IS NULL OR _uid IS DISTINCT FROM _helper)
     AND NOT _on_crew THEN
    RAISE EXCEPTION 'not authorized for this job';
  END IF;

  IF _status <> 'disputed' THEN
    RAISE EXCEPTION 'job is not disputed';
  END IF;

  -- Already escalated is a NO-OP, not an error. Both parties can now escalate
  -- and the control stays on screen; making the second tap fail would show an
  -- error for an action whose desired end state already holds. Returning early
  -- also means the admin fan-out happens exactly once per escalation.
  IF _dispute_status = 'escalated' THEN
    RETURN _job_id;
  END IF;

  -- The two pre-decision values of the mirror column. Anything else
  -- ('auto_resolved', 'resolved') means the dispute is over and there is
  -- nothing left to hand an admin.
  IF _dispute_status IS NOT NULL AND _dispute_status NOT IN ('open', 'helper_responded') THEN
    RAISE EXCEPTION 'dispute is no longer open';
  END IF;

  UPDATE public.jobs
     SET dispute_status = 'escalated'
   WHERE id = _job_id;

  _other := CASE WHEN _uid = _customer THEN _helper ELSE _customer END;

  -- A crew: every other hired member is told as well (the poster through
  -- _other when a member escalated).
  FOR _member IN
    SELECT g.helper_id FROM public.group_job_helpers g
     WHERE _is_group IS TRUE AND g.job_id = _job_id
       AND g.helper_id IS NOT NULL AND g.helper_id IS DISTINCT FROM _uid
  LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      _member,
      'Helpr support will decide this dispute',
      'The dispute on "' || COALESCE(_title, 'a job') ||
        '" was escalated. Helpr support will decide it. The payment stays on hold until then.',
      'warning',
      '/jobs?job=' || _job_id::text
    );
  END LOOP;

  -- The counterparty: the decision just moved to a human and the deadline they
  -- were watching will no longer fire.
  IF _other IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      _other,
      'Helpr support will decide this dispute',
      'The dispute on "' || COALESCE(_title, 'a job') ||
        '" was escalated. Helpr support will decide it. The payment stays on hold until then.',
      'warning',
      CASE WHEN _other = _customer
           THEN '/posts?job=' || _job_id::text
           ELSE '/jobs?job=' || _job_id::text
      END
    );
  END IF;

  -- The admins, who are the ones who actually decide it. This is the half that
  -- could not be done from the client at all. `?view=` is what Admin.tsx reads.
  FOR _admin IN SELECT user_id FROM public.user_roles WHERE role = 'admin' LOOP
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      _admin,
      'Dispute escalated',
      '"' || COALESCE(_title, 'a job') || '" dispute has been escalated and needs an admin decision. Payment is on hold.',
      -- `admin_alert`, not `warning`: this is addressed to admins only, and
      -- typing it as a severity puts it in the same preference bucket as
      -- party-facing warnings (N-011).
      'admin_alert',
      '/admin?view=disputes&job=' || _job_id::text
    );
  END LOOP;

  RETURN _job_id;
END;
$function$
;

REVOKE ALL ON FUNCTION public.rpc_escalate_dispute(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_escalate_dispute(uuid) TO authenticated, service_role;
