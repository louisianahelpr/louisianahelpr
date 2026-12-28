-- HOM-14, HOM-15, HOM-35, HOM-45 (homes audit 12-27): how a repair request ends.
--
-- WHAT WAS WRONG
--   HOM-14  "Auto-approve repairs up to $150" approved every repair whatever it cost (no cost is known), and an approved
--           request could never be turned down or closed. One fixed another way stayed Approved forever.
--   HOM-15  A landlord who answered "I'll handle it myself" showed the tenant "Declined", with no way to say it was fixed.
--   HOM-35  A tenant could only accept the visit time a Helpr offered.
--
-- FIX
--   1. Two new states: 'landlord_handling' (the landlord takes care of it) and 'done'. "I'll handle it myself" and
--      "Already scheduled" lead to the first; "No" stays 'declined' for the other two reasons.
--   2. rentals_decline_request works on an approved request too, while no job for it is open, paid or being refunded.
--   3. rentals_close_request: the landlord marks a repair done. The tenant is asked whether it was fixed.
--   4. rentals_tenant_answer_fixed also answers a repair the landlord handled: "yes" closes it, "no" opens it again and
--      tells the landlord.
--   5. rentals_decline_visit: "that time doesn't work", with a short note to the Helpr. The offer is cleared, so the
--      Helpr offers another.
--   6. A landlord who was handling it can still approve it and post a job.
--
-- MONEY: none; a request with a live job is never closed here. AUTHZ: the request's own landlord or tenant only, behind
-- the hidden switch. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-14, HOM-15, HOM-35). Guard: src/test/homesAudit1227/repairs.test.tsx.

ALTER TABLE public.maintenance_requests DROP CONSTRAINT IF EXISTS maintenance_requests_status_check;
ALTER TABLE public.maintenance_requests ADD CONSTRAINT maintenance_requests_status_check
  CHECK (status IN ('submitted', 'approved', 'landlord_handling', 'declined', 'withdrawn', 'done'));
ALTER TABLE public.maintenance_requests ADD COLUMN IF NOT EXISTS visit_declined_at timestamptz;
ALTER TABLE public.maintenance_requests ADD COLUMN IF NOT EXISTS closed_at timestamptz;

-- Is any job for this request still open, paid, being paid or being refunded? The rule rentals_request_job_state shows
-- as anything but 'none'. The job row is locked, so a payment or a cancel in flight waits.
CREATE OR REPLACE FUNCTION public.rentals_request_has_live_job(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  PERFORM 1 FROM public.jobs j
   WHERE j.id = p_job_id
     AND NOT (COALESCE(j.payment_status, 'unpaid') IN ('refunded', 'cancelled')
              OR (j.status::text = 'cancelled' AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'failed', 'abandoned')
                  AND (j.stripe_session_id IS NULL OR j.payment_status = 'abandoned')))
   FOR SHARE;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_request_has_live_job(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_request_has_live_job(uuid) TO service_role;

-- rentals_approve_request, restated from its newest body. CHANGED: also from 'landlord_handling'.
CREATE OR REPLACE FUNCTION public.rentals_approve_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_tenant uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  UPDATE public.maintenance_requests
     SET status = 'approved', decline_reason_code = NULL, decline_reason_text = NULL, decided_at = now(), updated_at = now(),
         tenant_says_fixed = NULL, tenant_fixed_note = NULL, tenant_answered_at = NULL,
         -- Opened again after an earlier job for it finished: the new job is a new link.
         job_id = CASE WHEN status = 'landlord_handling' THEN NULL ELSE job_id END
   WHERE id = p_request_id AND landlord_id = v_uid AND status IN ('submitted', 'landlord_handling')
  RETURNING tenant_id INTO v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM public.rentals_notify(v_tenant, 'Repair approved',
    'Your landlord approved your repair request. You''ll hear when a Helpr is booked.',
    '/rentals/requests/' || p_request_id::text, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_approve_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_approve_request(uuid) TO authenticated, service_role;

-- rentals_decline_request, restated from its newest body. CHANGED: an approved request with no live job too, and the
-- landlord's own repair is not a "no".
CREATE OR REPLACE FUNCTION public.rentals_decline_request(p_request_id uuid, p_reason_code text, p_reason_text text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_r public.maintenance_requests%ROWTYPE;
  v_text text := nullif(btrim(coalesce(p_reason_text, '')), '');
  v_leak text;
  v_self boolean := COALESCE(p_reason_code IN ('handle_myself', 'already_scheduled'), false);
  v_job uuid;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  IF p_reason_code IS NULL OR p_reason_code NOT IN ('handle_myself', 'not_my_responsibility', 'already_scheduled', 'other') THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;
  IF p_reason_code = 'other' AND char_length(coalesce(v_text, '')) < 5 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;
  IF char_length(coalesce(v_text, '')) > 500 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  IF v_text IS NOT NULL THEN
    v_leak := public.contact_leak_reason(v_text);
    IF v_leak IS NOT NULL THEN
      RAISE EXCEPTION 'contact_info_not_allowed' USING ERRCODE = '22023', DETAIL = v_leak;
    END IF;
  END IF;
  -- The job first, then the request, the order link_maintenance_request_job takes.
  SELECT r.job_id INTO v_job FROM public.maintenance_requests r WHERE r.id = p_request_id AND r.landlord_id = v_uid;
  IF v_job IS NOT NULL AND public.rentals_request_has_live_job(v_job) THEN
    RAISE EXCEPTION 'repair_has_a_job' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_r FROM public.maintenance_requests
   WHERE id = p_request_id AND landlord_id = v_uid AND status IN ('submitted', 'approved') FOR UPDATE;
  IF NOT FOUND OR v_r.job_id IS DISTINCT FROM v_job THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  UPDATE public.maintenance_requests
     SET status = CASE WHEN v_self THEN 'landlord_handling' ELSE 'declined' END,
         decline_reason_code = p_reason_code, decline_reason_text = v_text, decided_at = now(), updated_at = now()
   WHERE id = p_request_id;
  IF v_self THEN
    PERFORM public.rentals_notify(v_r.tenant_id, 'Your landlord is taking care of it',
      CASE WHEN p_reason_code = 'already_scheduled' THEN 'Your landlord already scheduled this repair.' ELSE 'Your landlord will handle this repair.' END
        || ' Open it to say when it''s fixed.',
      '/rentals/requests/' || p_request_id::text, false);
  ELSE
    PERFORM public.rentals_notify(v_r.tenant_id, 'Repair turned down',
      'Your landlord turned down your repair request. Open it to see why.',
      '/rentals/requests/' || p_request_id::text, false);
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_decline_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_decline_request(uuid, text, text) TO authenticated, service_role;

-- The landlord: this repair is done (fixed another way, or by them).
CREATE OR REPLACE FUNCTION public.rentals_close_request(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_job uuid;
  v_r public.maintenance_requests%ROWTYPE;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  SELECT r.job_id INTO v_job FROM public.maintenance_requests r WHERE r.id = p_request_id AND r.landlord_id = v_uid;
  -- A finished, paid job is done by its own steps; one still open, being paid or refunded can't be closed over.
  -- Both reads hold the job row until commit, so a payment or a cancel in flight waits.
  IF v_job IS NOT NULL THEN
    PERFORM 1 FROM public.jobs j WHERE j.id = v_job AND j.status::text = 'completed' FOR SHARE;
    IF NOT FOUND AND public.rentals_request_has_live_job(v_job) THEN
      RAISE EXCEPTION 'repair_has_a_job' USING ERRCODE = '22023';
    END IF;
  END IF;
  SELECT * INTO v_r FROM public.maintenance_requests
   WHERE id = p_request_id AND landlord_id = v_uid AND status IN ('approved', 'landlord_handling') FOR UPDATE;
  IF NOT FOUND OR v_r.job_id IS DISTINCT FROM v_job THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  UPDATE public.maintenance_requests SET status = 'done', closed_at = now(), updated_at = now() WHERE id = p_request_id;
  PERFORM public.rentals_notify(v_r.tenant_id, 'Was your repair fixed?',
    'Your landlord marked your repair as done. Open it to say if it was fixed.',
    '/rentals/requests/' || p_request_id::text, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_close_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_close_request(uuid) TO authenticated, service_role;

-- rentals_tenant_answer_fixed, restated from its newest body. CHANGED: a repair with no job (the landlord handled it, or
-- marked it done) can be answered too, for 60 days after it was marked done.
CREATE OR REPLACE FUNCTION public.rentals_tenant_answer_fixed(p_request_id uuid, p_fixed boolean, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_landlord uuid;
  v_job uuid;
  v_status text;
  v_leak text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  IF p_fixed IS NULL THEN
    RAISE EXCEPTION 'answer_required' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 500 THEN
    RAISE EXCEPTION 'note_too_long' USING ERRCODE = '22023';
  END IF;
  IF nullif(btrim(coalesce(p_note, '')), '') IS NOT NULL THEN
    v_leak := public.contact_leak_reason(p_note);
    IF v_leak IS NOT NULL THEN
      RAISE EXCEPTION 'contact_info_not_allowed' USING ERRCODE = '22023', DETAIL = v_leak;
    END IF;
  END IF;
  SELECT r.job_id, r.status INTO v_job, v_status FROM public.maintenance_requests r
   WHERE r.id = p_request_id AND r.tenant_id = v_uid
     AND (r.status IN ('approved', 'landlord_handling') OR (r.status = 'done' AND r.closed_at > now() - interval '60 days'));
  IF NOT FOUND OR (v_status = 'approved' AND v_job IS NULL) THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Race class (check-race-class): on a repair with a job, the job's status decides this write, so the
  -- job row is held FOR SHARE until commit (a cancel or reopen waits). Job
  -- first, then the request, the same order link_maintenance_request_job takes,
  -- so the two never deadlock; the request is re-read under its lock and must
  -- still point at the job that was checked.
  IF v_status = 'approved' THEN
    PERFORM 1 FROM public.jobs j WHERE j.id = v_job
       AND j.status IN ('in_progress', 'pending_approval', 'completed', 'revision_requested', 'disputed')
     FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
    END IF;
  END IF;
  SELECT r.landlord_id INTO v_landlord FROM public.maintenance_requests r
   WHERE r.id = p_request_id AND r.tenant_id = v_uid AND r.status = v_status AND r.job_id IS NOT DISTINCT FROM v_job
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  UPDATE public.maintenance_requests
     SET tenant_says_fixed = p_fixed, tenant_fixed_note = nullif(btrim(coalesce(p_note, '')), ''),
         tenant_answered_at = now(), updated_at = now(),
         -- With no job to release, the answer itself closes the repair, or opens it again.
         status = CASE WHEN v_status = 'approved' THEN status WHEN p_fixed THEN 'done' ELSE 'landlord_handling' END,
         closed_at = CASE WHEN v_status = 'approved' THEN closed_at WHEN p_fixed THEN COALESCE(closed_at, now()) ELSE NULL END
   WHERE id = p_request_id;
  PERFORM public.rentals_notify(v_landlord,
    CASE WHEN p_fixed THEN 'Tenant says it''s fixed' ELSE 'Tenant says it''s NOT fixed' END,
    CASE WHEN v_status = 'approved' THEN 'Your tenant answered "Was it fixed?". Check before you confirm the job.'
         WHEN p_fixed THEN 'Your tenant says the repair is fixed. Nothing left to do.'
         ELSE 'Your tenant says the repair still isn''t fixed. Open it to see their note.' END,
    '/rentals/requests/' || p_request_id::text, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_tenant_answer_fixed(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_tenant_answer_fixed(uuid, boolean, text) TO authenticated, service_role;

-- The tenant: that visit time doesn't work. The exact time on their screen is sent, as with the OK.
CREATE OR REPLACE FUNCTION public.rentals_decline_visit(p_request_id uuid, p_at timestamptz, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_job uuid;
  v_helper uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_leak text;
BEGIN
  PERFORM public.require_feature('rentals');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.rentals_assert_member();
  v_uid := (SELECT auth.uid());
  IF char_length(coalesce(v_note, '')) > 200 THEN
    RAISE EXCEPTION 'too_long' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL THEN
    v_leak := public.contact_leak_reason(v_note);
    IF v_leak IS NOT NULL THEN
      RAISE EXCEPTION 'contact_info_not_allowed' USING ERRCODE = '22023', DETAIL = v_leak;
    END IF;
  END IF;
  SELECT r.job_id INTO v_job FROM public.maintenance_requests r
   WHERE r.id = p_request_id AND r.tenant_id = v_uid AND r.status = 'approved';
  IF NOT FOUND OR v_job IS NULL THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT j.helper_id INTO v_helper FROM public.jobs j
   WHERE j.id = v_job AND j.helper_confirmed_at IS NOT NULL
     AND j.status::text IN ('accepted', 'in_progress', 'revision_requested') AND j.payment_status = 'escrow'
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM 1 FROM public.maintenance_requests r
   WHERE r.id = p_request_id AND r.tenant_id = v_uid AND r.status = 'approved' AND r.job_id = v_job
     AND r.visit_job_id = v_job AND r.visit_proposed_for IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_visit_proposed' USING ERRCODE = '22023';
  END IF;
  IF p_at IS NULL OR NOT EXISTS (SELECT 1 FROM public.maintenance_requests r WHERE r.id = p_request_id AND r.visit_proposed_for = p_at) THEN
    RAISE EXCEPTION 'visit_time_changed' USING ERRCODE = '22023';
  END IF;
  -- visit_proposed_at cleared: the Helpr's next offer is told at once, not held for 10 minutes.
  UPDATE public.maintenance_requests
     SET visit_proposed_for = NULL, visit_proposed_at = NULL, visit_confirmed_at = NULL, visit_declined_at = now(), updated_at = now()
   WHERE id = p_request_id;
  PERFORM public.rentals_notify(v_helper, 'The tenant can''t do that time',
    'Offer another visit time.' || CASE WHEN v_note IS NULL THEN '' ELSE ' They said: ' || v_note END,
    '/posts?job=' || v_job::text, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_decline_visit(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rentals_decline_visit(uuid, timestamptz, text) TO authenticated, service_role;
