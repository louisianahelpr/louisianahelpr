-- Fix queue 12-03, packet Q4-98 (Declutter notices, texts and badges).
--
-- DEC-456: the Declutter checkout reminders never went out as texts. declutter_deadline_sweep writes 'Check out within
-- 24 hours' / '2 hours left to check out' through declutter_notify_strict(..., 'payment', ...), and declutter_notice_type
-- files both as 'declutter_sales'. The SMS trigger's WHEN list had no 'declutter_sales', and sms_kind_for matched only
-- 'payment'. So a buyer who turned texts on was never texted before losing the item. Now the trigger takes
-- 'declutter_sales' rows and sms_kind_for files the four checkout / free-pickup reminder titles as needs_you. Every
-- other 'declutter_sales' title still maps to NULL, so nothing else is texted. A reminder whose cart was paid or ended
-- while the text waited is dropped at claim time as 'step_done' (no in-cart line still running for that buyer).
--
-- DEC-457 (the link half): every Declutter needs-you text linked to bare /declutter (Browse). sms_claim_due now returns
-- '/declutter?tab=selling' or '/declutter?tab=buying' when the notice's link opens that tab (or its older view=selling /
-- view=cart name); smsPolicy.smsLinkPath accepts only those fixed paths. No notice link text ever reaches a text.
-- The consent sentence and the YES text are unchanged (owner call, Twilio-reviewed wording).
--
-- Restated VERBATIM from the newest definitions, plus only the lines marked "CHANGED (Q4-98 ...)":
--   sms_kind_for                    20261209214119_q4_61_running_late_reaches_the_poster.sql
--   sms_claim_due                   20261209214118_q4_61_texts_follow_job_reminder_switches.sql
--   notifications_fan_out_to_sms    20261206172242_shops_accept_reminder_texts.sql (trigger), plus 'declutter_sales'
-- MONEY: none. REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS; grants restated (service_role only).
-- Proof: src/test/pglite/fixQueueQ498Sms.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.sms_kind_for(p_type text, p_title text, p_job_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Nearby / matching jobs are never texted (owner 2026-10-23). First, so nothing below can catch one.
    WHEN p_type = 'job_match' THEN NULL
    WHEN p_type = 'message' THEN 'message'
    -- Needs-you deadline reminders (owner 11-01 12:19 PM; 20261102002011): a step the member must take before a
    -- deadline. Jobs: approve the finished work (sweep_release_last_chance). Declutter: check out (the 24 h and 2 h
    -- checkout reminders), hand over (the 1-hour pickup reminder), answer an offer or a refund step
    -- (sweep_needs_you_reminders). Ahead of every catch-all.
    WHEN p_type IN ('warning', 'work_status') AND p_title = 'Please review the work' THEN 'needs_you'
    -- CHANGED (Q4-98 DEC-456): declutter_notify_strict files the checkout reminders as 'declutter_sales'
    -- (declutter_notice_type), so 'payment' alone never matched one. The free-claim pickup reminders are the same step.
    WHEN p_type IN ('payment', 'declutter_sales') AND p_title IN ('Check out within 24 hours', '2 hours left to check out',
                                                                  'Choose a pickup within 24 hours', '2 hours left to choose a pickup') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND (p_title IN ('Porch pickup in 1 hour', 'Pickup in 1 hour')
                                           OR p_title LIKE 'Porch pickup at %' OR p_title LIKE 'Pickup at %') THEN 'needs_you'
    WHEN p_type = 'declutter_offers' AND p_title IN ('Answer the offer', 'Offer closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Answer the refund request', 'Refund request closes soon',
                                                      'Answer the refund offer', 'Refund offer closes soon') THEN 'needs_you'
    -- CHANGED (DEC-242, fix queue 12-03 Q4-46): the return and no-show answer reminders sweep_needs_you_reminders sends.
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Bring the item back', 'Send your return address', 'Pick up the return',
                                                      'Confirm the return', 'Return closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND p_title IN ('Answer the no-show report', 'No-show answer due soon') THEN 'needs_you'
    -- S016 (Shops audit 11-12): the shop's answer to a waiting order (sweep_needs_you_reminders). Ahead of the job offer
    -- row, which shares the 'new_offers' type.
    -- CHANGED (SHO-474): the sweep's '/shops/dashboard' link makes declutter_notice_type store the row as 'shops_orders',
    -- so that is the type this line sees; 'new_offers' stays for any row written under the old type.
    WHEN p_type IN ('new_offers', 'shops_orders') AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you'
    -- A job offer has an answer deadline (direct offer, or the hire offer).
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer', '📋 New job offer!') THEN 'job_offer'
    WHEN p_type = 'info' AND p_title = '📋 New job offer!' THEN 'job_offer'
    WHEN p_type = 'application' AND p_title = 'New application' THEN 'application'
    WHEN p_type = 'job_update' AND p_title = 'Starting soon' THEN 'starting_soon'
    -- Q2483: the 2-hour and head-out start reminders are as time-critical as Starting soon.
    WHEN p_type = 'job_update' AND p_title IN ('Your job starts in 2 hours', 'Time to head out') THEN 'starting_soon'
    -- CHANGED 20261209214119 (JOB-610): the Helpr's "Running late" is as time-critical as Starting soon (urgent: never
    -- held for the house quiet hours, never coalesced with message texts).
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'starting_soon'
    WHEN p_type = 'job_updates' AND p_title = 'New date or time requested' THEN 'reschedule'
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'
    WHEN p_type IN ('payment', 'warning', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN 'job_cancelled'
    WHEN p_type IN ('warning', 'job_updates') AND p_title = 'Your Helpr cancelled' THEN 'job_cancelled'
    WHEN p_type = 'job_updates' AND p_title = 'Job auto-cancelled' THEN 'job_cancelled'
    WHEN p_type = 'warning' AND p_title IN ('Your payout didn''t go through', 'Payout account needs attention',
                                            'Payment failed', 'Your bank payment failed', 'Job payment failed')
      THEN 'money_problem'
    WHEN p_type = 'payment' AND p_title = 'A refund didn''t go through' THEN 'money_problem'
    WHEN p_type = 'financial_alerts' AND p_title IN ('Payout account required', 'We couldn''t send your payout') THEN 'money_problem'
    -- Back-out reminders moved from 'warning' to 'job_updates' and are still never texted: ahead of the catch-all.
    WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired', 'Your Helpr didn''t confirm',
                                                'Your Helpr hasn''t confirmed yet', 'A Helpr on your crew hasn''t confirmed yet',
                                                'A crew Helpr hasn''t confirmed yet')
      THEN NULL
    -- Other updates on the member's own job.
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'expired') AND p_job_id IS NOT NULL THEN 'job_update'
    WHEN p_type IN ('info', 'success') AND p_job_id IS NOT NULL THEN 'job_update'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_kind_for(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_kind_for(text, text, uuid) TO service_role;

-- The SMS fan-out trigger, restated from 20261206172242 plus 'declutter_sales' (CHANGED (Q4-98 DEC-456)).
DROP TRIGGER IF EXISTS notifications_fan_out_to_sms ON public.notifications;
CREATE TRIGGER notifications_fan_out_to_sms
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type IN ('message', 'job_match', 'new_offers', 'job_updates', 'job_update', 'work_status',
                     'expired', 'info', 'success', 'application', 'warning', 'payment', 'financial_alerts',
                     'declutter_offers', 'declutter_refunds', 'declutter_pickups', 'shops_orders', 'declutter_sales'))
  EXECUTE FUNCTION public.sms_fan_out_on_notification();

CREATE OR REPLACE FUNCTION public.sms_claim_due(p_limit integer, p_provider_ready boolean, p_now timestamptz DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r public.sms_messages;
  n public.notifications;
  c public.sms_consent;
  prefs public.notification_preferences;
  v_reason text;
  v_pref_col text;
  v_pref boolean;
  v_urgent boolean;
  v_release timestamptz;
  v_first boolean;
  v_step text;
  -- p_now: the clock the decisions read (NULL = now()). The edge function never
  -- passes it; the PGlite proof does, to test night and day deterministically.
  v_now timestamptz := COALESCE(p_now, now());
  v_rem_kind text;
  v_rem_always boolean;
  v_rem_col text;
BEGIN
  FOR r IN
    SELECT * FROM public.sms_messages
     WHERE status = 'pending' AND due_at <= v_now
     ORDER BY due_at
     LIMIT least(greatest(COALESCE(p_limit, 25), 1), 100)
     FOR UPDATE SKIP LOCKED
  LOOP
    v_reason := NULL;
    SELECT * INTO n FROM public.notifications WHERE id = r.notification_id;
    SELECT * INTO c FROM public.sms_consent WHERE user_id = r.user_id;
    SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = r.user_id;
    v_urgent := r.kind IN ('job_offer', 'starting_soon');

    IF n.id IS NULL THEN
      v_reason := 'notification_missing';
    ELSIF n.read IS TRUE THEN
      -- Seen in the app within the delay: the text would only repeat it.
      v_reason := 'seen_in_app';
    ELSIF c.user_id IS NULL OR NOT c.sms_opt_in THEN
      v_reason := 'no_consent';
    ELSIF EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = r.user_id AND p.is_seed IS TRUE)
       OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = r.user_id) THEN
      v_reason := 'suppressed_seed';
    ELSIF EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = r.user_id
                     AND p.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                     -- the same lapsed-suspension rule as is_caller_banned()
                     AND (p.ban_status <> 'temp_banned' OR p.auto_suspended_until IS NULL OR p.auto_suspended_until > v_now)) THEN
      v_reason := 'account_restricted';
    ELSIF NOT public.feature_enabled_for_user('sms_alerts', r.user_id) THEN
      v_reason := 'switch_off';
    ELSIF p_provider_ready IS NOT TRUE THEN
      v_reason := 'twilio_not_configured';
    ELSIF r.kind = 'job_match' AND c.job_match_texts IS NOT TRUE THEN
      v_reason := 'job_match_texts_off';
    END IF;

    IF v_reason IS NULL THEN
      -- CHANGED 20261209214118 (JOB-609): a job reminder follows the same order as the push
      -- (fan_out_push_on_notification): an "Always on" reminder skips the category switch, and a switchable one
      -- follows its own Job reminders switch. Anything else follows its category, as before.
      v_rem_kind := NULL; v_rem_always := NULL; v_rem_col := NULL;
      SELECT k.kind, k.always_on, k.pref_column INTO v_rem_kind, v_rem_always, v_rem_col
        FROM public.job_reminder_kind(n.type, n.title, n.message) k;
      IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN
        NULL;
      ELSIF v_rem_kind IS NOT NULL AND v_rem_col IS NOT NULL THEN
        IF prefs.user_id IS NOT NULL THEN
          EXECUTE format('SELECT ($1).%I', v_rem_col) INTO v_pref USING prefs;
          IF v_pref IS NOT TRUE THEN
            v_reason := 'pref_off';
          END IF;
        END IF;
      ELSE
        -- The member's own category toggle (the push toggles in Notification
        -- settings): a category they muted is not texted either.
        SELECT pref_column INTO v_pref_col FROM public.notification_type_pref_map WHERE type = n.type;
        IF v_pref_col IS NOT NULL AND prefs.user_id IS NOT NULL THEN
          EXECUTE format('SELECT ($1).%I', v_pref_col) INTO v_pref USING prefs;
          IF v_pref IS NOT TRUE THEN
            v_reason := 'pref_off';
          END IF;
        END IF;
      END IF;
    END IF;

    IF v_reason IS NULL AND (
         (r.kind = 'job_match' AND n.created_at < v_now - interval '12 hours')
      OR (r.kind = 'starting_soon' AND n.created_at < v_now - interval '45 minutes')
      -- A needs-you deadline reminder (20261102002011) is only worth a text near its own time: one deferred past
      -- quiet hours, or held longer, is dropped (the deadline may have passed or the step been done meanwhile).
      OR (r.kind = 'needs_you' AND n.created_at < v_now - interval '1 hour')
      OR (n.created_at < v_now - interval '36 hours')) THEN
      v_reason := 'stale';
    END IF;

    -- A needs-you text whose step is already DONE is dropped (20261102034632): the member answered the offer or the
    -- refund step in the minutes the text waited (3 for the app to be read first, or a quiet-hours deferral).
    -- The reminder's claim row (needs_you_reminder_sends, written in the notice's own transaction) names the step,
    -- the item and the deadline it was about; the notice's title says the step and the rung. Dropped only when every
    -- matching claim's step is no longer waiting on this member at that deadline; no match leaves the text alone.
    -- CHANGED (SHO-474): a shop's order reminder is stored as 'shops_orders' (its /shops link), so its step is read too.
    -- CHANGED (DEC-242): the no-show answer reminder is a 'declutter_pickups' notice.
    IF v_reason IS NULL AND r.kind = 'needs_you' AND n.type IN ('declutter_offers', 'declutter_refunds', 'new_offers', 'shops_orders', 'declutter_pickups') THEN
      v_step := CASE n.title
        WHEN 'Answer the offer' THEN 'offer' WHEN 'Offer closes soon' THEN 'offer'
        WHEN 'Answer the refund request' THEN 'refund_answer' WHEN 'Refund request closes soon' THEN 'refund_answer'
        WHEN 'Answer the refund offer' THEN 'refund_offer' WHEN 'Refund offer closes soon' THEN 'refund_offer'
        -- S016: the shop's answer to a waiting order.
        WHEN 'Answer the new order' THEN 'shop_order' WHEN 'Order drops soon' THEN 'shop_order'
        -- CHANGED (DEC-242): the item coming back, and the seller's answer to a no-show report.
        WHEN 'Bring the item back' THEN 'refund_return' WHEN 'Send your return address' THEN 'refund_return'
        WHEN 'Pick up the return' THEN 'refund_return' WHEN 'Confirm the return' THEN 'refund_return'
        WHEN 'Return closes soon' THEN 'refund_return'
        WHEN 'Answer the no-show report' THEN 'no_show_answer' WHEN 'No-show answer due soon' THEN 'no_show_answer' END;
      IF v_step IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                      WHERE s.user_id = r.user_id AND s.step = v_step
                        AND s.rung = CASE WHEN n.title LIKE '% soon' THEN 2 ELSE 1 END -- CHANGED (DEC-242): every rung-2 title ends "soon"
                        AND s.sent_at BETWEEN n.created_at - interval '10 minutes' AND n.created_at + interval '10 minutes')
         AND NOT EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                          WHERE s.user_id = r.user_id AND s.step = v_step
                            AND s.rung = CASE WHEN n.title LIKE '% soon' THEN 2 ELSE 1 END -- CHANGED (DEC-242): every rung-2 title ends "soon"
                            AND s.sent_at BETWEEN n.created_at - interval '10 minutes' AND n.created_at + interval '10 minutes'
                            AND s.deadline > v_now
                            AND CASE s.step
                              WHEN 'offer' THEN EXISTS (
                                SELECT 1 FROM public.declutter_offers o
                                 WHERE o.id = s.ref_id AND o.status = 'open' AND o.respond_by = s.deadline
                                   AND (CASE WHEN o.awaiting = 'seller' THEN o.seller_id ELSE o.buyer_id END) = s.user_id)
                              -- S016: still waiting on the shop's answer at that deadline.
                              WHEN 'shop_order' THEN EXISTS (
                                SELECT 1 FROM public.shop_orders so
                                 WHERE so.id = s.ref_id AND so.status = 'held' AND so.accept_by = s.deadline
                                   AND so.seller_id = s.user_id)
                              WHEN 'refund_answer' THEN EXISTS (
                                SELECT 1 FROM public.declutter_refund_requests q
                                 WHERE q.id = s.ref_id AND q.status = 'open' AND q.answer_by = s.deadline)
                              WHEN 'refund_offer' THEN EXISTS ( -- CHANGED (DEC-242): was the ELSE
                                SELECT 1 FROM public.declutter_refund_requests q
                                 WHERE q.id = s.ref_id AND q.status = 'offered' AND q.offer_answer_by = s.deadline)
                              -- CHANGED (DEC-242): still no answer to the no-show report at that deadline.
                              WHEN 'no_show_answer' THEN EXISTS (
                                SELECT 1 FROM public.declutter_orders d
                                  JOIN public.declutter_handovers h ON h.order_id = d.id
                                 WHERE d.id = s.ref_id AND d.status = 'paid' AND d.seller_id = s.user_id
                                   AND h.no_show_answer_by = s.deadline
                                   AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = d.id AND p.status = 'open'))
                              -- CHANGED (DEC-242): the return still waits on this member at that backstop (the sweep's rule).
                              WHEN 'refund_return' THEN EXISTS (
                                SELECT 1 FROM public.declutter_refund_requests q
                                  JOIN public.declutter_orders d ON d.id = q.order_id
                                 WHERE q.id = s.ref_id AND q.status = 'returning' AND q.returned_at IS NULL
                                   AND public.declutter_return_backstop_at(q) = s.deadline
                                   AND s.user_id = CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                                                          OR (q.return_way = 'collect' AND q.return_address IS NULL)
                                                        THEN d.buyer_id ELSE d.seller_id END)
                              ELSE false
                            END) THEN
        v_reason := 'step_done';
      END IF;
    END IF;

    -- CHANGED (Q4-98 DEC-456): a checkout (or free pickup) reminder whose cart was paid, claimed or ended while the text
    -- waited is dropped too: the member has no line left in the cart whose time is still running.
    IF v_reason IS NULL AND r.kind = 'needs_you' AND n.type IN ('payment', 'declutter_sales')
       AND n.title IN ('Check out within 24 hours', '2 hours left to check out',
                       'Choose a pickup within 24 hours', '2 hours left to choose a pickup')
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items ci
                        WHERE ci.buyer_id = r.user_id AND ci.status = 'in_cart' AND ci.checkout_by > v_now) THEN
      v_reason := 'step_done';
    END IF;

    IF v_reason IS NULL THEN
      -- Quiet hours DEFER (never drop): the house window for non-urgent
      -- kinds, then the member's own window for every kind.
      v_release := v_now;
      IF NOT v_urgent THEN
        v_release := public.sms_quiet_release(v_release, '21:00'::time, '08:00'::time);
      END IF;
      v_release := public.sms_quiet_release(v_release, prefs.quiet_start, prefs.quiet_end);
      IF v_release > v_now THEN
        UPDATE public.sms_messages SET due_at = v_release, reason = 'quiet_hours' WHERE id = r.id;
        CONTINUE;
      END IF;
    END IF;

    IF v_reason IS NULL THEN
      IF NOT v_urgent AND r.kind <> 'money_problem' AND (SELECT count(*) FROM public.sms_messages m
           WHERE m.user_id = r.user_id AND m.status IN ('queued', 'sent')
             AND m.created_at > v_now - interval '24 hours') >= 10 THEN
        v_reason := 'cap_daily_total';
      ELSIF r.kind = 'job_match' AND (
              (SELECT count(*) FROM public.sms_messages m
                WHERE m.user_id = r.user_id AND m.kind = 'job_match'
                  AND m.status IN ('queued', 'sent') AND m.sent_at > v_now - interval '1 hour') >= 1
           OR (SELECT count(*) FROM public.sms_messages m
                WHERE m.user_id = r.user_id AND m.kind = 'job_match'
                  AND m.status IN ('queued', 'sent') AND COALESCE(m.sent_at, m.created_at) > v_now - interval '24 hours') >= 3) THEN
        v_reason := 'cap_job_matches';
      ELSIF r.kind = 'message' AND EXISTS (
              SELECT 1 FROM public.sms_messages m
               WHERE m.user_id = r.user_id AND m.kind = 'message' AND m.id <> r.id
                 AND m.status IN ('queued', 'sent') AND COALESCE(m.sent_at, m.created_at) > v_now - interval '10 minutes') THEN
        v_reason := 'coalesced_messages';
      END IF;
    END IF;

    IF v_reason IS NOT NULL THEN
      UPDATE public.sms_messages SET status = 'skipped', reason = v_reason WHERE id = r.id;
      CONTINUE;
    END IF;

    v_first := NOT EXISTS (
      SELECT 1 FROM public.sms_messages m
       WHERE m.user_id = r.user_id AND m.status IN ('queued', 'sent') AND m.kind IS DISTINCT FROM 'confirm'
         AND m.created_at >= COALESCE(c.opted_in_at, '-infinity'::timestamptz));
    UPDATE public.sms_messages SET status = 'queued', reason = NULL WHERE id = r.id;
    RETURN NEXT jsonb_build_object(
      'sms_id', r.id,
      'phone', c.phone_e164,
      'category', r.category,
      'kind', r.kind,
      'job_id', n.job_id,
      -- NEW (SHO-474): the one fixed screen a needs-you text with no job may link to besides Declutter: the shop's
      -- order list. Never the notice's own link text (smsPolicy's privacy rule): only this fixed path, or NULL.
      -- CHANGED (Q4-98 DEC-457): a Declutter needs-you text opens the member's own tab, never bare Browse. Only one of
      -- two fixed paths (the order or offer id is left off: it would push the text past one 160-character segment).
      'link', CASE WHEN r.kind = 'needs_you' AND n.link LIKE '/shops/dashboard%' THEN '/shops/dashboard'
                   WHEN r.kind = 'needs_you' AND n.link ~ '^/declutter\?(tab=selling|view=selling)(&|$)' THEN '/declutter?tab=selling'
                   WHEN r.kind = 'needs_you' AND n.link ~ '^/declutter\?(tab=buying|view=cart)(&|$)' THEN '/declutter?tab=buying' END,
      'first_text', v_first
    );
  END LOOP;
  RETURN;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_claim_due(integer, boolean, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_claim_due(integer, boolean, timestamptz) TO service_role;
