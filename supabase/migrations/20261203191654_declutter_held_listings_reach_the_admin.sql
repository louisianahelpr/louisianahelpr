-- Fix queue 1203, packet Q1-05: DEC-568. A listing held for an admin never reached the admin.
--
-- The automatic check holds a listing (status pending_review) in three places: declutter_record_ai_check flags a live
-- or re-checked listing, declutter_edit_listing / the photo edits hold a big edit until it is checked again and that
-- re-check flags it, and declutter_hold_unchecked_listings holds a listing whose check failed 3 times. Each time the
-- seller hears "Our team will look at it. Buyers can't see it until then." No admin was told: no admin_alert was
-- written, the admin activity bell rings only on a move to live, and the Declutter rail badge counted problems and
-- claims only. If the check endpoint started failing, every new listing would be held quietly and each seller would
-- wait with no end until an admin happened to open Admin > Declutter.
--
-- Fixed with triggers, so every path that holds a listing is covered, today's and any later one:
--   1. declutter_alert_held_listing(item) (new, service_role only): when the listing is held FOR AN ADMIN (status
--      pending_review and the check flagged it, or the check failed 3 times with no result), every admin gets one
--      notice "Declutter listings waiting for you" (admin_alert, link /admin?view=declutter). A seed listing or a test
--      account's listing never raises it. While an admin has an unread one, no new one is added. When the check
--      itself is failing it says so: "Photo checks are failing: ...". A big edit waiting for its re-check (no flag,
--      fewer than 3 failed tries) is not held for an admin and raises nothing.
--   2. Two AFTER triggers call it: on declutter_items when status becomes pending_review, and on
--      declutter_item_private when the flag or the failed-try count changes (a listing already held for its re-check
--      that is then flagged, or whose check fails a 3rd time, never changes status). Each catches its own errors: a
--      notice never fails the seller's edit or the check.
--   3. admin_alert_close_rule + admin_queue_still_pending: the alert closes itself once no real listing is held for an
--      admin (rule 'declutter-held-listings'). Both restated VERBATIM from their newest definitions
--      (20261031152136, 20261115185124), the added lines marked "CHANGED 20261203191654".
-- The rail badge counts the listings on the card (src/components/admin/adminRailBadges.ts).
-- Replay-safe: CREATE OR REPLACE and DROP TRIGGER IF EXISTS throughout. No money moves; no member can call anything new.
-- Proof: src/test/pglite/fixQueueQ105Held.pglite.mjs. Guard: src/test/fixQueue1203/q1-05.test.tsx (DEC-568).

-- 1. The notice.
CREATE OR REPLACE FUNCTION public.declutter_alert_held_listing(p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
  v_failing integer := 0;
  v_titles text[] := ARRAY[]::text[];
  v_list text;
  v_count text;
  r record;
BEGIN
  -- Only a real listing held for an admin: flagged, or its check failed 3 times with no result.
  IF NOT EXISTS (
    SELECT 1 FROM public.declutter_items i
      JOIN public.declutter_item_private pv ON pv.item_id = i.id
     WHERE i.id = p_item_id
       AND i.status = 'pending_review'
       AND (pv.ai_flag_reason IS NOT NULL OR (pv.ai_checked_at IS NULL AND pv.ai_check_attempts >= 3))
       AND NOT coalesce(i.is_seed, false)
       AND NOT public.is_test_subject(i.seller_id)) THEN
    RETURN;
  END IF;
  FOR r IN
    SELECT i.title, pv.ai_flag_reason AS flag
      FROM public.declutter_items i
      JOIN public.declutter_item_private pv ON pv.item_id = i.id
     WHERE i.status = 'pending_review'
       AND (pv.ai_flag_reason IS NOT NULL OR (pv.ai_checked_at IS NULL AND pv.ai_check_attempts >= 3))
       AND NOT coalesce(i.is_seed, false)
       AND NOT public.is_test_subject(i.seller_id)
     ORDER BY i.updated_at DESC, i.id
  LOOP
    v_n := v_n + 1;
    IF r.flag IS NULL OR r.flag = 'The automatic check didn''t finish.' THEN
      v_failing := v_failing + 1;
    END IF;
    IF cardinality(v_titles) < 3 THEN
      v_titles := v_titles || format('"%s"', left(coalesce(r.title, 'Untitled'), 60));
    END IF;
  END LOOP;
  v_list := array_to_string(v_titles, ', ') || CASE WHEN v_n > cardinality(v_titles) THEN ' and more' ELSE '' END;
  v_count := v_n || CASE WHEN v_n = 1 THEN ' listing is' ELSE ' listings are' END;
  INSERT INTO public.notifications (user_id, title, message, type, link)
  SELECT ur.user_id,
         'Declutter listings waiting for you',
         left(CASE WHEN v_failing > 0
                THEN format('Photo checks are failing: %s held with no finished check. Look at the declutter-check-sweep cron runs and the declutter-ai-draft logs. In all, %s waiting for you in Admin > Declutter: %s.',
                            v_failing || CASE WHEN v_failing = 1 THEN ' listing is' ELSE ' listings are' END, v_count, v_list)
                ELSE format('%s waiting for you in Admin > Declutter: %s. Buyers can''t see a held listing until you approve it or turn it down.',
                            v_count, v_list)
              END, 1000),
         'admin_alert',
         '/admin?view=declutter'
    FROM public.user_roles ur
   WHERE ur.role = 'admin'
     -- One open notice at a time: an admin who has not read the last one gets no new one for each listing held.
     AND NOT EXISTS (SELECT 1 FROM public.notifications n
                      WHERE n.user_id = ur.user_id
                        AND n.type = 'admin_alert'
                        AND n.title = 'Declutter listings waiting for you'
                        AND n.read = false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_alert_held_listing(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_alert_held_listing(uuid) TO service_role;

-- 2. The triggers. Each catches its own errors (a notice never fails the seller's edit or the check).
CREATE OR REPLACE FUNCTION public.declutter_held_listing_alert_on_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status = 'pending_review' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM public.declutter_alert_held_listing(NEW.id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'declutter_held_listing_alert_on_item: %', SQLERRM;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_held_listing_alert_on_item() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_held_listing_alert ON public.declutter_items;
CREATE TRIGGER trg_declutter_held_listing_alert
  AFTER INSERT OR UPDATE OF status ON public.declutter_items
  FOR EACH ROW EXECUTE FUNCTION public.declutter_held_listing_alert_on_item();

CREATE OR REPLACE FUNCTION public.declutter_held_listing_alert_on_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.ai_flag_reason IS DISTINCT FROM OLD.ai_flag_reason OR NEW.ai_check_attempts IS DISTINCT FROM OLD.ai_check_attempts THEN
    PERFORM public.declutter_alert_held_listing(NEW.item_id);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'declutter_held_listing_alert_on_check: %', SQLERRM;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_held_listing_alert_on_check() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_declutter_held_listing_alert_on_check ON public.declutter_item_private;
CREATE TRIGGER trg_declutter_held_listing_alert_on_check
  AFTER UPDATE OF ai_flag_reason, ai_check_attempts ON public.declutter_item_private
  FOR EACH ROW EXECUTE FUNCTION public.declutter_held_listing_alert_on_check();

-- 3a. admin_alert_close_rule, restated VERBATIM from 20261031152136_new_member_daily_summary.sql; one row added.
CREATE OR REPLACE FUNCTION public.admin_alert_close_rule(p_title text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT r.rule
    FROM (VALUES
      ('ban review needed',                         'ban-review'),
      ('identity verification needs review',        'idv-review'),
      ('user flagged',                              'reported-user'),
      ('dispute escalated',                         'dispute-open'),
      ('escalated dispute overdue',                 'dispute-open'),
      ('dispute stuck — escrow cannot auto-settle', 'dispute-open'),
      ('dispute split did not settle',              'dispute-unsettled'),
      ('job stalled — nobody marked it done',       'stalled-job'),
      ('stuck payment — webhook may be failing',    'stuck-payment'),
      ('payout blocked — ',                          'money-held'),
      ('scheduled payout failed',                   'money-held'),
      ('transfer failed',                           'money-held'),
      ('arrival not confirmed in ',                 'arrival-unconfirmed'),
      ('arrival near a wrong pin not confirmed',    'arrival-unconfirmed'),
      ('auto-restricted (',                         'restriction-review'),
      ('repeat offender: ',                         'repeat-offender'),
      ('low rating alert',                          'low-rating'),
      -- 20261031152136: one daily summary replaces the one-by-one notice.
      ('new member summary',                        'notice'),
      ('dispute auto-resolved',                     'notice'),
      -- Q1324: an account banned on a card / bank match waits for an admin.
      ('ban settlement review',                     'ban-settlement-review'),
      -- Rentals slice 3: a landlord's ownership proof waits for an admin.
      ('ownership proof waits for review',          'rentals-ownership-review'),
      -- Landlord ID (20261019051407): a landlord's photo ID waits for an admin.
      ('landlord id waits for review',              'rentals-landlord-id-review'),
      -- 20261023143240: a job whose poster did not approve in time waits for Helpr support.
      ('job waiting on approval',                   'approval-escalation'),
      -- 20261030221720: a support ticket waits for an answer.
      ('new support message',                       'support-ticket'),
      -- CHANGED 20261203191654 (DEC-568): a Declutter listing held for an admin.
      ('declutter listings waiting for you',        'declutter-held-listings')
    ) AS r(prefix, rule)
   WHERE public.ops_alert_normalise(p_title) LIKE r.prefix || '%'
   LIMIT 1
$function$;
REVOKE ALL ON FUNCTION public.admin_alert_close_rule(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_alert_close_rule(text) TO service_role;
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_read_only_user') THEN
    GRANT EXECUTE ON FUNCTION public.admin_alert_close_rule(text) TO supabase_read_only_user;
  END IF;
END
$grant$;

-- 3b. admin_queue_still_pending, restated VERBATIM from 20261115185124_stalled_queue_drops_finished_jobs.sql; one branch added.
CREATE OR REPLACE FUNCTION public.admin_queue_still_pending(p_rule text, p_ref jsonb, p_since timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := (p_ref ->> 'user_id')::uuid;
  v_job  uuid := (p_ref ->> 'job_id')::uuid;
BEGIN
  IF p_rule = 'ban-review' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.user_violations v
       WHERE v.action_taken = 'pending_ban_review'
         AND (v.user_id = v_user
              OR NOT EXISTS (SELECT 1 FROM public.profiles p
                              WHERE p.user_id = v.user_id AND p.is_seed IS TRUE)));

  ELSIF p_rule = 'idv-review' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.idv_status = 'manual_review'
         AND (p.user_id = v_user OR p.is_seed IS NOT TRUE))
      OR EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.user_id = v_user
         AND p.idv_status = 'failed'
         AND NOT EXISTS (SELECT 1 FROM public.admin_audit_log a
                          WHERE a.target_id = v_user::text
                            AND a.action IN ('manual_verify_user', 'idv_reject', 'request_id_reupload')
                            AND a.created_at > p_since));

  ELSIF p_rule = 'reported-user' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.reports r
       CROSS JOIN LATERAL (
         SELECT CASE WHEN r.reported_type = 'user' THEN r.reported_id
                     ELSE (SELECT a.helper_id FROM public.applications a WHERE a.id = r.reported_id) END AS subject) s
       WHERE r.status IN ('pending', 'new', 'investigating')
         AND r.reported_type IN ('user', 'application')
         AND s.subject IS NOT NULL
         AND (s.subject = v_user
              OR NOT EXISTS (SELECT 1 FROM public.profiles p
                              WHERE p.user_id = s.subject AND p.is_seed IS TRUE)));

  ELSIF p_rule = 'dispute-open' THEN
    -- The whole /admin?view=disputes queue (AdminDisputes.tsx): a job still
    -- 'disputed', or a decided dispute whose settlement has not executed
    -- ("Dispute stuck" is also sent for split_pending, a decided split).
    RETURN EXISTS (
      SELECT 1 FROM public.jobs j
       WHERE j.status = 'disputed'
         AND (j.id = v_job OR j.is_seed IS NOT TRUE))
      OR public.admin_queue_still_pending('dispute-unsettled', p_ref, p_since);

  ELSIF p_rule = 'dispute-unsettled' THEN
    -- AdminDisputes' unsettled read: decided, execution NULL or not 'executed'.
    RETURN EXISTS (
      SELECT 1 FROM public.disputes d
        LEFT JOIN public.jobs j ON j.id = d.job_id
       WHERE d.status = 'decided'
         AND coalesce(d.execution_status, '') <> 'executed'
         AND (d.job_id = v_job OR j.is_seed IS NOT TRUE));

  ELSIF p_rule = 'stalled-job' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.job_completion_nudges n
        LEFT JOIN public.jobs j ON j.id = n.job_id
       WHERE n.escalated_at IS NOT NULL
         AND n.resolved_at IS NULL
         -- CHANGED 20261115185124 (Q2789): only while the job is STILL in the trap, the sweep's own predicate
         -- (completionStalled, supabase/functions/_shared/stalledCompletion.ts): in progress and neither side's
         -- done stamp on. A job the two sides finished themselves, or one that left in_progress any other way
         -- (cancelled, disputed: its own queue), no longer waits on an admin here.
         AND j.status::text = 'in_progress'
         AND j.helper_completed_at IS NULL
         AND j.poster_completed_at IS NULL
         AND (n.job_id = v_job OR j.is_seed IS NOT TRUE));

  -- 20261023143240: open while the job's approval escalation is open AND the job still waits on an approval
  -- (live, escrow held, no poster stamp); closes once an admin resolves it or the poster approves.
  ELSIF p_rule = 'approval-escalation' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.job_approval_escalations e
        JOIN public.jobs j ON j.id = e.job_id
       WHERE e.resolved_at IS NULL
         AND j.status::text IN ('in_progress', 'revision_requested', 'accepted')
         AND j.payment_status::text = 'escrow'
         AND j.poster_completed_at IS NULL
         AND (e.job_id = v_job OR j.is_seed IS NOT TRUE));

  -- 20261030221720: open while any real ticket is pending, the queue the Support tab's Pending filter shows; closes once
  -- every one is resolved. A guest has no account, so a nil reporter keeps it open; a seed or test reporter never does.
  ELSIF p_rule = 'support-ticket' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.reports r
        LEFT JOIN public.profiles p ON p.user_id = r.reporter_id
       WHERE r.reported_type = 'support'
         AND r.status = 'pending'
         AND p.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(r.reporter_id));

  -- Q1324 (20261006030849): still pending while any ban settlement review is
  -- open; closes once every review is confirmed or lifted.
  ELSIF p_rule = 'ban-settlement-review' THEN
    RETURN EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.review_state = 'open');

  -- Rentals slice 3: open while any property's ownership proof waits.
  ELSIF p_rule = 'rentals-ownership-review' THEN
    -- Test (seed) owners never hold a real alert open (as idv-review and the job
    -- rules); a LEFT JOIN, so an owner with no profile row keeps it open.
    RETURN EXISTS (SELECT 1 FROM public.rental_properties rp
                     LEFT JOIN public.profiles p ON p.user_id = rp.owner_id
                    WHERE rp.ownership_status = 'pending_review' AND p.is_seed IS NOT TRUE);

  -- Landlord ID (20261019051407): open while any landlord's ID photo waits;
  -- test (seed) landlords never hold a real alert open, as the rule above.
  ELSIF p_rule = 'rentals-landlord-id-review' THEN
    RETURN EXISTS (SELECT 1 FROM public.landlord_id_reviews lr
                     LEFT JOIN public.profiles p ON p.user_id = lr.user_id
                    WHERE lr.status = 'pending_review' AND p.is_seed IS NOT TRUE);

  -- CHANGED 20261203191654 (DEC-568): open while any real listing is held for an admin (flagged, or its check failed
  -- 3 times with no result); a seed listing or a test account's never holds it open.
  ELSIF p_rule = 'declutter-held-listings' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.declutter_items i
        JOIN public.declutter_item_private pv ON pv.item_id = i.id
       WHERE i.status = 'pending_review'
         AND (pv.ai_flag_reason IS NOT NULL OR (pv.ai_checked_at IS NULL AND pv.ai_check_attempts >= 3))
         AND NOT coalesce(i.is_seed, false)
         AND NOT public.is_test_subject(i.seller_id));

  ELSIF p_rule = 'stuck-payment' THEN
    RETURN public.ops_alert_condition('detect_stuck_payments', '{}'::jsonb, p_since, false);

  -- Q355 part 2 (20260926035647): the posts that name no queue. Each asks
  -- about every subject the item was raised for (admin_alert_subjects).
  ELSIF p_rule = 'notice' THEN
    -- Informational: nothing to act on.
    RETURN false;

  ELSIF p_rule IN ('money-held', 'arrival-unconfirmed') THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
                    WHERE s.job_id IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
        JOIN public.jobs j ON j.id = s.job_id
       WHERE j.is_seed IS NOT TRUE
         AND CASE p_rule
               WHEN 'money-held' THEN
                 j.payment_status IN ('escrow', 'payout_pending')
                 -- a group job released before every roster member was paid
                 OR (j.is_group_job IS TRUE AND j.payment_status = 'released'
                     AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                                  WHERE g.job_id = j.id AND g.helper_id IS NOT NULL
                                    AND NOT EXISTS (SELECT 1 FROM public.payout_transfers pt
                                                     WHERE pt.job_id = j.id AND pt.helper_id = g.helper_id
                                                       AND pt.status IN ('pending', 'paid'))))
               ELSE j.status IN ('accepted', 'in_progress')
                    AND j.helper_arrived_at IS NOT NULL
                    AND j.poster_confirmed_arrival_at IS NULL
             END);

  ELSIF p_rule IN ('restriction-review', 'repeat-offender', 'low-rating') THEN
    IF NOT EXISTS (SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
                    WHERE s.user_id IS NOT NULL) THEN
      RETURN NULL;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.admin_alert_subjects(p_rule, p_ref, p_since) s
        JOIN public.profiles p ON p.user_id = s.user_id
       WHERE p.is_seed IS NOT TRUE
         -- a moderation DECISION on the person after the alert is the review
         AND NOT EXISTS (SELECT 1 FROM public.admin_audit_log a
                          WHERE a.target_id = s.user_id::text
                            AND a.action IN ('set_ban_status', 'ban_user', 'unban_user', 'reverse_auto_ban',
                                             'reverse_violation', 'restrict_applications', 'formal_warning',
                                             'final_warning', 'auto_suspend_3_strikes', 'confirm_message_ban',
                                             'dismiss_message_ban_review')
                            AND a.created_at > s.alerted_at)
         AND CASE p_rule
               WHEN 'restriction-review' THEN
                 p.ban_status = 'temp_banned'
                 AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())
               WHEN 'repeat-offender' THEN
                 coalesce(p.ban_status, '') NOT IN ('banned', 'permanently_banned')
               ELSE EXISTS (SELECT 1 FROM public.user_violations v
                             WHERE v.user_id = s.user_id AND v.violation_type = 'low_ratings')
             END);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_queue_still_pending(text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_queue_still_pending(text, jsonb, timestamptz) TO service_role;
