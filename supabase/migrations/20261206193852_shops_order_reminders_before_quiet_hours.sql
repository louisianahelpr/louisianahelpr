-- SHO-226 (fix queue 12-03, packet Q2-04; Shops audit 07#3, folds 07#36): quiet hours ate a shop's order reminders.
-- sweep_needs_you_reminders sends nothing from 8:50 PM to 8:00 AM Louisiana time (needs_you_reminder_quiet), and a
-- waiting shop order's rungs only fire inside their windows: rung 1 "Answer the new order" in
-- [accept_by - 12 h, accept_by - 2 h), rung 2 "Order drops soon" in [accept_by - 2 h, accept_by). So an order held
-- from about 10:50 PM to 8:00 AM had its whole rung-2 window overnight (an order held at 2 AM got one reminder at 2 PM,
-- then dropped at 2 AM while the baker slept), and an order held from about 8:50 to 10:00 AM had its whole rung-1
-- window overnight (its first reminder was "Order drops soon" at 8:02 AM with under 2 hours left).
-- Now, shop orders only: in the last half hour before quiet hours (8:20 to 8:50 PM; the sweep runs every 10 minutes,
-- declutter-book-by-reminders '2-59/10'), a rung whose window has no daytime run left is sent then:
--   rung 2 when the order drops before 8:00 AM tomorrow ("Order drops soon ... by 2:00 AM tomorrow"),
--   rung 1 when it drops by 10:00 AM tomorrow (its rung-1 window ends before 8:00 AM; rung 2 still comes at 8:00 AM),
--   and rung 2 at a later last-call run when it drops by 8:30 AM and rung 1 is already out (the morning would leave
--   minutes, or no run at all before 8:02, for "Order drops soon"). Holds at 8:01 and 8:25 AM get both the evening before.
-- Everything else is unchanged: one send per rung, at most 2 per order per Louisiana day, test orders skipped, the
-- same words, Declutter's offer and refund reminders untouched. A rung sent at 8:20 PM also goes by text: sms_claim_due
-- holds texts only from 9:00 PM.
-- sweep_needs_you_reminders RESTATED from 20261112075428_shops_accept_reminders.sql (newest CREATE); only the lines
-- marked CHANGED (SHO-226) are new.
-- MONEY: none. AUTHZ: none new (service_role only, grants kept). REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/fixQueueQ204Reminders.pglite.mjs (the real needs_you_reminder_quiet; a sweep every 10
-- minutes over two days for orders held at 2 AM, 8:01 AM, 8:25 AM, 9:30 AM and 11 PM; 3x; NEW_MIGRATION=skip red). Guard:
-- src/test/fixQueue1203/q2-04.test.tsx.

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
           COALESCE(NULLIF(btrim(i.title), ''), 'your Declutter item') AS what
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
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item')
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND ((q.status = 'open' AND q.answer_by > p_now AND q.answer_by <= p_now + interval '12 hours')
         OR (q.status = 'offered' AND q.offer_answer_by > p_now AND q.offer_answer_by <= p_now + interval '12 hours'))
    UNION ALL
    -- S016 (Shops audit 11-12): a Shops order waiting on the shop's answer by accept_by (24 h after the hold), or it drops.
    SELECT 'shop_order', so.id, so.accept_by, so.seller_id, so.buyer_id, 'seller',
           COALESCE(NULLIF(btrim(sh.name), ''), 'your shop')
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
    ELSE
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund offer' ELSE 'Refund offer closes soon' END;
      v_body := format('The seller offered part of a refund on "%s". Next: take it or ask our team to decide by %s, or our team decides.', r.what, v_by);
    END IF;

    BEGIN
      INSERT INTO public.needs_you_reminder_sends (user_id, step, ref_id, deadline, rung, sent_at)
      VALUES (r.to_id, r.step, r.ref_id, r.deadline, v_rung, p_now);
      IF r.step = 'offer' THEN
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_offers', v_title, v_body,
          CASE WHEN r.side = 'seller' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      ELSIF r.step = 'shop_order' THEN
        -- Filed under the shop's Orders switch (declutter_notice_type: a /shops link is a Shops kind).
        PERFORM public.declutter_notify_strict(r.to_id, 'new_offers', v_title, v_body, '/shops/dashboard', r.other_id);
      ELSE
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_refunds', v_title, v_body,
          CASE WHEN r.side = 'seller' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      END IF;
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
