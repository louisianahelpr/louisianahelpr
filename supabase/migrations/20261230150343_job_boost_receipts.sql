-- Job boosts in Receipts and Spent (audit 12-27, MOQ-11; owner 2026-12-30, question 27: yes).
--
-- A paid boost was recorded only as the job's boosted_at and boost_expires_at: nothing said who paid, how much or when,
-- so neither screen could show it. NEW job_boost_payments: one row per paid boost page, written by stripe-webhook
-- (checkoutSessionCompleted) from what Stripe says was paid. chargeRefunded writes what came back.
--   * payer_id empties when the account goes (the money record stays); job_id is a plain id, no foreign key, so a boost
--     paid on a job that was deleted meanwhile still has its record.
--   * No member reads or writes the table; my_card_extras answers for the caller's own rows, as for every other card
--     purchase of this kind. Restated from its newest CREATE, 20261228060009, with one more branch:
--       job_boost   a boost they paid for (order_id holds the boosted job's id, for the link)
--     An app from before this skips a kind it does not know.
-- A free boost took no money and has no row. Prod, read 2026-12-30: no job was ever boosted, so there is nothing to
-- fill in.
--
-- REPLAY-SAFETY: IF NOT EXISTS, CREATE OR REPLACE; grants restated. Proof: src/test/pglite/jobBoostReceipts1230.pglite.mjs.

SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.job_boost_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  job_id uuid,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  returned_cents integer NOT NULL DEFAULT 0,
  stripe_session_id text NOT NULL UNIQUE,
  stripe_payment_intent_id text UNIQUE,
  paid_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_boost_payments_refund_fits CHECK (returned_cents >= 0 AND returned_cents <= amount_cents)
);
COMMENT ON TABLE public.job_boost_payments IS
  'One row per paid job boost (stripe-webhook only). Read by my_card_extras for Receipts and Spent (20261230150343).';
CREATE INDEX IF NOT EXISTS job_boost_payments_payer_idx ON public.job_boost_payments (payer_id);
ALTER TABLE public.job_boost_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_boost_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.job_boost_payments TO service_role;
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.my_card_extras()
RETURNS TABLE (kind text, id uuid, order_id uuid, title text, paid_at timestamptz, charged_cents integer, refunded_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT 'bump'::text, b.id, NULL::uuid, i.title::text, b.paid_at, b.amount_cents, 0
    FROM public.declutter_bumps b
    LEFT JOIN public.declutter_items i ON i.id = b.item_id
   WHERE b.seller_id = (SELECT auth.uid()) AND b.status = 'paid' AND b.paid_at IS NOT NULL
  UNION ALL
  SELECT 'delivery_raise', r.id, r.order_id,
         (SELECT c.item_title::text FROM public.declutter_cart_items c WHERE c.order_id = r.order_id AND c.buyer_id = o.buyer_id
           ORDER BY c.created_at, c.id LIMIT 1),
         r.paid_at, r.paid_cents, CASE WHEN r.status IN ('refunding', 'refunded') THEN COALESCE(r.refund_cents, 0) ELSE 0 END
    FROM public.declutter_delivery_raises r
    JOIN public.declutter_orders o ON o.id = r.order_id
   WHERE o.buyer_id = (SELECT auth.uid()) AND r.paid_cents IS NOT NULL AND r.paid_at IS NOT NULL
  UNION ALL
  SELECT 'delivery_tip', t.id, NULL, (SELECT k.title::text FROM public.helpr_tasks k WHERE k.id = t.task_id),
         t.paid_at, t.charged_cents, CASE WHEN t.payment_status = 'refunded' THEN t.charged_cents ELSE 0 END
    FROM public.helpr_task_tips t
   WHERE t.tipper_id = (SELECT auth.uid()) AND t.payment_status <> 'pending' AND t.charged_cents IS NOT NULL
  UNION ALL
  SELECT 'order_gift', o.id, o.id, NULL, o.paid_at, o.gift_cents,
         COALESCE((SELECT sum(g.restore_cents) FROM public.declutter_gift_restores g WHERE g.order_id = o.id), 0)::integer
    FROM public.declutter_orders o
   WHERE o.buyer_id = (SELECT auth.uid()) AND o.gift_cents > 0 AND o.paid_at IS NOT NULL
  UNION ALL
  -- CHANGED (question 27): the boosts they paid for. order_id is the job.
  SELECT 'job_boost', p.id, j.id, j.title::text, p.paid_at, p.amount_cents, p.returned_cents
    FROM public.job_boost_payments p
    LEFT JOIN public.jobs j ON j.id = p.job_id
   WHERE p.payer_id = (SELECT auth.uid())
$fn$;
REVOKE ALL ON FUNCTION public.my_card_extras() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_card_extras() TO authenticated, service_role;
