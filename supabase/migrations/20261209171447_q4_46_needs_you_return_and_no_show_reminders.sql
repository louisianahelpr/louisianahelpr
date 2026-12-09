-- Fix queue 1203, packet Q4-46 (Declutter: problems, refunds and returns): DEC-242 and DEC-461.
--
-- DEC-242: the deadlines that carry a strike or money had no reminder. sweep_needs_you_reminders reminded only offers
-- and refund requests 'open' / 'offered'. Now, with the same rungs (about 12 h and 2 h before), quiet hours, 2-a-day
-- cap and test-data skip as the other arms:
--   * 'no_show_answer': the seller with a buyer's no-show report unanswered (paid order, no open problem) before
--     no_show_answer_by, after which declutter_handover_sweep (e) refunds in full and gives a strike;
--   * 'refund_return': an item coming back ('returning') before declutter_return_backstop_at, after which it goes to our
--     team; sent to the buyer while a drop-off has no photo or a collect has no address, else to the seller.
-- DEC-461: the offer and refund reminders never called declutter_notice_ref, so they opened the bare tab and were never
-- retired; a refund reminder took &order= from whatever order an earlier write in the same cron run had set. Now each
-- notice sets its own order (declutter_notice_about) and ref (declutter_notice_ref) just before declutter_notify_strict,
-- clears the order after, and a new trigger retires a refund request's notices when its status or return step moves.
--
-- sweep_needs_you_reminders RESTATED from 20261206193852_shops_order_reminders_before_quiet_hours.sql (newest CREATE);
-- only the lines marked CHANGED (DEC-242 / DEC-461) are new. Shops' arm and its last-call rules are untouched.
-- MONEY: none. AUTHZ: none new (service_role only, grants kept; the trigger function is nobody's to call).
-- REPLAY-SAFE: DROP CONSTRAINT IF EXISTS / CREATE OR REPLACE / DROP TRIGGER IF EXISTS.
-- DEC-242 review: a new AFTER INSERT trigger on declutter_problems retires the order's no-show answer reminders once a
-- problem opens on it (the answer), since the order's own retire trigger fires only on a status change.
-- DEC-242 (texts): the new reminders are needs-you notices like the others, so sms_kind_for texts them and sms_claim_due
-- drops a text whose step was done while it waited. Both RESTATED from 20261206172242_shops_accept_reminder_texts.sql
-- (newest CREATE); only lines marked CHANGED are new. The rung of a title is now read as "ends in soon" (rung 2) instead
-- of "starts with Answer the" (rung 1): the same answer for every existing title, and right for the new ones.
-- Proof: src/test/pglite/fixQueueQ446Reminders.pglite.mjs (NEW_MIGRATION=skip red). Guard: src/test/fixQueue1203/q4-46.test.tsx.

ALTER TABLE public.needs_you_reminder_sends DROP CONSTRAINT IF EXISTS needs_you_reminder_sends_step_check;
ALTER TABLE public.needs_you_reminder_sends ADD CONSTRAINT needs_you_reminder_sends_step_check
  CHECK (step IN ('offer', 'refund_answer', 'refund_offer', 'shop_order', 'no_show_answer', 'refund_return'));

CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_by text;
  v_title text;
  v_body text;
  -- CHANGED (SHO-226): the last half hour before quiet hours (8:20 to 8:50 PM Louisiana time), and when they end.
  v_last_call boolean := (p_now AT TIME ZONE 'America/Chicago')::time >= time '20:20';
  v_night_end timestamptz := (((p_now AT TIME ZONE 'America/Chicago')::date + 1) + time '08:00') AT TIME ZONE 'America/Chicago';
BEGIN
  IF public.needs_you_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  FOR r IN
    -- An open offer: the side it waits on answers by respond_by.
    SELECT 'offer'::text AS step, o.id AS ref_id, o.respond_by AS deadline,
           CASE WHEN o.awaiting = 'seller' THEN o.seller_id ELSE o.buyer_id END AS to_id,
           CASE WHEN o.awaiting = 'seller' THEN o.buyer_id ELSE o.seller_id END AS other_id,
           o.awaiting AS side,
           COALESCE(NULLIF(btrim(i.title), ''), 'your Declutter item') AS what,
           -- CHANGED (DEC-461): the order a notice is about (none for an offer).
           NULL::uuid AS order_id
      FROM public.declutter_offers o
      LEFT JOIN public.declutter_items i ON i.id = o.item_id
     WHERE o.status = 'open' AND o.awaiting IN ('seller', 'buyer')
       AND o.respond_by IS NOT NULL AND o.respond_by > p_now AND o.respond_by <= p_now + interval '12 hours'
       AND COALESCE(o.is_seed, false) = false
    UNION ALL
    -- A refund request waiting on the seller's answer, or a refund offer waiting on the buyer's.
    SELECT CASE WHEN q.status = 'open' THEN 'refund_answer' ELSE 'refund_offer' END,
           q.id,
           CASE WHEN q.status = 'open' THEN q.answer_by ELSE q.offer_answer_by END,
           CASE WHEN q.status = 'open' THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN q.status = 'open' THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN q.status = 'open' THEN 'seller' ELSE 'buyer' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id -- CHANGED (DEC-461)
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND ((q.status = 'open' AND q.answer_by > p_now AND q.answer_by <= p_now + interval '12 hours')
         OR (q.status = 'offered' AND q.offer_answer_by > p_now AND q.offer_answer_by <= p_now + interval '12 hours'))
    UNION ALL
    -- CHANGED (DEC-242): an item coming back on a full refund ('returning') goes to our team at
    -- declutter_return_backstop_at. Before then, the side the return waits on: the buyer while a drop-off has no photo
    -- or a collect has no address, else the seller (the item is at their door, or it is theirs to collect).
    SELECT 'refund_return', q.id, public.declutter_return_backstop_at(q),
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN 'buyer' ELSE 'seller' END
             || ':' || q.return_way,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND q.status = 'returning' AND q.return_way IN ('drop_off', 'collect') AND q.returned_at IS NULL
       AND public.declutter_return_backstop_at(q) > p_now
       AND public.declutter_return_backstop_at(q) <= p_now + interval '12 hours'
    UNION ALL
    -- CHANGED (DEC-242): the buyer said the seller didn't show (or deliver). The seller has until no_show_answer_by to
    -- answer, or declutter_handover_sweep (e) refunds the buyer in full and gives the seller a strike. Answered = an
    -- open problem on the order, as the sweep reads it.
    SELECT 'no_show_answer', d.id, h.no_show_answer_by, d.seller_id, d.buyer_id,
           CASE WHEN d.handover = 'seller_delivery' THEN 'seller:delivery' ELSE 'seller:pickup' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_handovers h
      JOIN public.declutter_orders d ON d.id = h.order_id
     WHERE d.status = 'paid' AND d.is_seed IS NOT TRUE
       AND h.no_show_reported_at IS NOT NULL
       AND h.no_show_answer_by > p_now AND h.no_show_answer_by <= p_now + interval '12 hours'
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = d.id AND p.status = 'open')
    UNION ALL
    -- S016 (Shops audit 11-12): a Shops order waiting on the shop's answer by accept_by (24 h after the hold), or it drops.
    SELECT 'shop_order', so.id, so.accept_by, so.seller_id, so.buyer_id, 'seller',
           COALESCE(NULLIF(btrim(sh.name), ''), 'your shop'),
           NULL::uuid -- CHANGED (DEC-461)
      FROM public.shop_orders so
      JOIN public.shops sh ON sh.id = so.shop_id
     WHERE so.status = 'held' AND so.accept_by IS NOT NULL
       AND so.accept_by > p_now
       -- CHANGED (SHO-226): or, at last call, an order whose remaining rung windows fall overnight.
       AND (so.accept_by <= p_now + interval '12 hours'
            OR (v_last_call AND so.accept_by <= v_night_end + interval '2 hours'))
       AND COALESCE(so.is_seed, false) = false
  LOOP
    CONTINUE WHEN r.to_id IS NULL;
    IF r.deadline <= p_now + interval '2 hours' THEN
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end THEN
      -- CHANGED (SHO-226): its last 2 hours are all overnight, so "Order drops soon" goes now.
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end + interval '30 minutes'
          AND EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                         AND s.deadline = r.deadline AND s.rung >= 1) THEN
      -- CHANGED (SHO-226, review): it drops by 8:30 AM, so the morning would leave minutes (or, by 8:02, no run at
      -- all) for "Order drops soon". Once "Answer the new order" is out, it goes at the next last-call run instead.
      v_rung := 2;
    ELSE
      v_rung := 1;
    END IF;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                           WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                             AND s.deadline = r.deadline AND s.rung >= v_rung);
    -- At most 2 per member per item per Louisiana day (a reset deadline does not buy more).
    CONTINUE WHEN (SELECT count(*) FROM public.needs_you_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                      AND s.sent_at >= v_day_start) >= 2;

    v_by := to_char(r.deadline AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
            || CASE WHEN (r.deadline AT TIME ZONE 'America/Chicago')::date = (p_now AT TIME ZONE 'America/Chicago')::date
                    THEN ' today' ELSE ' tomorrow' END;
    IF r.step = 'offer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the offer' ELSE 'Offer closes soon' END;
      v_body := CASE WHEN r.side = 'seller'
        THEN format('An offer on "%s" is waiting on you. Next: accept, counter or decline by %s, or it expires.', r.what, v_by)
        ELSE format('The seller answered your offer on "%s". Next: accept, counter or decline by %s, or it expires.', r.what, v_by) END;
    ELSIF r.step = 'shop_order' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the new order' ELSE 'Order drops soon' END;
      v_body := format('A new order at %s is waiting on you. Next: accept or decline it by %s, or it drops and the buyer''s hold is released.', r.what, v_by);
    ELSIF r.step = 'refund_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund request' ELSE 'Refund request closes soon' END;
      v_body := format('The buyer asked for a refund on "%s". Next: answer by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_offer' THEN -- CHANGED (DEC-242): was the ELSE; two steps follow it now
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund offer' ELSE 'Refund offer closes soon' END;
      v_body := format('The seller offered part of a refund on "%s". Next: take it or ask our team to decide by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_return' THEN
      -- CHANGED (DEC-242)
      IF r.side = 'buyer:drop_off' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Bring the item back' ELSE 'Return closes soon' END;
        v_body := format('Your refund on "%s" waits on the item going back. Next: drop it off at the seller''s address and take the photo there by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'buyer:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Send your return address' ELSE 'Return closes soon' END;
        v_body := format('The seller is coming to get "%s". Next: send the address they pick it up from by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'seller:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Pick up the return' ELSE 'Return closes soon' END;
        v_body := format('You said you''d pick up "%s" from the buyer. Next: get it and tap I got it back by %s, or our team decides.', r.what, v_by);
      ELSE
        v_title := CASE WHEN v_rung = 1 THEN 'Confirm the return' ELSE 'Return closes soon' END;
        v_body := format('The buyer dropped off "%s" at your address. Next: tap I got it back by %s, or our team decides.', r.what, v_by);
      END IF;
    ELSIF r.step = 'no_show_answer' THEN
      -- CHANGED (DEC-242)
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the no-show report' ELSE 'No-show answer due soon' END;
      v_body := format(CASE WHEN r.side = 'seller:delivery'
          THEN 'The buyer says "%s" wasn''t delivered. Next: answer by %s, or the buyer gets everything back and it counts against you.'
          ELSE 'The buyer says you didn''t show for "%s". Next: answer by %s, or the buyer gets everything back and it counts against you.' END,
        r.what, v_by);
    END IF;

    BEGIN
      INSERT INTO public.needs_you_reminder_sends (user_id, step, ref_id, deadline, rung, sent_at)
      VALUES (r.to_id, r.step, r.ref_id, r.deadline, v_rung, p_now);
      -- CHANGED (DEC-461): each notice opens the thing it is about and is retired once that moves on
      -- (declutter_notice_ref -> declutter_retire_ref_notices). The order is set for THIS notice only, so an earlier
      -- order in the same run never lends its &order= to a later one.
      PERFORM public.declutter_notice_about(r.order_id);
      IF r.step <> 'shop_order' THEN
        PERFORM public.declutter_notice_ref(CASE WHEN r.step = 'no_show_answer' THEN r.order_id ELSE r.ref_id END);
      END IF;
      IF r.step = 'offer' THEN
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_offers', v_title, v_body,
          CASE WHEN r.side = 'seller' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      ELSIF r.step = 'shop_order' THEN
        -- Filed under the shop's Orders switch (declutter_notice_type: a /shops link is a Shops kind).
        PERFORM public.declutter_notify_strict(r.to_id, 'new_offers', v_title, v_body, '/shops/dashboard', r.other_id);
      ELSIF r.step = 'no_show_answer' THEN
        -- CHANGED (DEC-242)
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_pickups', v_title, v_body, '/declutter?tab=selling', r.other_id);
      ELSE
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_refunds', v_title, v_body,
          CASE WHEN r.side LIKE 'seller%' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      END IF;
      PERFORM public.declutter_notice_about(NULL); -- CHANGED (DEC-461)
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      -- The claim above rolls back with the notice, so the next run retries; recorded where ops reads.
      PERFORM public.log_cron_defect('sweep_needs_you_reminders', r.step || ':' || r.ref_id::text, SQLERRM,
        jsonb_build_object('user_id', r.to_id, 'step', r.step, 'ref_id', r.ref_id, 'rung', v_rung));
    END;
  END LOOP;
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.sweep_needs_you_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_needs_you_reminders(timestamptz) TO service_role;

-- CHANGED (DEC-461): a refund request's reminders stop counting once it moves on (answered, agreed, to our team) or
-- once its return step is done (the drop-off photo, the collect address). declutter_retire_ref_notices is the one
-- Declutter offers, orders and cart lines already use (20261102113853).
DROP TRIGGER IF EXISTS trg_declutter_refund_requests_retire_notices ON public.declutter_refund_requests;
CREATE TRIGGER trg_declutter_refund_requests_retire_notices
  AFTER UPDATE OF status, return_dropped_off_at, return_address ON public.declutter_refund_requests
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status
                     OR OLD.return_dropped_off_at IS DISTINCT FROM NEW.return_dropped_off_at
                     OR OLD.return_address IS DISTINCT FROM NEW.return_address)
  EXECUTE FUNCTION public.declutter_retire_ref_notices();

-- CHANGED (DEC-242 review): the no-show answer reminder carries the ORDER as its ref, and the order's retire trigger
-- fires only on a status change. Answering the report opens a problem while the order stays 'paid', so the reminder
-- stayed unread after the answer. An open problem on the order is what the sweep and sms_claim_due read as answered,
-- so any path that opens one retires that order's no-show answer reminders (only those two titles; the order's other
-- notices are about other steps). Written before this transaction only, like declutter_retire_ref_notices.
CREATE OR REPLACE FUNCTION public.declutter_problem_retires_no_show_reminders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.notifications
     SET read = true
   WHERE declutter_ref = NEW.order_id
     AND read = false
     AND created_at < now()
     AND title IN ('Answer the no-show report', 'No-show answer due soon');
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_problem_retires_no_show_reminders() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_problems_retire_no_show_reminders ON public.declutter_problems;
CREATE TRIGGER trg_declutter_problems_retire_no_show_reminders
  AFTER INSERT ON public.declutter_problems
  FOR EACH ROW WHEN (NEW.status = 'open')
  EXECUTE FUNCTION public.declutter_problem_retires_no_show_reminders();

-- sms_kind_for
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
    WHEN p_type = 'payment' AND p_title IN ('Check out within 24 hours', '2 hours left to check out') THEN 'needs_you'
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

-- sms_claim_due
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
