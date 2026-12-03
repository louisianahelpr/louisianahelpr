-- A MANAGER'S SHARE IS STILL PAID AFTER STAFF SETTLE THE SELLER'S GAVE-UP PAYOUT BY HAND (fix queue 12-03, DEC-274
-- review follow-up).
--
-- What was broken: 20261203155413 moves a seller payout whose 12th transfer fails to 'held_for_review' and stamps
-- review_held_at. declutter_manager_payouts_due (newest 20261111211749) only offers a manager row while the seller row
-- is pending/failed/succeeded/nothing_due AND review_held_at IS NULL. admin_payout_settle_by_hand (20261106203016)
-- sets the seller row to 'settled_by_hand' (or 'succeeded' with a tr_ id) and never clears review_held_at. So once
-- staff used "Mark settled by hand" on the seller row, the order's unpaid manager row (for example one still waiting
-- on the manager's payout setup) was never offered again: it never gave up and never showed in Held for review, so
-- it was silently never paid. Before 20261203155413 the seller row stayed 'failed' with review_held_at NULL and the
-- manager share still went out.
--
-- The fix: declutter_manager_payouts_due from 20261111211749 verbatim, except the seller-row gate: a seller row that
-- staff settled ('settled_by_hand', or 'succeeded' after a hold) no longer blocks the manager's share, even though its
-- review_held_at stays set. A seller row still held for review (any reason, including a gave_up whose last error is
-- "charge is not whole") keeps the manager's share waiting, as before. The payout run's own whole-charge check
-- (declutter-money) still refuses a manager transfer on a refunded or disputed charge.
--
-- Replay-safe: CREATE OR REPLACE of the same signature. Grants restated as 20261111211749 left them.

CREATE OR REPLACE FUNCTION public.declutter_manager_payouts_due(p_limit integer)
RETURNS TABLE (payout_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, manager_id uuid, amount_cents integer,
               stripe_account_id text, payment_intent_id text, attempts integer, refunds_recorded_cents integer,
               gift_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT m.id, m.order_id, o.buyer_id, m.seller_id, m.manager_id, m.amount_cents, pr.stripe_account_id,
         o.stripe_payment_intent_id, m.attempts, public.declutter_order_refunds_recorded_cents(o.id), public.declutter_order_gift_net_cents(o.id)
    FROM public.declutter_manager_payouts m
    JOIN public.declutter_orders o ON o.id = m.order_id
    JOIN public.declutter_payouts sp ON sp.id = m.seller_payout_id
    LEFT JOIN public.profiles pr ON pr.user_id = m.manager_id
   WHERE m.status IN ('pending', 'failed') AND m.next_attempt_at <= now() AND m.attempts < 12
     AND m.manager_id IS NOT NULL
     -- Lead condition a (87b3df401b): never a banned or suspended manager, nor one on an admin payout hold.
     AND NOT EXISTS (SELECT 1 FROM public.profiles mp WHERE mp.user_id = m.manager_id
                      AND (mp.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                           OR mp.auto_suspended_until > now()))
     AND NOT EXISTS (SELECT 1 FROM public.payout_holds ph WHERE ph.helper_id = m.manager_id)
     -- CHANGED (DEC-274 follow-up): a seller row staff settled by hand (or that succeeded after a hold) no longer
     -- blocks the manager's share; one still held for review does.
     AND sp.status IN ('pending', 'failed', 'succeeded', 'nothing_due', 'settled_by_hand')
     AND (sp.review_held_at IS NULL OR sp.status IN ('succeeded', 'settled_by_hand'))
     AND NOT EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = m.order_id AND x.status = 'open')
     AND public.declutter_sale_final(m.order_id)
     AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds rf
                      WHERE rf.order_id = m.order_id AND rf.stripe_payment_intent_id = o.stripe_payment_intent_id
                        AND rf.reason = 'refund_request_part' AND rf.status IN ('pending', 'failed'))
     -- CHANGED (11-11): the manager's share waits for a held refund exactly as the seller's payout does.
     AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds rh WHERE rh.order_id = m.order_id AND rh.status = 'held_for_review'
                      AND rh.stripe_payment_intent_id IS NOT DISTINCT FROM o.stripe_payment_intent_id AND rh.reason <> 'delivery_damage')
     AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                      WHERE (b.blocker_id = m.seller_id AND b.blocked_id = m.manager_id)
                         OR (b.blocker_id = m.manager_id AND b.blocked_id = m.seller_id))
   ORDER BY m.next_attempt_at
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_manager_payouts_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_manager_payouts_due(integer) TO service_role;
