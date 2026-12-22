-- JOB-454: turns 'refund_requests' ON for everyone (owner 2026-12-22, docs/OWNER-DECISIONS.md "Audit money and rules
-- calls"). What it waited on is in: the Activity words for an open refund request (JOB-468, 20261221201003), its
-- deadline reminders (JOB-462, 20261221203040) and the walk of an agreed refund through the split (JOB-466,
-- src/test/edge/refundAgreementChain.test.ts).
--
-- The switch is created 'off' by 20261021102943_refund_requests.sql. It stays as the off button in Admin -> Settings.
-- Going live is otherwise an admin's flip in Admin -> Settings (20261012031120). This is an owner-approved exception,
-- listed by file in src/test/featureSwitchRegistry.test.ts (OWNER_APPROVED_GO_LIVE, exact).
--
-- AUDITED: the UPDATE fires feature_switches_audit_change, which writes the admin_audit_log row in the same
-- transaction. REPLAY-SAFE: it changes the switch only while no admin_audit_log row for it is newer than this
-- migration's own clock time, so a replay changes nothing and never overrides an admin's later choice.

UPDATE public.feature_switches
   SET audience = 'everyone', updated_at = now()
 WHERE key = 'refund_requests'
   AND audience IS DISTINCT FROM 'everyone'
   AND NOT EXISTS (
     SELECT 1 FROM public.admin_audit_log a
      WHERE a.action = 'set_feature_switch'
        AND a.target_type = 'feature_switch'
        AND a.target_id = 'refund_requests'
        AND a.created_at >= timestamptz '2026-12-22 20:01:00+00');

-- The sweep's reason for a quiet run no longer says testers only.
DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    UPDATE public.cron_work_expectations
       SET work_exempt_reason = 'Refund requests are rare, so a run that finds nothing to do is the healthy state.'
     WHERE jobname = 'refund-request-sweep' AND work_visibility = 'exempt';
  END IF;
END
$do$;
