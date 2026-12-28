-- SEQ-12 (security audit 12-27): a new column on public.profiles is closed to members until someone opens it.
--
-- sync_profiles_update_grants() (cron, every 10 minutes) gave members UPDATE on every column that was NOT on a lock
-- list, so each new column was writable by its owner until somebody remembered the list. identity_sha256, the code we
-- keep to recognise a banned person who comes back, was one of them: a member about to be banned could blank it.
--
-- The list is turned around. profiles_member_update_columns() names what a member may write; anything in neither list is
-- closed. It holds exactly the columns members can write today, less identity_sha256, so every screen and every older
-- app build saves as before (columns the server owns stay pinned by prevent_self_escalation, as now).
-- To open a new column: add it here in the migration that adds the column. profiles_locked_update_columns() stays as the
-- second lock: a column on both lists is closed. Guard: src/test/profilesNewColumnsStartClosed.test.ts.

CREATE OR REPLACE FUNCTION public.profiles_member_update_columns()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'id', 'user_id', 'full_name', 'location', 'bio', 'avatar_url', 'skills', 'hourly_rate', 'updated_at',
    'portfolio_urls', 'denial_email_count', 'last_denial_email_at', 'denial_reason', 'drip_step', 'last_drip_at',
    'approval_email_count', 'last_approval_email_at', 'date_of_birth', 'stripe_account_id', 'availability',
    'transportation', 'hear_about_us', 'experience_level', 'tools_equipment', 'emergency_contact_name',
    'emergency_contact_phone', 'extra_comments', 'application_count', 'parish', 'zip_code', 'idv_status',
    'idv_session_id', 'idv_attempted_at', 'idv_confidence', 'idv_failure_reason', 'onboarding_fee_paid',
    'onboarding_fee_charged_at', 'legacy_manual_review', 'email_verified', 'verification_email_count',
    'last_verification_email_at', 'is_licensed', 'is_insured', 'license_url', 'insurance_url', 'license_status',
    'insurance_status', 'license_reviewed_at', 'insurance_reviewed_at', 'license_reviewed_by',
    'insurance_reviewed_by', 'license_rejection_reason', 'insurance_rejection_reason', 'is_legacy_user',
    'accepted_terms_at', 'saved_helper_seen', 'has_applied_before', 'id_verification_status', 'latitude',
    'longitude', 'senior_mode', 'preferred_helper_id', 'available_until', 'background_check_status',
    'marketing_consent', 'terms_version_accepted', 'terms_accepted_at', 'auto_tip_mode', 'auto_tip_value',
    'auto_tip_cap', 'auto_release_on_complete', 'is_seed', 'business_name', 'stripe_identity_verified',
    'stripe_identity_verified_at', 'stripe_charges_enabled', 'stripe_payouts_enabled', 'idv_attempt_count',
    'license_expires_at', 'insurance_expires_at', 'subscription_source', 'location_captured_at', 'parish_source',
    'onboarding_tour_completed_at', 'auto_tip_enabled_at', 'age_attested_at', 'share_job_photos',
    'under_13_blocked_at', 'under_13_waiting_since', 'handle', 'handle_changed_at', 'show_near_you',
    'show_in_search', 'language'
  ]::text[];
$function$;

REVOKE ALL ON FUNCTION public.profiles_member_update_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_member_update_columns() TO service_role;

CREATE OR REPLACE FUNCTION public.profiles_locked_update_columns()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'subscription_tier',
    'subscription_expires_at',
    'stripe_customer_id',
    'stripe_subscription_id',
    'subscription_billing_cycle',
    'subscription_cancel_at_period_end',
    -- ADDED 20260903030126. The Apple IAP receipt anchor — the Stripe
    -- linkage's twin on the other payment rail. `verify-apple-iap` keys
    -- subscription_tier off it, so a member who could write it could forge the
    -- evidence of their own subscription.
    'apple_original_transaction_id',
    -- ADDED 20260903070258, all three proven writable by a non-admin.
    'boost_credit_used_month',
    'created_at',
    'email',
    -- ADDED 20260903072540. The idempotency guard on account deletion's
    -- PII-stripping step. Writable by the person being deleted, which removes
    -- the "already stripped if deleteUser fails" property that the purge
    -- ordering exists to provide.
    'anonymized_at',
    -- ADDED 20260915043201. The count half of the free monthly boost meter;
    -- resetting it re-grants spent boosts, same as the month beside it.
    'boost_credit_used_count',
    -- ADDED Q304 (20260923212305). The moderation verdict and the instant a
    -- temp ban lifts. Written only by service_role (admin-user-actions
    -- set_ban_status) and SECURITY DEFINER functions (the ladder RPCs,
    -- sweep_expired_auto_bans, enforce_retained_ban).
    'ban_status',
    'auto_suspended_until',
    -- ADDED 20261019010447 (Q2092). What an email
    -- unsubscribe link turned off; its resubscribe restores exactly this, so a
    -- member who could write it could restore consent through the link that
    -- they never gave. Written only by the email-unsubscribe function.
    'promotions_before_unsubscribe',
    -- ADDED 20261102092917 (Q1805, Q1586(a)). A member's phone is written only
    -- by save_my_phone (SECURITY DEFINER, rate-limited, 20261102082018). That
    -- migration revoked UPDATE (phone) from authenticated, but the
    -- sync-profiles-update-grants cron re-grants every column NOT in this list,
    -- so it put the grant straight back (measured live 2026-11-02 after
    -- db-deploy: attacl {authenticated=w/postgres}).
    'phone',
    -- ADDED 20261209120000 (FTU-1443). Stripe Identity's last_error.code,
    -- written only by stripe-idv-webhook (service_role). It picks the line the
    -- member's ID sheet shows and whether "Try again with Stripe" leads, so a
    -- member who could write it could rewrite their own failure.
    'idv_failure_code',
    -- ADDED 20261221210701 (FTU-1437). Written only by service_role from a live
    -- Stripe read; a member who could write it could silence payout reminders.
    'stripe_payout_checking_at',
    -- ADDED 20261228063000 (SEQ-12). The code retain_ban_for_user keeps to recognise a banned person who comes back.
    -- Written only by the ID-check webhook (service_role); a member about to be banned could blank it.
    'identity_sha256'
  ]::text[];
$function$;

REVOKE ALL ON FUNCTION public.profiles_locked_update_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_locked_update_columns() TO service_role;

CREATE OR REPLACE FUNCTION public.sync_profiles_update_grants()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_locked    text[] := public.profiles_locked_update_columns();
  v_writable  text[];
  v_closed    text[];
  v_needs_fix boolean;
BEGIN
  -- What a member may write: on the open list, not on the lock list, and really a column.
  SELECT array_agg(c.name ORDER BY c.num) FILTER (WHERE c.open),
         array_agg(c.name ORDER BY c.num) FILTER (WHERE NOT c.open)
    INTO v_writable, v_closed
    FROM (SELECT a.attname::text AS name, a.attnum AS num,
                 a.attname::text = ANY (public.profiles_member_update_columns())
                 AND NOT (a.attname::text = ANY (v_locked)) AS open
            FROM pg_attribute a
           WHERE a.attrelid = 'public.profiles'::regclass AND a.attnum > 0 AND NOT a.attisdropped) c;

  IF v_writable IS NULL THEN
    -- Nothing to grant. Should be impossible; refuse to proceed rather than
    -- revoke UPDATE and grant nothing back.
    RETURN jsonb_build_object('repaired', false, 'reason', 'no writable columns resolved');
  END IF;

  -- Drift test, cheap and lock-free: a table-wide grant, a closed column a client can write, or an open one it cannot.
  v_needs_fix :=
       has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
    OR has_table_privilege('anon', 'public.profiles', 'UPDATE')
    OR EXISTS (SELECT 1 FROM unnest(v_closed) c WHERE has_column_privilege('authenticated', 'public.profiles', c, 'UPDATE'))
    OR EXISTS (SELECT 1 FROM unnest(v_writable) c WHERE NOT has_column_privilege('authenticated', 'public.profiles', c, 'UPDATE'));

  IF v_needs_fix THEN
    -- anon loses UPDATE outright and gets nothing back: the surviving UPDATE
    -- policies both require auth.uid(), which anon does not have. service_role
    -- is untouched: it is what every Stripe writer authenticates as.
    REVOKE UPDATE ON public.profiles FROM authenticated, anon;
    EXECUTE format(
      'GRANT UPDATE (%s) ON public.profiles TO authenticated',
      (SELECT string_agg(quote_ident(c), ', ') FROM unnest(v_writable) AS c)
    );
  END IF;

  RETURN jsonb_build_object('repaired', v_needs_fix,
                            'locked_columns', to_jsonb(v_locked),
                            'granted_columns', array_length(v_writable, 1));
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_profiles_update_grants() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_profiles_update_grants() TO service_role;

DO $do$ BEGIN PERFORM public.sync_profiles_update_grants(); END $do$;
