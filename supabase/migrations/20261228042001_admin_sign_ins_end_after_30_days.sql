-- SEC-04: old admin sign-ins end.
--
-- What was there: nothing ever ended an admin sign-in, so old ones piled up and stayed usable.
--
-- Owner, 2026-12-27: "Yes, sign out everywhere" for both accounts, and after that an admin sign-in nobody has used for
-- 30 days ends on its own.
--
--   1. end_idle_admin_sessions(): ends every sign-in of an admin that was last used over 30 days ago. No arguments, so a
--      caller cannot choose whose or how old. No client role and no service key may run it; only the daily job does.
--      Members who are not admins are never touched. "Last used" is the newest of created, refreshed and updated;
--      refreshed_at is a plain timestamp in UTC. Deleting the sign-in deletes its refresh tokens (auth's own cascade).
--   2. A daily job, 09:33 UTC (3:33 AM in Louisiana), with its watchdog and catch-up rows.
--   3. Once: every sign-in of every admin who is not a test account ends now. Its admin_audit_log row is the mark that
--      it ran, so applying this file again signs nobody out.
--
-- Supabase's own limit (Auth settings, inactivity timeout; Pro plan) was the other choice. It applies to every member,
-- not to admins only, so everybody away for 30 days would have to sign in again, and it leaves the old rows in place.
--
-- The policy list is restated in full because src/test/cronCatchUpPolicy.test.ts reads the newest migration that seeds it.
-- Every row is 20261224230807's; admin-idle-sessions is the one added.
--
-- Guard: src/test/adminSessionsEnd.test.ts. Proof: src/test/pglite/adminSignIns1227.pglite.mjs (applied 3x).

CREATE OR REPLACE FUNCTION public.end_idle_admin_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_ended integer;
BEGIN
  DELETE FROM auth.sessions s
   WHERE EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.user_id = s.user_id AND ur.role = 'admin'::public.app_role)
     AND greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC', s.updated_at) < now() - interval '30 days';
  GET DIAGNOSTICS v_ended = ROW_COUNT;
  RETURN v_ended;
END;
$fn$;
REVOKE ALL ON FUNCTION public.end_idle_admin_sessions() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.end_idle_admin_sessions() IS
  'SEC-04: ends admin sign-ins last used over 30 days ago. Run only by the daily cron job admin-idle-sessions.';

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('admin-idle-sessions', interval '26 hours',
            'Ends admin sign-ins not used for 30 days (SEC-04): daily at 09:33 UTC.',
            'exempt',
            'Most days no admin sign-in has just turned 30 days old, so a run that ends none is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'admin-idle-sessions') THEN
      PERFORM cron.unschedule('admin-idle-sessions');
    END IF;
    PERFORM cron.schedule('admin-idle-sessions', '33 9 * * *',
      $c$SELECT public.cron_record_work('admin-idle-sessions', to_jsonb(public.end_idle_admin_sessions()));$c$);
  END IF;
END
$do$;

DO $do$
BEGIN
  IF to_regclass('public.cron_catchup_policy') IS NOT NULL THEN
    -- Restates the whole policy set (the guard reads the newest seeding migration).
INSERT INTO public.cron_catchup_policy (jobname, catch_up, max_late, reason) VALUES
  ('ops-daily-digest',                true,  interval '20 hours', 'Slack digest of the last 24h of ops alerts; writes only its own delivery receipt. A late digest is the Q30 case itself: 09-22 went 38h with none.'),
  ('sweep-daily-job-digest',          true,  interval '6 hours',  'In-app "New jobs in <parish>" digest; its own NOT EXISTS skips anyone digested in the last 23h, so it cannot double-send. Capped at 6h because a late run shifts the next day''s by that 23h dedupe.'),
  ('push-token-health',               true,  interval '20 hours', 'Monitor (Q82): counts push tokens and writes at most one error_logs row per UTC day. Read-only otherwise.'),
  ('marketing-token-health',          true,  interval '20 hours', 'Monitor: checks the Meta token and that the publish queue drains; reads and alerts only.'),
  ('money-reconciliation',            true,  interval '20 hours', 'STRICTLY READ-ONLY by design (header of supabase/functions/money-reconciliation/index.ts): selects and Stripe paymentIntents.retrieve only. Reports money drift, never moves money.'),
  ('detect-suspicious-user-patterns', true,  interval '20 hours', 'Inserts a fraud_flags row only when no unresolved flag of that type exists for the user; its windows are relative to now(). Re-running is idempotent.'),
  ('sweep-old-email-send-log',        true,  interval '20 hours', 'Age-based TTL delete: a late run deletes exactly what the next run would. Idempotent.'),
  ('sweep-old-notifications',         true,  interval '20 hours', 'Age-based TTL delete of old notifications. Idempotent.'),
  ('sweep-old-error-logs',            true,  interval '20 hours', 'Age-based TTL delete of old error_logs. Idempotent.'),
  ('prune-cron-run-details',          true,  interval '20 hours', 'Deletes cron.job_run_details older than 7 days; the catch-up reads only the latest slot. Idempotent.'),
  ('prune-cron-run-log',              true,  interval '20 hours', 'Age-based prune of cron_run_log. Idempotent.'),
  ('prune-edge-rate-limit-log',       true,  interval '20 hours', 'Age-based prune of the edge rate-limit log. Idempotent.'),
  ('cleanup-notifications',           true,  interval '20 hours', 'Deletes READ notifications older than 30 days (age-based). Idempotent.'),
  ('review-nag-cron',                 true,  interval '6 hours',  'User nudge with its own dedupe count per user and job inside WINDOW_HOURS, failing closed (unreadable count = already nagged). 6h cap keeps it inside daytime.'),
  ('engagement-automations',          true,  interval '6 hours',  'Lifecycle emails spaced by last_drip_at / last_approval_email_at, which it stamps on send: a late run cannot send a step twice. 6h cap keeps it inside daytime.'),
  ('charge-recurring-visits',         false, interval '1 hour',   'CHARGES CARDS for recurring visits. Money is never auto-rerun: a person checks what the missed day should have charged.'),
  ('expire-subscriptions',            false, interval '1 hour',   'Ends paid entitlements (one-time passes, lapsed tiers). Changes what a paying user has; a person decides.'),
  ('subscription-reconciliation',     false, interval '1 hour',   'REPAIRS tier state from Stripe (its header: "why this one repairs"). An automated entitlement writer is not re-run blind; a person decides.'),
  ('cleanup-abandoned-accounts',      false, interval '1 hour',   'DELETES accounts. Destructive; never re-run automatically.'),
  ('cleanup-stripe-webhook-events',   true,  interval '20 hours', 'Q167: deletes stripe_webhook_events processed over 30 days ago; the window is relative to now(), so a late run deletes exactly what an on-time one would have.'),
  ('cleanup-observability-tables',    true,  interval '20 hours', 'Q167: deletes analytics_events over 90 days and error_logs over 30; relative windows, idempotent, so a late run is the same prune.'),
  ('prune-retention-tables',          true,  interval '20 hours', 'CJ-003/CS-003: age-based deletes (login_history, notification_logs, profile_views, job_views, rate logs, W-9s over 4 years); every window is relative to now(), so a late run deletes exactly what an on-time one would have.'),
  ('purge-old-seed-data',             true,  interval '20 hours', 'Q65: age-based purge of is_seed test jobs (never money, never a fixture id, never profiles) and seed notifications; the window is relative to now() and every run is bounded and recorded, so a late run is the same purge.'),
  ('unfilled-series-visit-reminders', false, interval '1 hour',   'Tells a poster an empty series visit is TOMORROW (20261012195747). The text is relative to the run''s own day, so a late run past midnight would name the wrong day; its own once-per-visit ledger already stops a double send. Not re-run late.'),
  ('declutter-price-drops',           false, interval '1 hour',   'Declutter evening price drop (20261014210518): once per Louisiana day; a missed evening is simply skipped and the next evening drops 5% as usual. Not re-run late: a late run past midnight would spend the NEXT day''s drop.'),
  ('listing-photo-purge', false, interval '1 hour', 'Homes listing photo purge (20261019071203): deletes taken-down listings'' photos through the Storage API. Deletion is never re-run late; the next daily run deletes whatever is due.'),
  ('rentals-rent-sweep', false, interval '1 hour', 'Homes rent tracker (20261019073106): writes due rent rows, late fees and reminders. Not re-run late: the next daily run writes every missed rent row and fee itself (idempotent, from the first due date); only a missed reminder is skipped.'),
  ('rentals-deposit-sweep', false, interval '1 hour', 'Homes deposit tracker (20261019082216): deposit-return reminders by stage. Not re-run late: the next daily run sends the stage that is due (once each).'),
  ('job-match-roundups',              true,  interval '6 hours',  'Sends one "more jobs near you" email per member whose matches waited; it claims the batch (waiting -> 0) before sending, so a late run sends only what is still waiting and never twice. Capped at 6h so a very late run does not land in the evening.'),
  ('declutter-haul-away',             false, interval '1 hour',   'Declutter haul-away sweep (20261027165903): the "Haul-away is open" notice (once per listing, by its mark), a declined card''s haul-away job to abandoned, and the put-back-on-sale of a haul-away that never went ahead after 7 days. Not re-run late: the next daily run does everything that was due.'),
  ('declutter-price-nudge',           false, interval '1 hour',   'Declutter "drop the price?" nudge (20261030141656): one notice per unsold listing per 14 days, by its own mark. Not re-run late: the next daily run sends whatever is due.'),
  ('declutter-move-reminders',        false, interval '1 hour',   'Moving-sale reminders (20261030221156): the day-before notice says "tomorrow", so a late run past midnight would name the wrong day; the day-after notice looks back 3 days, so the next daily run sends it. Once each, by its own mark. Not re-run late.'),
  ('new-member-daily-summary',       false, interval '1 hour',   'One admin notice naming who joined since the last run (20261031152136). Not re-run late: the queue keeps everyone not yet summarized, so the next day''s run names them.'),
  ('gift-wish-list-prune',           true,  interval '20 hours', 'Gift guides wish list snapshot cleanup (20261120062130): deletes signed-out snapshots older than 90 days; a late run deletes the same rows, a repeat finds none. Safe to catch up.'),
  ('shops-inform-near-line',         false, interval '1 hour',   'Admin notice for a shop near the federal seller line (20261221210908): counts the last 12 months fresh each run and records each stage it told. Not re-run late: the next daily run sends whatever is still due, well inside the 10 days the law gives.'),
  ('shops-specials-start',           false, interval '1 hour',   'Tells followers a shop special has started (20261221210909): once per special, by its own mark. Not re-run late: the next daily run tells them about any special still running, and a one-day special that is over is never announced.'),
  ('shops-cottage-year-notice',      true,  interval '20 hours', 'January "confirm your home-kitchen sales" notice (20261222200306): once per shop per year, by its own mark (shops.cottage_year_asked), so a late run tells only the bakers not told yet.'),
  ('admin-idle-sessions',             true,  interval '20 hours', 'Ends admin sign-ins not used for 30 days (the migration that adds end_idle_admin_sessions): age-based, relative to now(), so a late run ends exactly what the next one would. Idempotent.')
    ON CONFLICT (jobname) DO UPDATE
      SET catch_up = EXCLUDED.catch_up, max_late = EXCLUDED.max_late,
          reason = EXCLUDED.reason, updated_at = now();
  END IF;
END
$do$;

-- 3. The one-time sign-out. An access token already in a browser keeps working until it runs out (an hour at most); it
-- cannot be renewed, because its sign-in is gone. Test accounts are left alone: they sign out by themselves.
DO $do$
DECLARE
  v_ended integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.admin_audit_log WHERE action = 'admin_sign_out_everywhere' AND target_id = 'SEC-04') THEN
    RETURN;
  END IF;
  DELETE FROM auth.sessions s
   WHERE EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.user_id = s.user_id AND ur.role = 'admin'::public.app_role)
     AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = s.user_id);
  GET DIAGNOSTICS v_ended = ROW_COUNT;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (NULL, 'admin_sign_out_everywhere', 'admin_sessions', 'SEC-04',
          jsonb_build_object('ended', v_ended, 'by', 'migration', 'reason', 'Owner 2026-12-27: sign both admin accounts out everywhere.'));
END
$do$;
