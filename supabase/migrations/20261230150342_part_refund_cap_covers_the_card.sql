-- A part refund stops where our fee still pays the card cost (audit 12-27, MOQ-06; owner 2026-12-30, question 25: yes).
--
-- An agreed part refund returns exactly what was asked, and our fee is taken only on what the Helpr keeps, while the card
-- cost was paid on the whole charge. $96 back of a $100 job left us $2.10 short; the loss started at $75.06. The most a
-- part can ask for is now the largest amount whose fee still covers the card cost: $75.05 of $100. "All of it" is
-- untouched (it keeps the card cost from the refund itself).
--
--   * refund_request_part_limit is restated from its newest CREATE, 20261228054723, with that cap after its own limits
--     and one more answer, covers_card: true when this cap is what set most_cents, so the sheet can say why.
--     rpc_open_refund_request already refuses anything above most_cents, so it is not restated.
--   * NEW refund_request_kept_fee_cents: our fee on what is kept after a refund, the split's own sum
--     (jobHelprCommissionDollars on the price and the rush fee kept). Server only.
--   * The card cost is counted at the card rate, 2.9% + 30c. A foreign card costs about 1.5% more, which is not known
--     here. Pay in 4 can't be used on a job priced this way (create-payment refuses it).
--   * Jobs that exist keep the rule they started with: platform_settings.part_refund_cap_from is the moment this first
--     runs, and only a job posted from then on has the cap (jobs.created_at is the server's own).
-- Prod, read 2026-12-30: 0 refund requests so far.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS, the moment is written once (WHERE it is null), CREATE OR REPLACE, grants
-- restated. Proof: src/test/pglite/partRefundCap1230.pglite.mjs, against the split's own fee modules.

SET lock_timeout = '3s';

ALTER TABLE public.platform_settings ADD COLUMN IF NOT EXISTS part_refund_cap_from timestamptz;
COMMENT ON COLUMN public.platform_settings.part_refund_cap_from IS
  'Jobs posted from this moment on cap a part refund where our fee still pays the card cost (20261230150342). Never moved.';
UPDATE public.platform_settings SET part_refund_cap_from = now() WHERE part_refund_cap_from IS NULL;

CREATE OR REPLACE FUNCTION public.refund_request_kept_fee_cents(
  p_price_cents bigint, p_rush_cents bigint, p_back_cents bigint,
  p_flat_cents numeric, p_percent numeric, p_poster_flat_cents numeric
)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN p_poster_flat_cents IS NOT NULL THEN 0 -- the poster paid the fee; the Helpr pays none
    ELSE public.helpr_flat_fee_cents(
      (p_price_cents - p_back_cents)
        + (p_rush_cents - public.refund_request_rush_back_cents(p_rush_cents::integer, p_back_cents::integer, p_price_cents::integer)),
      p_percent, p_flat_cents)
  END
$fn$;
REVOKE ALL ON FUNCTION public.refund_request_kept_fee_cents(bigint, bigint, bigint, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_request_kept_fee_cents(bigint, bigint, bigint, numeric, numeric, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.refund_request_part_limit(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_job record;
  v_price bigint;
  v_rush bigint;
  v_fee bigint;
  v_tax bigint;
  v_setup bigint;
  v_paid bigint;
  v_kept bigint;
  v_most bigint;
  v_charged bigint;
  v_from timestamptz;
  v_need bigint;
  v_lo bigint;
  v_hi bigint;
  v_mid bigint;
  v_covers boolean := false;
BEGIN
  IF p_job_id IS NULL THEN RETURN NULL; END IF;
  PERFORM public.require_feature('refund_requests');
  SELECT j.budget, j.urgent_fee, j.customer_fee_amount, j.platform_fee_percent, j.sales_tax_amount, j.onboarding_fee_amount,
         j.created_at, j.helper_fee_flat_cents, j.helper_fee_percent, j.poster_fee_flat_cents
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
     AND j.customer_id = (SELECT auth.uid());
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF EXISTS (SELECT 1 FROM public.gift_cards g
              WHERE g.job_id = p_job_id AND g.status IN ('redeemed', 'reserved')) THEN
    RETURN jsonb_build_object('most_cents', 0, 'gift_card', true);
  END IF;
  -- Any refund already on the job, a tip's too: execute-dispute-split (6c) reads every one as money another path moved
  -- and refuses the whole split, whatever is left on the payment.
  IF EXISTS (SELECT 1 FROM public.payment_refunds r WHERE r.job_id = p_job_id) THEN
    RETURN jsonb_build_object('most_cents', 0, 'gift_card', false);
  END IF;

  v_price := GREATEST(0, round(COALESCE(v_job.budget, 0) * 100));
  v_rush  := GREATEST(0, round(COALESCE(v_job.urgent_fee, 0) * 100));
  v_fee   := GREATEST(0, round(COALESCE(v_job.customer_fee_amount, 0) * 100));
  v_tax   := GREATEST(0, round(COALESCE(v_job.sales_tax_amount, 0) * 100));
  v_setup := GREATEST(0, round(COALESCE(v_job.onboarding_fee_amount, 0) * 100));
  v_paid  := v_price + v_rush + v_fee + v_tax + v_setup;
  v_charged := v_paid;
  -- The card cost: the larger of what the poster paid towards it (cardCostFeeCents) and the most Stripe keeps.
  v_kept := GREATEST(CASE WHEN v_job.platform_fee_percent = 0 THEN v_fee ELSE 0 END, round(v_paid * 0.06)::bigint + 30) + v_setup;
  IF v_tax > 0 AND v_paid > v_tax THEN
    v_kept := v_kept + LEAST(v_tax, ceil(v_kept * v_tax / (v_paid - v_tax)::numeric)::bigint);
  END IF;
  v_paid := GREATEST(0, v_paid - v_kept); -- what the payment can return at most
  IF v_price <= 0 THEN RETURN jsonb_build_object('most_cents', 0, 'gift_card', false); END IF;

  v_most := LEAST(v_price - 1, v_paid * v_price / (v_price + v_rush) + 1);
  -- The rush share is rounded to the cent, so start one cent high and step down to what fits.
  WHILE v_most > 0 AND v_most + public.refund_request_rush_back_cents(v_rush::integer, v_most::integer, v_price::integer) > v_paid LOOP
    v_most := v_most - 1;
  END LOOP;

  -- CHANGED (owner 2026-12-30, question 25): what the Helpr keeps must still carry a fee that pays the card cost. Only on
  -- a job posted since this rule went live and paid under today's flat fee (create-payment stamps every one); an older
  -- job keeps the limit above.
  SELECT s.part_refund_cap_from INTO v_from FROM public.platform_settings s ORDER BY s.id LIMIT 1;
  IF v_from IS NOT NULL AND v_job.created_at >= v_from AND v_job.helper_fee_flat_cents IS NOT NULL THEN
    -- The card cost at the card rate (stripeProcessingCostCents: 2.9% + 30c of the charge), less what the poster paid towards it.
    v_need := round(v_charged * 0.029)::bigint + 30 - v_fee;
    IF public.refund_request_kept_fee_cents(v_price, v_rush, 0, v_job.helper_fee_flat_cents, v_job.helper_fee_percent, v_job.poster_fee_flat_cents) >= v_need
       AND public.refund_request_kept_fee_cents(v_price, v_rush, v_most, v_job.helper_fee_flat_cents, v_job.helper_fee_percent, v_job.poster_fee_flat_cents) < v_need THEN
      -- The fee only falls as the refund grows: the largest refund whose fee still covers it, by halving.
      v_lo := 0;
      v_hi := v_most;
      WHILE v_hi - v_lo > 1 LOOP
        v_mid := (v_lo + v_hi) / 2;
        IF public.refund_request_kept_fee_cents(v_price, v_rush, v_mid, v_job.helper_fee_flat_cents, v_job.helper_fee_percent, v_job.poster_fee_flat_cents) >= v_need THEN
          v_lo := v_mid;
        ELSE
          v_hi := v_mid;
        END IF;
      END LOOP;
      v_most := v_lo;
      v_covers := true;
    END IF;
  END IF;
  RETURN jsonb_build_object('most_cents', CASE WHEN v_most < 100 THEN 0 ELSE v_most END, 'gift_card', false, 'covers_card', v_covers);
END;
$fn$;
REVOKE ALL ON FUNCTION public.refund_request_part_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_request_part_limit(uuid) TO authenticated, service_role;
