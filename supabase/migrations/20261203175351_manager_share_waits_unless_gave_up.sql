-- A MANAGER'S SHARE GOES OUT BY ITSELF ONLY AFTER STAFF SETTLE A SELLER PAYOUT THAT GAVE UP (fix queue 12-03,
-- DEC-274 second review).
--
-- What was too loose: 20261203170617 let the manager's share go out once the seller's payout row was
-- 'settled_by_hand' (or 'succeeded' after a hold), whatever the hold was for. A seller row held as 'banned',
-- 'needs_reconcile' or any other reason, that staff then closed by hand, now paid the manager automatically. Before
-- that file the manager's share waited for staff in every held case. The case that needed fixing was only the one
-- 20261203155413 created: a seller payout that gave up after 12 tries ('gave_up: <error>').
--
-- The fix: declutter_manager_payouts_due from 20261203170617 verbatim, except the seller-row gate. A settled seller
-- row unblocks the manager's share only when its hold reason starts with 'gave_up:'. Any other held seller row, settled
-- or not, keeps the manager's share waiting for staff, as before 20261203170617. Lines that differ are marked CHANGED.
--
-- Replay-safe: CREATE OR REPLACE of the same signature. Grants restated as 20261203170617 left them.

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
     -- A seller row staff settled by hand (or that succeeded after a hold) no longer blocks the manager's share;
     -- one still held for review does.
     AND sp.status IN ('pending', 'failed', 'succeeded', 'nothing_due', 'settled_by_hand')
     -- CHANGED (DEC-274 second review): only when the seller row was held because it gave up after 12 tries.
     AND (sp.review_held_at IS NULL
          OR (sp.status IN ('succeeded', 'settled_by_hand') AND sp.review_reason LIKE 'gave_up:%'))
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
