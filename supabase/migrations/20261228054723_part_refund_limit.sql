-- A part refund that can never be paid is refused before the Helpr is asked (audit 12-27, MOQ-05).
--
-- rpc_open_refund_request took any part from $1 to a cent under the price. execute-dispute-split then refuses an agreed
-- part that is more than the payment can return (the card cost stays with the bank), and any part on a job a gift card
-- helped pay for. By then the Helpr had agreed, the poster had been told the money was on its way, and our team had to
-- finish it by hand.
--
-- NEW public.refund_request_part_limit(job): {most_cents, gift_card}, for the job's own poster only.
--   * gift_card: a gift card paid for some of the job (the split's own test: a redeemed or reserved card on the job).
--     No part can be asked for; "All of it" still can.
--   * most_cents: the largest part, in whole cents, that with its share of the rush fee still fits in what the payment
--     can return: what was charged, less the card cost, the one-time setup fee, and the tax on both (Q2082 (a)).
--     0 once ANY refund is recorded on the job (payment_refunds, a tip's included): the split then refuses to settle.
--     The real card cost is not known here (it differs by card and by pay-over-time), so the highest one Stripe takes
--     on a job checkout is used, 6% + 30c (highestPayInFourFeeCents): an amount this allows is never refused later.
--     Under $1 it is 0.
-- rpc_open_refund_request is restated from its newest CREATE, 20261109224952, with that check added to a part.
--
-- REPLAY-SAFETY: CREATE OR REPLACE only, same signature; grants restated.
-- Proof: src/test/pglite/moneyDeep1227.pglite.mjs, which also runs the split's own refund module against the limit.

SET lock_timeout = '3s';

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
BEGIN
  IF p_job_id IS NULL THEN RETURN NULL; END IF;
  PERFORM public.require_feature('refund_requests');
  SELECT j.budget, j.urgent_fee, j.customer_fee_amount, j.platform_fee_percent, j.sales_tax_amount, j.onboarding_fee_amount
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
  RETURN jsonb_build_object('most_cents', CASE WHEN v_most < 100 THEN 0 ELSE v_most END, 'gift_card', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.refund_request_part_limit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_request_part_limit(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_open_refund_request(
  p_job_id uuid,
  p_scope text,
  p_amount_cents integer,
  p_reason text
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_budget integer;
  v_amount integer;
  v_reason text;
  v_asked integer;
  v_id uuid;
  v_poster text;
  v_limit jsonb;
BEGIN
  PERFORM public.require_feature('refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR p_scope IS NULL OR p_scope NOT IN ('part', 'all') THEN
    RAISE EXCEPTION 'refund_request_invalid';
  END IF;

  -- Lock order jobs -> refund_requests (as every refund-request writer).
  SELECT j.id, j.title, j.customer_id, j.helper_id, j.budget
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'refund_request_job_not_found';
  END IF;
  -- Only the person who posted (and paid for) this job asks.
  IF v_uid IS DISTINCT FROM v_job.customer_id THEN
    RAISE EXCEPTION 'refund_request_not_poster' USING ERRCODE = '42501';
  END IF;
  PERFORM public.refund_request_assert_job_open(p_job_id);
  -- The Helpr must have the switch too (lh-authz-rls review): a Helpr it is
  -- off for cannot see or answer a request, so it would only freeze their pay
  -- and file a dispute against them two days later.
  IF NOT COALESCE(public.feature_enabled_for_user('refund_requests', v_job.helper_id), false) THEN
    RAISE EXCEPTION 'refund_request_helpr_not_enabled' USING ERRCODE = '42501';
  END IF;

  -- One LIVE request per job, not just one 'open' one (both reviews,
  -- 2026-10-21): a come-back offered or accepted, a decline not yet filed and
  -- an agreement not yet settled all still hold the money for the first ask.
  IF EXISTS (SELECT 1 FROM public.refund_requests r
              WHERE r.job_id = p_job_id
                AND public.refund_request_is_live(r.status, r.dispute_id)) THEN
    RAISE EXCEPTION 'refund_request_already_open';
  END IF;
  SELECT count(*) INTO v_asked FROM public.refund_requests r WHERE r.job_id = p_job_id;
  IF v_asked >= 3 THEN
    RAISE EXCEPTION 'refund_request_limit';
  END IF;

  -- THE AMOUNT IS THE SERVER'S. The price is read from the job here; 'all' is
  -- the whole price whatever the client sent; 'part' must be at least $1 and
  -- less than the price. The shares the split moves are derived from these
  -- two stored figures when the Helpr agrees.
  v_budget := round(COALESCE(v_job.budget, 0) * 100)::integer;
  IF v_budget <= 0 THEN
    RAISE EXCEPTION 'refund_request_no_price';
  END IF;
  IF p_scope = 'all' THEN
    v_amount := v_budget;
  ELSE
    IF p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents >= v_budget THEN
      RAISE EXCEPTION 'refund_request_amount_invalid';
    END IF;
    -- MOQ-05: an amount the payment could never give back is refused here, before the Helpr is asked.
    v_limit := public.refund_request_part_limit(p_job_id);
    IF (v_limit->>'gift_card')::boolean THEN
      RAISE EXCEPTION 'refund_request_part_on_gift_job';
    END IF;
    IF p_amount_cents > (v_limit->>'most_cents')::integer THEN
      RAISE EXCEPTION 'refund_request_part_too_much';
    END IF;
    v_amount := p_amount_cents;
  END IF;

  v_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_reason) < 15 THEN
    RAISE EXCEPTION 'refund_request_needs_reason';
  END IF;
  IF char_length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'refund_request_reason_too_long';
  END IF;

  INSERT INTO public.refund_requests
    (job_id, requester_id, responder_id, refund_scope, amount_cents, budget_cents, reason, answer_by)
  VALUES
    (p_job_id, v_uid, v_job.helper_id, p_scope, v_amount, v_budget, v_reason, now() + interval '2 days')
  RETURNING id INTO v_id;

  SELECT public.member_display_name(p.full_name, 'The person who posted it') INTO v_poster
    FROM public.profiles p WHERE p.user_id = v_uid;
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (
    v_job.helper_id, p_job_id,
    'Refund request',
    format('%s asked for %s back on "%s". Answer within 2 days, or our team decides.',
           COALESCE(v_poster, 'The person who posted it'),
           public.refund_request_dollars(v_amount),
           COALESCE(v_job.title, 'your job')),
    'payment',
    '/jobs?job=' || p_job_id::text
  );

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.rpc_open_refund_request(uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_open_refund_request(uuid, text, integer, text) TO authenticated, service_role;
