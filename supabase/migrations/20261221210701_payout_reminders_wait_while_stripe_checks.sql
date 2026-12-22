-- FTU-1437: "Finish payout setup" reminders stop while Stripe is checking the bank.
--
-- A Helpr who gave Stripe everything waits a day or more for Stripe to finish.
-- stripe_payouts_enabled is false all that time, so the hire ladder kept telling
-- them to set up payouts they had already set up. The edge functions that read
-- the Stripe account now stamp stripe_payout_checking_at (details submitted,
-- payouts off, nothing due, not rejected) and clear it otherwise.
--
-- 1. The column. 2. It is a locked column (service_role only). 3.
-- claim_payout_setup_reminders restated whole from 20261031220849 with the one
-- condition changed; the ID-check reminders are unaffected.
--
-- Replay-safe: IF NOT EXISTS, CREATE OR REPLACE, guarded sync.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS stripe_payout_checking_at timestamptz;
COMMENT ON COLUMN public.profiles.stripe_payout_checking_at IS
  'Last live read in which Stripe had everything it asked for and was still checking the bank. NULL = not checking. Written by service_role only.';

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
    'stripe_payout_checking_at'
  ]::text[];
$function$;

REVOKE ALL ON FUNCTION public.profiles_locked_update_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profiles_locked_update_columns() TO service_role;

DO $sync$
BEGIN
  IF to_regprocedure('public.sync_profiles_update_grants()') IS NOT NULL THEN
    PERFORM public.sync_profiles_update_grants();
  END IF;
END
$sync$;

CREATE OR REPLACE FUNCTION public.claim_payout_setup_reminders(p_limit integer DEFAULT 100)
 RETURNS TABLE(helper_id uuid, reminder_key text, stage text, job_id uuid, job_title text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  -- When payout_after_hire went to everyone (feature_switches.updated_at,
  -- measured 2026-10-27). A constant on purpose: updated_at moves on every
  -- later audience change, and a hire before go-live was never told to set up
  -- at the hire, so it is not told now.
  v_since constant timestamptz := '2026-10-25 23:40:59+00';
BEGIN
  RETURN QUERY
  WITH hires AS (
    SELECT j.helper_id AS uid, j.id AS jid, j.title AS jtitle, j.payment_status::text AS pay,
           j.accepted_at AS hired_on,
           (j.status::text NOT IN ('completed', 'cancelled', 'disputed')) AS live
      FROM public.jobs j
     WHERE j.helper_id IS NOT NULL
       AND j.status::text <> 'cancelled'
       AND j.payment_status::text IN ('escrow', 'payout_pending')
    UNION ALL
    -- A crew seat: hired when it joined; the crew job may still be 'open'
    -- while other seats fill.
    SELECT g.helper_id, j.id, j.title, j.payment_status::text,
           g.joined_at,
           (j.status::text NOT IN ('completed', 'cancelled', 'disputed'))
      FROM public.group_job_helpers g
      JOIN public.jobs j ON j.id = g.job_id
     WHERE j.status::text <> 'cancelled'
       AND j.payment_status::text IN ('escrow', 'payout_pending')
  ),
  helprs AS (
    SELECT DISTINCT h.uid
      FROM hires h
      JOIN public.profiles p ON p.user_id = h.uid
     WHERE ((p.stripe_account_id IS NULL OR p.stripe_payouts_enabled IS NOT TRUE)
              -- FTU-1437: not while Stripe is checking bank details the member already gave: there is nothing
              -- for them to do. The stamp is trusted for 72 hours, so a missed Stripe update cannot silence this.
              AND NOT (p.stripe_account_id IS NOT NULL
                       AND COALESCE(p.stripe_payout_checking_at > now() - interval '72 hours', false))
              -- Owner 2026-10-30: the same ladder asks for the ID check while it is on for them.
              OR public.payout_waits_on_identity(h.uid))
       AND NOT (p.is_seed IS TRUE AND p.stripe_account_id IS NULL
                AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p.user_id))
       AND NOT EXISTS (SELECT 1 FROM public.payout_setup_reminders r
                        WHERE r.helper_id = h.uid AND r.claimed_at > now() - interval '20 hours')
       AND public.feature_enabled_for_user('payout_after_hire', h.uid)
       AND public.feature_enabled_for_user('payout_setup', h.uid)
  ),
  -- One 'hired' per hire: a live hire made after go-live and in the last 72 h
  -- that has not had its own. Not a COMPLETED or disputed job (owner report
  -- 2026-10-26), not a hire from before go-live, not one with no hire time.
  hired_due AS (
    SELECT DISTINCT ON (h.uid) h.uid, h.jid
      FROM hires h
     WHERE h.uid IN (SELECT x.uid FROM helprs x)
       AND h.live
       AND h.hired_on >= v_since
       AND h.hired_on > now() - interval '72 hours'
       AND NOT EXISTS (SELECT 1 FROM public.payout_setup_reminders r
                        WHERE r.helper_id = h.uid AND r.reminder_stage = 'hired' AND r.job_id = h.jid)
     ORDER BY h.uid, h.hired_on DESC, h.jid
  ),
  -- day1 / day3 / day7 per hire, counted from THAT hire's 'hired' reminder,
  -- and only while the hire is live.
  nudge_due AS (
    SELECT DISTINCT ON (n.uid) n.uid, n.jid, n.step
      FROM (
        SELECT h.uid, h.jid,
               CASE
                 WHEN hr.claimed_at <= now() - interval '7 days' AND COALESCE(ls.last_step, 0) < 3 THEN 'day7'
                 WHEN hr.claimed_at <= now() - interval '3 days' AND COALESCE(ls.last_step, 0) < 2 THEN 'day3'
                 WHEN hr.claimed_at <= now() - interval '1 day'  AND COALESCE(ls.last_step, 0) < 1 THEN 'day1'
               END AS step
          FROM hires h
          JOIN public.payout_setup_reminders hr
            ON hr.helper_id = h.uid AND hr.reminder_stage = 'hired' AND hr.job_id = h.jid
          LEFT JOIN LATERAL (
            SELECT max(CASE r.reminder_stage WHEN 'day1' THEN 1 WHEN 'day3' THEN 2 WHEN 'day7' THEN 3 ELSE 0 END) AS last_step
              FROM public.payout_setup_reminders r
             WHERE r.helper_id = h.uid AND r.job_id = h.jid AND r.reminder_stage IN ('day1', 'day3', 'day7')
          ) ls ON true
         WHERE h.live AND h.uid IN (SELECT x.uid FROM helprs x)
           -- Job reminders (owner 2026-10-29): the day1/day3/day7 follow-ups are
           -- switchable; 'hired' and 'money' stay always on.
           AND NOT EXISTS (SELECT 1 FROM public.notification_preferences np
                            WHERE np.user_id = h.uid AND np.remind_payout_followups IS FALSE)
      ) n
     WHERE n.step IS NOT NULL
     ORDER BY n.uid, n.jid
  ),
  due AS (
    SELECT x.uid,
           -- money first: one per job whose payout waits on this Helpr
           (SELECT 'money:' || h.jid::text FROM hires h
             WHERE h.uid = x.uid AND h.pay = 'payout_pending'
               AND NOT EXISTS (SELECT 1 FROM public.payout_setup_reminders r
                                WHERE r.helper_id = x.uid AND r.reminder_key = 'money:' || h.jid::text)
             ORDER BY h.jid LIMIT 1) AS money_key,
           (SELECT hd.jid FROM hired_due hd WHERE hd.uid = x.uid) AS hired_jid,
           (SELECT nd.jid FROM nudge_due nd WHERE nd.uid = x.uid) AS nudge_jid,
           (SELECT nd.step FROM nudge_due nd WHERE nd.uid = x.uid) AS nudge_step
      FROM helprs x
  ),
  chosen AS (
    SELECT d.uid,
           CASE WHEN d.money_key IS NOT NULL THEN d.money_key
                WHEN d.hired_jid IS NOT NULL THEN 'hired:' || d.hired_jid::text
                ELSE d.nudge_step || ':' || d.nudge_jid::text END AS rkey,
           CASE WHEN d.money_key IS NOT NULL THEN 'money'
                WHEN d.hired_jid IS NOT NULL THEN 'hired'
                ELSE d.nudge_step END AS rstage,
           CASE WHEN d.money_key IS NOT NULL THEN substr(d.money_key, 7)::uuid
                WHEN d.hired_jid IS NOT NULL THEN d.hired_jid
                ELSE d.nudge_jid END AS rjob
      FROM due d
     WHERE d.money_key IS NOT NULL OR d.hired_jid IS NOT NULL OR d.nudge_step IS NOT NULL
     ORDER BY d.uid
     LIMIT GREATEST(COALESCE(p_limit, 100), 0)
  ),
  ins AS (
    INSERT INTO public.payout_setup_reminders (helper_id, reminder_key, reminder_stage, job_id)
    SELECT c.uid, c.rkey, c.rstage, c.rjob FROM chosen c
    ON CONFLICT DO NOTHING
    RETURNING public.payout_setup_reminders.helper_id, public.payout_setup_reminders.reminder_key,
              public.payout_setup_reminders.reminder_stage, public.payout_setup_reminders.job_id
  )
  SELECT i.helper_id, i.reminder_key, i.reminder_stage, i.job_id, j.title
    FROM ins i
    LEFT JOIN public.jobs j ON j.id = i.job_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_payout_setup_reminders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_payout_setup_reminders(integer) TO service_role;
