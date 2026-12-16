-- FTU-1634 (first-time-user audit 12-03, High): a payout Hold or Deny was invisible to the Helpr.
-- admin_set_payout_hold and admin_deny_payout_hold wrote payout_holds and the audit log and nothing the member sees,
-- so a Helpr whose earned pay was held or denied got no notice, reason or next step.
--
-- Both are restated VERBATIM from their newest definitions (admin_set_payout_hold: 20261004162921,
-- admin_deny_payout_hold: 20261103103000) with one notifications insert each:
--   - hold: "Your payouts are on hold" (no admin reason: it is internal; no promised date);
--   - deny: "Your payout wasn't approved" with the admin's reason (the dialog now says the member reads it).
-- Only the ADMIN actions notify. The automatic system holds (ban review, Declutter checks) write payout_holds
-- directly and are unchanged. No money moves differently: the hold itself is untouched.
-- Proof: src/test/pglite/payoutHoldDenyTellsHelpr.pglite.mjs.

CREATE OR REPLACE FUNCTION public.admin_set_payout_hold(p_helper_id uuid, p_reason text)
RETURNS public.payout_holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.payout_holds;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF p_helper_id IS NULL THEN
    RAISE EXCEPTION 'helper_required' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.payout_holds AS h (helper_id, reason, held_by, held_at)
  VALUES (p_helper_id, left(v_reason, 1000), v_uid, now())
  ON CONFLICT (helper_id) DO UPDATE
    SET reason = EXCLUDED.reason,
        held_by = EXCLUDED.held_by,
        held_at = EXCLUDED.held_at,
        denied_reason = NULL,
        denied_by = NULL,
        denied_at = NULL
  RETURNING h.* INTO v_row;

  INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
  VALUES (v_uid, 'payout_held_for_review', p_helper_id::text, 'user', jsonb_build_object('reason', v_row.reason));
  -- FTU-1634: the Helpr is told (bell + push). The admin's hold reason is internal and is not sent.
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (p_helper_id, 'Your payouts are on hold',
          'Our team is checking your account, so your payouts are paused for now. Questions? Tap here to write to us.',
          'warning', '/support');
  RETURN v_row;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_set_payout_hold(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_payout_hold(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_deny_payout_hold(p_helper_id uuid, p_reason text)
RETURNS public.payout_holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.payout_holds;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  -- A denial is recorded ON a hold; there is nothing to deny without one.
  UPDATE public.payout_holds h
     SET denied_reason = left(v_reason, 1000),
         denied_by = v_uid,
         denied_at = now()
   WHERE h.helper_id = p_helper_id
  RETURNING h.* INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_payout_hold' USING ERRCODE = 'PT404';
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
  VALUES (v_uid, 'payout_denied', p_helper_id::text, 'user', jsonb_build_object('reason', v_row.denied_reason));
  -- FTU-1634: the Helpr is told why, in the admin's own words (the deny dialog says the member reads it).
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (p_helper_id, 'Your payout wasn''t approved',
          'Our team couldn''t approve your payouts. Why: ' || btrim(v_row.denied_reason)
            || CASE WHEN btrim(v_row.denied_reason) ~ '[.!?]$' THEN '' ELSE '.' END || ' Questions? Tap here to write to us.',
          'warning', '/support');
  RETURN v_row;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_deny_payout_hold(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_deny_payout_hold(uuid, text) TO authenticated, service_role;
