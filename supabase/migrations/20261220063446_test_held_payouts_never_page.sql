-- A held TEST payout no longer pages the owner every night.
--
-- WHAT WAS WRONG (measured on prod 2026-12-20, read-only SQL): declutter payout
-- f1154a71-9d2f-4e9a-86a1-b93d9d02f815 ($5.00) was put on hold by the Declutter
-- payout PROOF run 202612171729e814e7 (scripts/e2e/declutterPayoutProof.mjs,
-- closeAfterFailure -> payout_hold_for_review 'payout_proof_failed') after it
-- timed out and unlinked its throwaway Stripe TEST account. Its order is
-- is_seed and its seller is an enrolled test account. payout_held_check (pg_cron,
-- daily) wrote an 'error' row "Payout or refund held for review: decide it on
-- the admin money page" for it on 12-17, 12-18, 12-19 and 12-20, and would every
-- day the row stays held. The row carried tags.seed, but a seed tag only keeps
-- it off Slack and the ops ledger: it is still an error-severity owner alert in
-- error_logs, and it asks the owner to decide a row the admin money page hides
-- (withoutTestPeople drops it), so it can never be decided there either.
--
-- WHAT THIS DOES: payout_held_check (restated from 20261101234732, otherwise
-- unchanged) writes no error_logs row for a held row that is test money: its
-- order/row is is_seed, or its payee is a test subject (public.is_test_subject:
-- is_seed, test_accounts, fixture email; the rule every admin alert uses since
-- 20261030143141). held_notified_at is still stamped and the payee notice is
-- still sent (to a test account only). A real held row pages exactly as before.
--
-- Replay-safe: CREATE OR REPLACE only; is_test_subject is called only when it
-- exists (to_regprocedure), so an older rebuild keeps the is_seed rule alone.
CREATE OR REPLACE FUNCTION public.payout_held_check()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_n integer := 0;
  v_test boolean;
BEGIN
  FOR r IN
    SELECT x.* FROM (
      SELECT 'declutter'::text AS kind, p.id, p.seller_id AS payee, p.amount_cents, p.review_reason, p.held_notified_at,
             COALESCE(o.is_seed, false) AS is_seed
        FROM public.declutter_payouts p LEFT JOIN public.declutter_orders o ON o.id = p.order_id WHERE p.status = 'held_for_review'
      UNION ALL
      SELECT 'declutter_manager', p.id, p.manager_id, p.amount_cents, p.review_reason, p.held_notified_at, p.is_seed
        FROM public.declutter_manager_payouts p WHERE p.status = 'held_for_review'
      UNION ALL
      SELECT 'helpr_task', p.id, p.helpr_id, p.amount_cents, p.review_reason, p.held_notified_at, false
        FROM public.helpr_task_payouts p WHERE p.status = 'held_for_review'
      UNION ALL
      SELECT 'shop', p.id, o.seller_id, p.amount_cents, p.review_reason, p.held_notified_at, COALESCE(o.is_seed, false)
        FROM public.shop_payouts p JOIN public.shop_orders o ON o.id = p.order_id WHERE p.status = 'held_for_review'
      UNION ALL
      SELECT 'declutter_refund', d.id, o.buyer_id, d.refund_cents, d.review_reason, d.held_notified_at, COALESCE(d.is_seed, false)
        FROM public.declutter_refunds d LEFT JOIN public.declutter_orders o ON o.id = d.order_id WHERE d.status = 'held_for_review'
      UNION ALL
      SELECT 'delivery_refund', d.id, o.buyer_id, d.refund_cents, d.review_reason, d.held_notified_at, COALESCE(d.is_seed, false)
        FROM public.declutter_delivery_refunds d LEFT JOIN public.declutter_orders o ON o.id = d.order_id WHERE d.status = 'held_for_review'
      UNION ALL
      -- Shops: the buyer is NOT sent "needs a quick review ... before it can be sent" (payee NULL):
      -- this row is held because a refund was already made to them in Stripe. Ops still see it daily.
      SELECT 'shop_refund', sr.id, NULL::uuid, sr.refund_cents, sr.review_reason, sr.held_notified_at, sr.is_seed
        FROM public.shop_refunds sr WHERE sr.status = 'held_for_review'
    ) x LIMIT 500
  LOOP
    v_n := v_n + 1;
    -- 20261220063446: test money never pages the owner (no error_logs row at all), only real held rows do.
    v_test := r.is_seed;
    IF NOT v_test AND r.payee IS NOT NULL AND to_regprocedure('public.is_test_subject(uuid)') IS NOT NULL THEN
      v_test := public.is_test_subject(r.payee);
    END IF;
    -- Nested (not AND): plpgsql plans the inner statements only when the table exists.
    IF NOT v_test AND to_regclass('public.error_logs') IS NOT NULL THEN
     IF NOT EXISTS (
      SELECT 1 FROM public.error_logs e
       WHERE jsonb_typeof(e.tags) = 'object'
         AND coalesce(e.tags ->> 'origin', '') <> 'client'
         AND e.tags ->> 'source' = 'payout-held-for-review'
         AND e.tags ->> 'row_id' = r.id::text
         AND e.created_at > date_trunc('day', now())
     ) THEN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error',
              format('Payout or refund held for review: decide it on the admin money page — %s %s ($%s). %s',
                     r.kind, r.id, to_char(r.amount_cents / 100.0, 'FM999990.00'), coalesce(left(r.review_reason, 200), '')),
              jsonb_strip_nulls(jsonb_build_object('source', 'payout-held-for-review', 'area', 'payouts',
                                                   'row_kind', r.kind, 'row_id', r.id::text,
                                                   'seed', CASE WHEN r.is_seed THEN 'true' END)),
              jsonb_build_object('row_kind', r.kind, 'row_id', r.id, 'amount_cents', r.amount_cents));
     END IF;
    END IF;
    IF r.held_notified_at IS NULL AND r.payee IS NOT NULL THEN
      PERFORM public.declutter_notify(r.payee, 'payment',
        CASE WHEN r.kind LIKE '%refund' THEN 'Your refund needs a quick review' ELSE 'Your payout needs a quick review' END,
        format('Your $%s %s needs a quick review by our team before it can be sent. You do not need to do anything; we will tell you when it is on its way.',
               to_char(r.amount_cents / 100.0, 'FM999990.00'), CASE WHEN r.kind LIKE '%refund' THEN 'refund' ELSE 'payout' END),
        '/profile?tab=earnings');
    END IF;
    IF r.held_notified_at IS NULL THEN
      IF r.kind = 'declutter' THEN UPDATE public.declutter_payouts SET held_notified_at = now() WHERE id = r.id;
      ELSIF r.kind = 'helpr_task' THEN UPDATE public.helpr_task_payouts SET held_notified_at = now() WHERE id = r.id;
      ELSIF r.kind = 'shop' THEN UPDATE public.shop_payouts SET held_notified_at = now() WHERE id = r.id;
      ELSIF r.kind = 'declutter_refund' THEN UPDATE public.declutter_refunds SET held_notified_at = now() WHERE id = r.id;
      ELSIF r.kind = 'delivery_refund' THEN UPDATE public.declutter_delivery_refunds SET held_notified_at = now() WHERE id = r.id;
      ELSIF r.kind = 'declutter_manager' THEN UPDATE public.declutter_manager_payouts SET held_notified_at = now() WHERE id = r.id;
      ELSE UPDATE public.shop_refunds SET held_notified_at = now() WHERE id = r.id;
      END IF;
    END IF;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.payout_held_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payout_held_check() TO service_role;

