-- Turns 'quotes' ON for everyone. Owner 2026-12-09 (~2:45 PM, through the lead): once Q2116 is fixed, Quotes go on
-- for everyone. Q2116 (a paid quote job that cannot hire its quoter is cancelled for a refund and its poster told;
-- an unpaid direct offer cannot be declined; create-payment refuses a quote checkout whose offer closed or whose
-- start passed) is 20261209203135_unhireable_paid_booking_refunds_and_tells_poster.sql, which runs first.
--
-- The switch is created 'off' by 20261015091114_job_quotes.sql (a switch is never born 'everyone') and was set to
-- 'testers' by an admin on 2026-10-17 (admin_audit_log, read on prod 2026-12-09: one set_feature_switch row for
-- 'quotes', off -> testers, 2026-10-17 12:21:03Z). It stays as the off button in Admin -> Settings.
--
-- Going live is otherwise an admin's flip in Admin -> Settings (20261012031120). This is an owner-approved
-- exception, listed by file in src/test/featureSwitchRegistry.test.ts (OWNER_APPROVED_GO_LIVE, exact).
--
-- AUDITED: the UPDATE fires feature_switches_audit_change, which writes the admin_audit_log row
-- (set_feature_switch, {from, to: everyone}) in the same transaction.
--
-- REPLAY-SAFE: it changes the switch only while NO admin_audit_log row for it is newer than this migration's own
-- clock time. The older testers row (2026-10-17) is the choice the owner is now replacing, so it does not count.
-- Its own first run writes a newer row, so a replay changes nothing, and once an admin sets the switch after this,
-- a replay never overrides that choice. Where the switch row is missing the UPDATE matches nothing.

UPDATE public.feature_switches
   SET audience = 'everyone', updated_at = now()
 WHERE key = 'quotes'
   AND audience IS DISTINCT FROM 'everyone'
   AND NOT EXISTS (
     SELECT 1 FROM public.admin_audit_log a
      WHERE a.action = 'set_feature_switch'
        AND a.target_type = 'feature_switch'
        AND a.target_id = 'quotes'
        AND a.created_at >= timestamptz '2026-12-09 20:44:14+00');
