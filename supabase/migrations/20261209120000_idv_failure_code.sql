-- FTU-1443: keep Stripe Identity's failure CODE next to its reason.
--
-- WHAT WAS MISSING. stripe-idv-webhook turns every requires_input (blurry
-- photo, glare, selfie mismatch, an ID type Stripe does not take) into
-- manual_review and saves only last_error.reason, free text the member never
-- sees. The member's sheet then says "with our team, usually within 24 hours"
-- even when a retake would fix it in a minute.
--
-- THE FIX. profiles.idv_failure_code holds last_error.code
-- (docs.stripe.com/api/identity/verification_sessions/object, last_error.code).
-- The webhook (service_role) writes it on requires_input and clears it on every
-- other outcome. The member reads it on their own row (the existing own-row
-- SELECT policy, same as idv_failure_reason) and the sheet maps the capture
-- codes to one plain line and leads with "Try again with Stripe".
--
-- NOT WRITABLE BY THE MEMBER. A REVOKE alone is not enough: the
-- sync-profiles-update-grants cron (every 10 minutes, 20260901011254) grants
-- `authenticated` UPDATE on every profiles column NOT in
-- profiles_locked_update_columns(), so a new column becomes member-writable
-- within ten minutes of db-deploy (the same thing happened to phone,
-- 20261102092917). A member who could write it could change their own sheet's
-- line and make "Try again with Stripe" the lead button. So this file restates
-- profiles_locked_update_columns() from its newest definition (20261102092917)
-- with 'idv_failure_code' added at the end, REVOKEs the column, and runs the
-- sync, which leaves it out of the grant from now on.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, a REVOKE, and the
-- sync (idempotent, guarded by to_regprocedure). Prod rows start NULL, which the
-- sheet reads as "no code" (today's words).

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS idv_failure_code text;

COMMENT ON COLUMN public.profiles.idv_failure_code IS
  'Stripe Identity last_error.code from the latest requires_input (FTU-1443). Written by stripe-idv-webhook only; NULL otherwise.';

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
    'idv_failure_code'
  ]::text[];
$function$;

REVOKE ALL ON FUNCTION public.profiles_locked_update_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_locked_update_columns() TO service_role;

REVOKE UPDATE (idv_failure_code) ON public.profiles FROM authenticated;

DO $sync$
BEGIN
  IF to_regprocedure('public.sync_profiles_update_grants()') IS NOT NULL THEN
    PERFORM public.sync_profiles_update_grants();
  END IF;
END
$sync$;
