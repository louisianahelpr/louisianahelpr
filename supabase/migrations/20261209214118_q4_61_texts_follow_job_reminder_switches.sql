-- Fix queue 12-03 Q4-61, JOB-609: texts ignored the Job reminders switches.
--
-- sms_claim_due decided a text on the notification's CATEGORY column only (notification_type_pref_map). The push
-- decides first on job_reminder_kind() (fan_out_push_on_notification, 20261030031059): an "Always on" reminder
-- skips the category, and a switchable one follows its own remind_* column. So "Still on for tomorrow?" and
-- "Confirm you'll be there" (always on) were skipped as pref_off when "Changes to my jobs" was off, and a switchable
-- reminder followed the category switch instead of its own. Texts now follow the push's order.
--
-- sms_claim_due restated verbatim from 20261209171447 (its newest definition) except the block marked
-- CHANGED 20261209214118. Grants restated as before. MONEY: none. AUTHZ: none new. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/q461TextsFollowReminderSwitches.pglite.mjs.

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
      'link', CASE WHEN r.kind = 'needs_you' AND n.link LIKE '/shops/dashboard%' THEN '/shops/dashboard' END,
      'first_text', v_first
    );
  END LOOP;
  RETURN;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_claim_due(integer, boolean, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_claim_due(integer, boolean, timestamptz) TO service_role;
