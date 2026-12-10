-- Owner 2026-12-09 (~4:35 PM, pop-up "Turn ID check + $2 off"): no ID checks and no $2 setup fee for anyone until
-- she turns them back on. The $2 exists to cover Stripe Identity, so the two go off together.
--
-- 1. identity_check -> 'off'. OFF already means no ID check anywhere (identity_check_exempt() is true,
--    helper_accept_missing() drops 'stripe_id', the app shows no ID prompt), and the Helpr / seller / delivery
--    setup fee taken from a first payout answers 0 while it is off (20261031220617 and its seller twin).
--    AUDITED: the UPDATE fires feature_switches_audit_change. REPLAY-SAFE: it changes the switch only while no
--    admin_audit_log row for it is newer than this migration's clock time, so an admin's later choice in
--    Admin -> Settings is never overridden.
-- 2. platform_settings.onboarding_fee_cents -> 0. create-payment bills a poster's first-job fee only when it is
--    > 0, so posters pay no setup fee. To restore it later: set it back to 200 (the schema default).
--    REPLAY-SAFE: only while it is still the old 200.

UPDATE public.feature_switches
   SET audience = 'off', updated_at = now()
 WHERE key = 'identity_check'
   AND audience IS DISTINCT FROM 'off'
   AND NOT EXISTS (
     SELECT 1 FROM public.admin_audit_log a
      WHERE a.action = 'set_feature_switch'
        AND a.target_type = 'feature_switch'
        AND a.target_id = 'identity_check'
        AND a.created_at >= timestamptz '2026-12-09 22:30:00+00');

UPDATE public.platform_settings
   SET onboarding_fee_cents = 0
 WHERE onboarding_fee_cents = 200;
