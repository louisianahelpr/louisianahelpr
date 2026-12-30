-- Download My Data: the job boosts the member paid for (audit 12-27, MOQ-11; owner 2026-12-30, question 27).
--
-- job_boost_payments (20261230150343) holds who paid for a boost, so the member's own copy of their data lists it: what
-- was paid, when, for which job, and what came back. Rows the caller paid for only. The two Stripe ids are left out, as
-- declutter_orders and shop_orders leave theirs out.
-- Account deletion needs nothing here: payer_id empties with the account (ON DELETE SET NULL) and the money record stays
-- with no name on it, the same as recurring_visit_payments, helpr_task_tips and payment_refunds.
--
-- The live body is rewritten in place (the form the guards replay, scripts/lib/functionRewrites.mjs), so this neither
-- rolls back nor waits for another change to the function: the Homes sections (rental_kept_records, rental_lease_signers)
-- go in at rental_leases, this one at payment_refunds, in either order.
-- REPLAY-SAFETY: a body that already has the section is left alone. Grants are kept (CREATE OR REPLACE).
-- Proof: src/test/pglite/exportJobBoosts1230.pglite.mjs.
DO $do$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'export_my_data', $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('payment_refunds',$p$,
       $q$v_out := v_out || v_t; v_t := jsonb_build_object('job_boost_payments', (SELECT coalesce(jsonb_agg(to_jsonb(t) - 'stripe_session_id' - 'stripe_payment_intent_id' ORDER BY t.paid_at, t.id), '[]'::jsonb) FROM public.job_boost_payments t
    WHERE t.payer_id = v_uid));
  \&$q$, '')
    ) AS x(ord, fn, pattern, replacement, flags) ORDER BY ord
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    CONTINUE WHEN v_def IS NULL OR position('public.job_boost_payments t' IN v_def) > 0;
    v_new := regexp_replace(v_def, r.pattern, r.replacement, r.flags);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'job boosts export: % has no payment_refunds section to go before', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$do$;
