-- Fix queue 12-03, Q4-31 (Declutter: seller payouts and fees). Three notices that said the wrong thing, or nothing.
--
--   * DEC-471: helpr_task_send_message filed a shop delivery's chat notice as 'declutter_sales', so Shops' own
--     'Shop messages' switch did nothing to it and Declutter's 'Buying & selling' silenced it. The Shops buyer and the
--     shop now get 'shops_messages' (declutter_notice_type keeps a /shops link's kind as given). The Helpr's notice
--     links to /declutter?tab=deliver and stays 'declutter_sales'.
--   * DEC-294: payout_held_check promises "we will tell you when it is on its way", but admin_payout_settle_by_hand
--     told nobody. A payout (declutter, declutter_manager, helpr_task, shop) settled by hand now sends its payee
--     "Your payout was sent", naming the items where we know them (declutter_order_items_named for a Declutter
--     order, the task's title for a Helpr task; a shop payout names no item).
--   * DEC-290: payout_payee_wait_seen's reminder sent people to "your profile's Earnings tab" (it is You > Money
--     now), told a payee with no account at all to "Finish payout setup", and promised "right away" for a payout the
--     run defers by an hour. no_account gets its own words; the rest name You > Money and "within about an hour"
--     (the identity body too). A payee whose old account stripe-connect cleared as unusable (a server 'stale-clear'
--     row in error_logs) is told it stopped working, not only "Add your bank".
--
-- Each body is restated from its newest definition with only these changes:
--   helpr_task_send_message      from 20261106203016_shops_helpr_delivery_reads.sql
--   admin_payout_settle_by_hand  from 20261203162815_shops_gave_up_payouts_settle_by_hand.sql
--   payout_payee_wait_seen       from 20261101233256_declutter_manager_payout_kind.sql
-- REPLAY-SAFETY: CREATE OR REPLACE only, same signatures, grants restated. Proof:
-- src/test/pglite/payoutNoticesSayWhatHappened.pglite.mjs.

-- RESTATED from 20261106203016_shops_helpr_delivery_reads.sql (DEC-471).
CREATE OR REPLACE FUNCTION public.helpr_task_send_message(p_task_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_side text;
  v_body text := btrim(COALESCE(p_body, ''));
  v_quiet boolean;
  v_id uuid;
  v_to uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock: a stranger never locks someone else's delivery.
  IF NOT EXISTS (SELECT 1 FROM public.helpr_tasks x WHERE x.id = p_task_id
                   AND x.source_kind IN ('declutter_delivery', 'shop_delivery')
                   AND v_uid IN (x.helpr_id, x.customer_id, x.pickup_contact_id)) THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  PERFORM public.helpr_task_source_require_feature(t.source_kind);
  v_side := CASE WHEN t.helpr_id = v_uid THEN 'helpr' WHEN t.customer_id = v_uid THEN 'buyer' WHEN t.pickup_contact_id = v_uid THEN 'seller' END;
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.helpr_id IS NULL OR t.status NOT IN ('accepted', 'picked_up', 'delivered') THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This chat has ended.';
  END IF;
  -- A blocked pair never reaches each other here, on either side of a three-way chat.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[t.helpr_id, t.customer_id, t.pickup_contact_id]) AS other(id)
              WHERE other.id IS NOT NULL AND other.id <> v_uid AND public.are_users_blocked(v_uid, other.id)) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  IF (SELECT count(*) FROM public.helpr_task_talk_messages m
       WHERE m.task_id = t.id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  -- Money review 10-31 (2): only this run's messages keep a sender quiet, so a new Helpr is told of the first message
  -- the buyer or seller sends them, even one sent minutes after a message to the Helpr before.
  v_quiet := EXISTS (SELECT 1 FROM public.helpr_task_talk_messages m
                      WHERE m.task_id = t.id AND m.sender_id = v_uid AND m.created_at >= t.accepted_at
                        AND m.created_at > now() - interval '15 minutes');
  INSERT INTO public.helpr_task_talk_messages (task_id, sender_id, sender_side, body)
  VALUES (t.id, v_uid, v_side, v_body)
  RETURNING id INTO v_id;
  -- Tell the other two, at most once per 15 minutes from one sender, never with the words themselves.
  IF NOT v_quiet THEN
    FOREACH v_to IN ARRAY ARRAY[t.helpr_id, t.customer_id, t.pickup_contact_id] LOOP
      IF v_to IS NOT NULL AND v_to <> v_uid THEN
        -- DEC-471: a Shops buyer or shop hears of a shop delivery's chat under Shops' own 'Shop messages' switch, not
        -- Declutter's 'Buying & selling'. The Helpr's notice links to their Declutter delivery work, so it keeps the
        -- Declutter kind.
        PERFORM public.declutter_notify(v_to,
          CASE WHEN t.source_kind = 'shop_delivery' AND v_to IS DISTINCT FROM t.helpr_id THEN 'shops_messages' ELSE 'declutter_sales' END,
          'New message about a delivery',
          format('The %s sent a message about the delivery of "%s".',
                 CASE WHEN v_side = 'helpr' THEN 'Helpr' WHEN v_side = 'seller' AND t.source_kind = 'shop_delivery' THEN 'shop' ELSE v_side END, t.title),
          CASE WHEN v_to = t.helpr_id THEN '/declutter?tab=deliver'
               WHEN t.source_kind = 'shop_delivery' AND v_to = t.customer_id THEN '/shops/orders'
               WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard'
               WHEN v_to = t.customer_id THEN '/declutter?tab=buying' ELSE '/declutter?tab=selling' END,
          v_uid);
      END IF;
    END LOOP;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_send_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_send_message(uuid, text) TO authenticated, service_role;

-- RESTATED from 20261203162815_shops_gave_up_payouts_settle_by_hand.sql (DEC-294).
CREATE OR REPLACE FUNCTION public.admin_payout_settle_by_hand(p_kind text, p_id uuid, p_ref text, p_amount_cents integer, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  v_ref text := btrim(COALESCE(p_ref, ''));
  v_stripe text;
  v_other text;
  v_status text;
  v_pi text;
  v_adopted boolean := false;
  v_payout boolean := p_kind IN ('declutter', 'helpr_task', 'shop', 'declutter_manager');
  v_succeeded boolean;
  v_refund_cents integer;
  v_order uuid;
  v_attempts integer;
  o public.shop_orders;
  v_payee uuid;
  v_paid_order uuid;
  v_for text;
  v_link text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say how it was settled, in under 500 characters.';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023', HINT = 'Enter the amount it was settled for.';
  END IF;
  IF v_ref ~* '^other:' THEN
    v_other := left(btrim(regexp_replace(v_ref, '^other:', '', 'i')), 300);
    IF char_length(v_other) < 3 THEN
      RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023', HINT = 'Say how it was paid outside Stripe, after "other:".';
    END IF;
  ELSIF (v_payout AND v_ref ~ '^(tr|po)_[A-Za-z0-9]+$') OR (NOT v_payout AND v_ref ~ '^(re|pyr)_[A-Za-z0-9]+$') THEN
    v_stripe := v_ref;
  ELSE
    RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023',
      HINT = 'A Stripe transfer / payout id (tr_..., po_...) for a payout, a refund id (re_...) for a refund, or "other: how it was paid".';
  END IF;
  -- Shops: the order row lock first (one lock order for every Shops money path: the order,
  -- then its refund / payout rows, then hand-refund rows).
  IF p_kind = 'shop' THEN
    SELECT order_id INTO v_order FROM public.shop_payouts WHERE id = p_id;
  ELSIF p_kind = 'shop_refund' THEN
    SELECT order_id INTO v_order FROM public.shop_refunds WHERE id = p_id;
  END IF;
  IF v_order IS NOT NULL THEN
    SELECT * INTO o FROM public.shop_orders WHERE id = v_order FOR UPDATE;
  END IF;
  IF p_kind = 'declutter' THEN
    SELECT status INTO v_status FROM public.declutter_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'helpr_task' THEN
    SELECT status, attempts INTO v_status, v_attempts FROM public.helpr_task_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'shop' THEN
    SELECT status, attempts INTO v_status, v_attempts FROM public.shop_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'declutter_refund' THEN
    SELECT status, refund_cents INTO v_status, v_refund_cents FROM public.declutter_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'delivery_refund' THEN
    SELECT status, refund_cents, attempts INTO v_status, v_refund_cents, v_attempts FROM public.declutter_delivery_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'raise_refund' THEN
    SELECT status, refund_cents, refund_attempts INTO v_status, v_refund_cents, v_attempts
      FROM public.declutter_delivery_raises WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'shop_refund' THEN
    SELECT status, refund_cents, attempts INTO v_status, v_refund_cents, v_attempts FROM public.shop_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'declutter_manager' THEN
    SELECT status INTO v_status FROM public.declutter_manager_payouts WHERE id = p_id FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  -- Q1931: a Declutter delivery row that used its 12 tries ('failed', attempts >= 12: no queue offers it again)
  -- is settled here too; a row still being retried is not.
  IF v_status IS DISTINCT FROM 'held_for_review'
     -- SHO-441: a Shops payout or refund that used its 12 tries is settled here too.
     AND NOT (p_kind IN ('helpr_task', 'delivery_refund', 'shop', 'shop_refund') AND v_status = 'failed' AND v_attempts >= 12)
     -- Q1931 (raise refunds): a raise refund keeps 'refunding' while it is retried; only one past its 12 tries.
     AND NOT (p_kind = 'raise_refund' AND v_status = 'refunding' AND v_attempts >= 12) THEN
    RAISE EXCEPTION 'not_held_for_review' USING ERRCODE = '55000';
  END IF;
  -- Shops refund (run-3 review #2/#3): a Stripe refund id is checked WITH Stripe first, so it goes
  -- only through shop-checkout's admin_settle_held_refund (service-only shops_admin_settle_held_refund);
  -- here only "other: ...", and only for the WHOLE refund the row owes (CHECK shop_refunds_settled_in_full).
  IF p_kind = 'shop_refund' AND v_stripe IS NOT NULL THEN
    RAISE EXCEPTION 'stripe_check_required' USING ERRCODE = '22023',
      HINT = 'Settle a Shops refund with a Stripe refund id from Payouts held for review: it is checked with Stripe first.';
  END IF;
  IF p_kind = 'shop_refund' AND p_amount_cents <> v_refund_cents THEN
    RAISE EXCEPTION 'settle_amount_differs' USING ERRCODE = '22023',
      HINT = format('A Shops refund is settled only for its whole amount, $%s.', to_char(v_refund_cents / 100.0, 'FM999999990.00'));
  END IF;
  -- Q1931 (raise refunds): a raise row has only 'refunded' after 'refunding' (no settled-by-hand state), and it
  -- goes back to the buyer's card: so only a Stripe refund id, for exactly the refund the row owes.
  IF p_kind = 'raise_refund' AND v_stripe IS NULL THEN
    RAISE EXCEPTION 'stripe_refund_required' USING ERRCODE = '22023',
      HINT = 'A pay-raise refund goes back to the card: refund it in Stripe and give the re_... id.';
  END IF;
  IF p_kind = 'raise_refund' AND p_amount_cents <> v_refund_cents THEN
    RAISE EXCEPTION 'settle_amount_differs' USING ERRCODE = '22023',
      HINT = format('A pay-raise refund is settled only for its whole amount, $%s.', to_char(v_refund_cents / 100.0, 'FM999999990.00'));
  END IF;
  -- A transfer on a payout / a refund (re_ or pyr_) on a refund: 'succeeded' with that id (the
  -- ledgers and the webhooks know it). A Stripe payout id or money paid outside Stripe:
  -- 'settled_by_hand'.
  v_succeeded := v_stripe IS NOT NULL AND (NOT v_payout OR v_stripe ~ '^tr_');
  -- A refund reaches 'succeeded' only for the WHOLE amount owed: a short Stripe refund would
  -- close the row (and count as refunded) while the buyer is still owed the rest.
  IF NOT v_payout AND v_succeeded AND p_amount_cents < COALESCE(v_refund_cents, 0) THEN
    RAISE EXCEPTION 'settle_amount_short' USING ERRCODE = '22023',
      HINT = 'Refund the rest in Stripe first, then record the full amount.';
  END IF;
  IF v_stripe IS NOT NULL THEN
    -- A Dashboard refund the hand-refund ledger recorded with no row, on THIS row's payment, is
    -- the refund that settled it: adopted (linked), not refused.
    IF p_kind = 'declutter_refund' THEN
      SELECT r.stripe_payment_intent_id INTO v_pi FROM public.declutter_refunds r WHERE r.id = p_id;
      UPDATE public.declutter_hand_refunds SET refund_row_id = p_id, hand_outcome = 'settled'
       WHERE stripe_refund_id = v_stripe AND stripe_payment_intent_id = v_pi AND refund_row_id IS NULL AND failed_at IS NULL;
      v_adopted := FOUND;
    END IF;
    IF NOT v_adopted AND public.money_ref_in_use(v_stripe) THEN
      RAISE EXCEPTION 'ref_already_used' USING ERRCODE = '23505',
        HINT = 'That Stripe id is already recorded on another payout or refund. Check you have the right one.';
    END IF;
  END IF;
  INSERT INTO public.payout_settlements (stripe_ref, off_stripe_note, row_kind, row_id, amount_cents)
  VALUES (v_stripe, v_other, p_kind, p_id, p_amount_cents);
  IF p_kind = 'declutter_refund' AND v_stripe IS NOT NULL AND NOT v_adopted THEN
    INSERT INTO public.declutter_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, refund_row_id, amount_cents,
                                               livemode, hand_outcome)
    SELECT v_stripe, r.stripe_payment_intent_id, r.order_id, r.id, p_amount_cents, COALESCE(r.payment_livemode, true), 'settled'
      FROM public.declutter_refunds r WHERE r.id = p_id;
  END IF;
  IF p_kind = 'declutter' THEN
    UPDATE public.declutter_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'helpr_task' THEN
    UPDATE public.helpr_task_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'shop' THEN
    UPDATE public.shop_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'declutter_refund' THEN
    UPDATE public.declutter_refunds SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_refund_ref = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_refund_ref END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'delivery_refund' THEN
    UPDATE public.declutter_delivery_refunds SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_refund_ref = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_refund_ref END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'raise_refund' THEN
    -- The same end state as declutter_delivery_raise_refund_executed's success (20261021185418).
    UPDATE public.declutter_delivery_raises SET status = 'refunded', stripe_refund_ref = v_stripe, refunded_at = now(),
           refund_last_error = NULL, updated_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'declutter_manager' THEN
    UPDATE public.declutter_manager_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'shop_refund' THEN
    -- Only "other: ..." reaches here (above): settled by hand, never 'succeeded'.
    UPDATE public.shop_refunds SET status = 'settled_by_hand',
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  -- DEC-294: payout_held_check told the payee "we will tell you when it is on its way", and nothing did. A payout
  -- settled here tells its payee now, naming what it was for where we know it.
  IF v_payout THEN
    IF p_kind = 'declutter' THEN
      SELECT seller_id, order_id INTO v_payee, v_paid_order FROM public.declutter_payouts WHERE id = p_id;
    ELSIF p_kind = 'declutter_manager' THEN
      SELECT manager_id, order_id INTO v_payee, v_paid_order FROM public.declutter_manager_payouts WHERE id = p_id;
    ELSIF p_kind = 'helpr_task' THEN
      SELECT p.helpr_id, NULLIF(btrim(t.title), '') INTO v_payee, v_for
        FROM public.helpr_task_payouts p LEFT JOIN public.helpr_tasks t ON t.id = p.task_id WHERE p.id = p_id;
    ELSIF p_kind = 'shop' THEN
      v_payee := o.seller_id;
    END IF;
    IF v_paid_order IS NOT NULL THEN
      v_for := NULLIF(btrim(public.declutter_order_items_named(v_paid_order)), '');
    END IF;
    v_link := CASE WHEN p_kind = 'declutter' AND v_paid_order IS NOT NULL THEN '/declutter?tab=selling&order=' || v_paid_order::text
                   ELSE '/profile?tab=earnings' END;
    IF v_payee IS NOT NULL THEN
      PERFORM public.declutter_notify(v_payee, 'payment', 'Your payout was sent',
        CASE WHEN v_for IS NOT NULL
          THEN format('Louisiana Helpr paid you $%s for %s.', to_char(p_amount_cents / 100.0, 'FM999999990.00'), v_for)
          ELSE format('Louisiana Helpr paid you $%s.', to_char(p_amount_cents / 100.0, 'FM999999990.00')) END,
        v_link);
    END IF;
  END IF;
  DELETE FROM public.payout_payee_waits WHERE payout_kind = p_kind AND payout_id = p_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'admin_payout_settle_by_hand', p_kind, p_id::text,
          jsonb_build_object('note', v_note, 'ref', v_ref, 'amount_cents', p_amount_cents, 'adopted_hand_refund', v_adopted));
  RETURN jsonb_build_object('result', 'settled', 'kind', p_kind, 'id', p_id, 'adopted_hand_refund', v_adopted,
    'status', CASE WHEN p_kind = 'raise_refund' THEN 'refunded' WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_payout_settle_by_hand(text, uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payout_settle_by_hand(text, uuid, text, integer, text) TO authenticated, service_role;

-- RESTATED from 20261101233256_declutter_manager_payout_kind.sql (DEC-290).
CREATE OR REPLACE FUNCTION public.payout_payee_wait_seen(p_kind text, p_payout_id uuid, p_payee uuid, p_amount_cents integer,
  p_category text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  w public.payout_payee_waits;
  v_page boolean := false;
  v_remind boolean := false;
  v_quiet boolean;
  v_bound interval;
  v_amount text := to_char(COALESCE(p_amount_cents, 0) / 100.0, 'FM999999990.00');
  v_cleared boolean := false;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('declutter', 'helpr_task', 'shop', 'declutter_refund', 'delivery_refund', 'declutter_manager') OR p_payout_id IS NULL
     OR p_category IS NULL OR p_category NOT IN ('no_account', 'setup_unfinished', 'under_review', 'rejected', 'unusable',
       'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'transient', 'record_failed', 'unreadable', 'held', 'ban_review',
       'suspended', 'needs_reconcile', 'identity') THEN
    RAISE EXCEPTION 'invalid_wait' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.payout_payee_waits (payout_kind, payout_id, payee_id, category, last_reason)
  VALUES (p_kind, p_payout_id, p_payee, p_category, left(p_category || COALESCE(': ' || NULLIF(btrim(p_reason), ''), ''), 200))
  ON CONFLICT (payout_kind, payout_id) DO UPDATE
    SET last_checked_at = now(), last_reason = EXCLUDED.last_reason, payee_id = EXCLUDED.payee_id, category = EXCLUDED.category
  RETURNING * INTO w;
  -- The payee is nudged only for what they can act on, never when banned or on payout hold.
  v_quiet := p_payee IS NULL
          OR p_category NOT IN ('no_account', 'setup_unfinished', 'under_review', 'rejected', 'unusable', 'identity')
          OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = p_payee
                       AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned'))
          OR EXISTS (SELECT 1 FROM public.payout_holds ph WHERE ph.helper_id = p_payee);
  IF NOT v_quiet AND NOT EXISTS (SELECT 1 FROM public.payout_payee_reminders r
                                  WHERE r.payee_id = p_payee AND r.last_reminded_at > now() - interval '3 days') THEN
    v_remind := true;
    INSERT INTO public.payout_payee_reminders (payee_id, last_reminded_at) VALUES (p_payee, now())
    ON CONFLICT (payee_id) DO UPDATE SET last_reminded_at = now();
    UPDATE public.payout_payee_waits SET last_reminded_at = now() WHERE payout_kind = p_kind AND payout_id = p_payout_id;
    -- DEC-290: no account because stripe-connect cleared the old one as unusable (its server-written 'stale-clear'
    -- row; tags.origin is stamped 'server' only for non-client roles), so the payee hears why, not only "Add your bank".
    v_cleared := p_category = 'no_account' AND EXISTS (SELECT 1 FROM public.error_logs el
      WHERE el.user_id = p_payee AND el.tags ->> 'kind' = 'stale-clear' AND el.tags ->> 'source' = 'stripe-connect'
        AND el.tags ->> 'origin' = 'server');
    PERFORM public.declutter_notify(p_payee, 'payment',
      CASE WHEN v_cleared THEN 'Set up payouts again to get paid' ELSE CASE p_category
        WHEN 'identity' THEN 'Verify your ID to get paid'
        WHEN 'under_review' THEN 'Stripe is reviewing your payout account'
        WHEN 'rejected' THEN 'Your payout account needs help'
        WHEN 'unusable' THEN 'Set up payouts again to get paid'
        -- DEC-290: a payee who never started is told to add a bank, not to "finish".
        WHEN 'no_account' THEN format('Add your bank to get your $%s', v_amount)
        ELSE 'Finish payout setup to get paid' END END,
      CASE WHEN v_cleared THEN format('Your old payout account stopped working. Set up payouts again in You › Money and we send your $%s within about an hour.', v_amount)
      ELSE CASE p_category
        -- DEC-290: the deferred run waits up to about an hour after the check too, so never "right away".
        WHEN 'identity' THEN format('$%s is waiting for you. Verify your ID once with Stripe and we send it within about an hour.', v_amount)
        WHEN 'under_review' THEN format('$%s is waiting for you. Stripe is reviewing your payout account; we send it as soon as they finish. Nothing to do unless Stripe asks you for something.', v_amount)
        WHEN 'rejected' THEN format('$%s is waiting for you, but Stripe would not approve your payout account. Contact Louisiana Helpr support and we will help you sort it out.', v_amount)
        -- DEC-290: the tab is You > Money now (no Earnings tab), and a deferred payout goes out on the next run after
        -- setup, up to about an hour later, so never "right away".
        WHEN 'unusable' THEN format('$%s is waiting for you, but your payout account can no longer be used. Set up payouts again in You › Money.', v_amount)
        -- "from your sale" only for a seller's payout: a delivery Helpr's pay or a manager's share is not a sale.
        WHEN 'no_account' THEN CASE WHEN p_kind IN ('declutter', 'shop')
          THEN format('$%s from your sale is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.', v_amount)
          ELSE format('$%s is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.', v_amount) END
        ELSE format('$%s is waiting for you. Finish the last Stripe step in You › Money and we send it within about an hour.', v_amount) END END,
      CASE p_category WHEN 'identity' THEN '/home?verify_id=1' ELSE '/profile?tab=earnings' END);
  END IF;
  -- Ops: ONCE per payout when its bound is reached; again only when the reason changed to
  -- one that will not fix itself. Only ANSWERED here: payout_payee_paged marks it after the
  -- Slack post went through.
  v_bound := CASE WHEN p_category IN ('rejected', 'unusable', 'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'needs_reconcile') THEN interval '0'
                  WHEN p_category IN ('transient', 'record_failed', 'unreadable') THEN interval '24 hours'
                  ELSE interval '7 days' END;
  IF (w.ops_paged_at IS NULL
      OR (w.paged_category IS DISTINCT FROM p_category AND p_category IN ('rejected', 'unusable', 'payee_deleted', 'mixed_parties', 'banned', 'data_defect', 'needs_reconcile')))
     AND w.first_waiting_at <= now() - v_bound THEN
    v_page := true;
  END IF;
  RETURN jsonb_build_object('page_due', v_page, 'reminded', v_remind, 'waiting_since', w.first_waiting_at,
    'payee_seed', COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = p_payee), false));
END;
$fn$;
REVOKE ALL ON FUNCTION public.payout_payee_wait_seen(text, uuid, uuid, integer, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_payee_wait_seen(text, uuid, uuid, integer, text, text) TO service_role;
