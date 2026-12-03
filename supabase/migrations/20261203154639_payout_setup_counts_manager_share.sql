-- A MANAGER WHO IS OWED A SHARE CAN SET UP PAYOUTS (fix queue 12-03, DEC-273).
--
-- What was broken: payout_setup_hire_allowed (newest definition
-- 20261027170717_declutter_free_section.sql) lets a member set up payouts only
-- when money is owed to them as a Helpr, crew, Declutter seller, Shops seller or
-- delivery Helpr. A manager's share sits in declutter_order_manager_shares and
-- declutter_manager_payouts (20261101230509), and neither was checked. So a
-- manager owed nothing any other way saw "Set up payouts", was refused
-- (stripe-connect 403 payout_setup_needs_hire), and declutter-money put the
-- share off as no_account every hour. The share was never paid.
--
-- The fix: the body from 20261027170717 verbatim, plus two clauses: a manager
-- payout row recorded to them, or a manager share on a paid (or handed over)
-- order that is not a free claim. Nothing else changes.
--
-- Replay-safe: CREATE OR REPLACE of the same signature. Grants restated as
-- 20261027170717 left them (service_role only; the app reads it through
-- payout_setup_hire_allowed_for_me).

CREATE OR REPLACE FUNCTION public.payout_setup_hire_allowed(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_user_id IS NOT NULL AND (
       -- the Helpr on a job that holds money
       EXISTS (SELECT 1 FROM public.jobs j
                WHERE j.helper_id = p_user_id
                  AND public.job_payment_is_funded(j.payment_status::text))
       -- a crew seat on a job that holds money
    OR EXISTS (SELECT 1 FROM public.group_job_helpers g
                 JOIN public.jobs j ON j.id = g.job_id
                WHERE g.helper_id = p_user_id
                  AND public.job_payment_is_funded(j.payment_status::text))
       -- an accept that waits on their setup (switch off), on a job that still holds money
    OR EXISTS (SELECT 1 FROM public.job_accept_pending a
                 JOIN public.jobs j ON j.id = a.job_id
                WHERE a.helper_id = p_user_id
                  AND public.job_payment_is_funded(j.payment_status::text))
       -- a cancellation fee owed or paid to them (single or crew), a crew
       -- block fee: server-written money rows, so a poster cannot fake one
       -- (lh-authz-rls #4, lh-money-escrow #2)
    OR EXISTS (SELECT 1 FROM public.cancellation_fee_transfers c WHERE c.helper_id = p_user_id)
    OR EXISTS (SELECT 1 FROM public.crew_cancellation_fee_shares c WHERE c.helper_id = p_user_id)
    OR EXISTS (SELECT 1 FROM public.crew_block_fees c WHERE c.helper_id = p_user_id)
       -- money already recorded to them
    OR EXISTS (SELECT 1 FROM public.payout_transfers t WHERE t.helper_id = p_user_id)
       -- Owner 2026-10-27: a seller only when money is owed to them, never for
       -- a listing or a shop alone. Rentals moves no money through us, so it
       -- gives no access.
       -- a Declutter sale paid (or handed over) and holding money for them
    OR EXISTS (SELECT 1 FROM public.declutter_orders o
                WHERE o.seller_id = p_user_id AND o.status IN ('paid', 'handed_over')
                  -- a free claim (20261027170717) owes the giver nothing
                  AND o.paid_with <> 'free')
    OR EXISTS (SELECT 1 FROM public.declutter_payouts dp WHERE dp.seller_id = p_user_id)
       -- a Shops order whose card was captured and not refunded in full
    OR EXISTS (SELECT 1 FROM public.shop_orders so
                WHERE so.seller_id = p_user_id AND so.captured_at IS NOT NULL
                  AND so.status IN ('accepted', 'handed_over', 'partially_refunded'))
    OR EXISTS (SELECT 1 FROM public.shop_payouts sp JOIN public.shop_orders so ON so.id = sp.order_id
                WHERE so.seller_id = p_user_id)
       -- a Declutter delivery they took (the order behind it is paid), or its pay
    OR EXISTS (SELECT 1 FROM public.helpr_tasks ht
                WHERE ht.helpr_id = p_user_id AND ht.status IN ('accepted', 'picked_up', 'delivered', 'confirmed'))
    OR EXISTS (SELECT 1 FROM public.helpr_task_payouts hp WHERE hp.helpr_id = p_user_id)
       -- DEC-273: a manager's share of a seller's sale (manager mode, 20261101230509)
    OR EXISTS (SELECT 1 FROM public.declutter_manager_payouts mp WHERE mp.manager_id = p_user_id)
    OR EXISTS (SELECT 1 FROM public.declutter_order_manager_shares s
                 JOIN public.declutter_orders o ON o.id = s.order_id
                WHERE s.manager_id = p_user_id AND o.status IN ('paid', 'handed_over')
                  AND o.paid_with <> 'free')
  );
$function$;
REVOKE ALL ON FUNCTION public.payout_setup_hire_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_setup_hire_allowed(uuid) TO service_role;
