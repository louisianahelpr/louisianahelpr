-- DECLUTTER ADD-ONS: A VOIDED HAUL-AWAY PUTS ITEMS BACK, A BUYER-SIDE REFUND TELLS THE BUYER THEIR HELPR JOB IS
-- STILL BOOKED, AND THE PAYMENT-SUCCESS RETRY CAN LINK A JUST-PAID SETUP JOB (fix queue 12-03, Q4-49).
--
-- 1. DEC-535. trg_declutter_haul_away_job_refunded fired only on payment_status 'refunded'. A haul-away job cancelled
--    before its card hold was captured gets payment_status 'cancelled' from void-cancelled-payments (the hold is
--    voided, nothing was charged), so its items stayed off sale with no notice until the sweep's part C put them back
--    7 days later. The trigger now also fires on 'cancelled', and the function (newest body 20261203155736, verbatim
--    otherwise) says "cancelled, nothing was charged" instead of "refunded in full" when that is what happened. A
--    'cancelled' job whose cancellation fee was kept (cancellation_fee_status 'charged': a gift-funded job cancelled
--    late keeps the fee from the gift) gets a neutral "was cancelled" line that names no money (review of Q4-49).
--
-- 2. DEC-527. Only a seller-fault refund (fee_policy full_seller_pays_fee) did anything to an "Add a Helpr" setup job
--    linked to the order (declutter_refund_cancels_setup_jobs). On every other refund that ends the order (the buyer
--    cancelled or didn't show, an admin call, a full refund request, damage on delivery, a delivery never booked...),
--    the paid setup job stayed booked and nobody told the buyer, so a Helpr could show up for an item that went back.
--    New AFTER INSERT trigger on declutter_refunds: for those reasons, each linked setup job that is still booked
--    (open / accepted / in progress / fix asked, not marked done, money held) gets one notice to its poster (the
--    buyer). Nothing is cancelled: the buyer decides. Refunds that leave the order standing (a duplicate or
--    superseded payment, an amount mismatch, a restarted checkout, a part refund) tell nobody, and so does a refund
--    after an earlier one already ended the order (e.g. 'order_closed', a late payment): one notice per job. Never blocks the
--    refund: the same sub-block + log_cron_defect pattern as A10.
--
-- 3. DEC-539. PaymentSuccess's second link try (Q1942, useTellPendingSetupLink) runs after Stripe returns, when the
--    job is usually already funded, and declutter_link_setup_job refused every funded job (job_already_funded), so
--    the retry could never work. Newest body (20261017073146) verbatim, except it now also takes a job whose money is
--    held ('escrow') when the caller posted it in the last 2 hours and it has no link yet (the ON CONFLICT below
--    keeps one link per job). Every other paid state is still refused.
--
-- Replay-safe: CREATE OR REPLACE of the same signatures, DROP TRIGGER IF EXISTS before each CREATE TRIGGER, grants
-- restated as the newest files left them.

CREATE OR REPLACE FUNCTION public.declutter_haul_away_job_refunded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_status text;
  -- DEC-535: a voided hold (payment 'cancelled', no fee kept) charged nothing; a refund gave it all back. A
  -- 'cancelled' job whose cancellation fee was kept (a gift-funded job cancelled late keeps the fee from the gift,
  -- void-cancelled-payments Q1806) is neither: it gets a neutral line that names no money.
  v_voided boolean := NEW.payment_status::text = 'cancelled' AND COALESCE(NEW.cancellation_fee_status::text, '') <> 'charged';
  v_fee_kept boolean := NEW.payment_status::text = 'cancelled' AND COALESCE(NEW.cancellation_fee_status::text, '') = 'charged';
BEGIN
  BEGIN
    FOR r IN
      SELECT h.item_id, h.prior_status FROM public.declutter_haul_aways h
       WHERE h.job_id = NEW.id ORDER BY h.item_id
    LOOP
      SELECT i.status INTO v_status FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id AND h.job_id = NEW.id FOR UPDATE;
      DELETE FROM public.declutter_haul_aways WHERE item_id = r.item_id AND job_id = NEW.id;
      IF NOT FOUND THEN
        CONTINUE;  -- moved by a concurrent undo meanwhile
      END IF;
      IF v_status = 'ended' AND r.prior_status = 'live'
         AND (SELECT count(*) FROM public.declutter_item_photos ph WHERE ph.item_id = r.item_id) BETWEEN 1 AND 12 THEN
        UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = r.item_id;
        PERFORM public.declutter_notify(i.seller_id, 'declutter_listings', 'Back on sale',
          CASE WHEN v_voided
            THEN format('Your haul-away job was cancelled and nothing was charged, so "%s" is back on sale. If it is gone, take it down in My listings.', i.title)
            WHEN v_fee_kept
            THEN format('Your haul-away job was cancelled, so "%s" is back on sale. If it is gone, take it down in My listings.', i.title)
            ELSE format('Your haul-away job was refunded in full, so "%s" is back on sale. If it is gone, take it down in My listings.', i.title) END,
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      ELSIF v_status = 'ended' AND r.prior_status = 'live' THEN
        -- It was for sale before, but it cannot go back without the 1-12
        -- photos a listing needs (DEC-518): say so (lh-silent-failure review of
        -- bf3cd5730 #4), never leave the seller guessing.
        PERFORM public.declutter_notify(i.seller_id, 'declutter_listings', CASE WHEN v_voided OR v_fee_kept THEN 'Haul-away cancelled' ELSE 'Haul-away refunded' END,
          CASE WHEN v_voided
            THEN format('Your haul-away job was cancelled and nothing was charged. "%s" stays off sale until it has a photo.', i.title)
            WHEN v_fee_kept
            THEN format('Your haul-away job was cancelled. "%s" stays off sale until it has a photo.', i.title)
            ELSE format('Your haul-away job was refunded in full. "%s" stays off sale until it has a photo.', i.title) END,
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- The refund must land: record why the items were not put back, keep them as they were.
    -- A seed (test) job's failure is logged under a '-seed' source, which
    -- never pages (lh-silent-failure review of bf3cd5730 #5).
    PERFORM public.log_cron_defect(
      'declutter_haul_away_job_refunded' || CASE WHEN COALESCE((to_jsonb(NEW) ->> 'is_seed')::boolean, false) THEN '-seed' ELSE '' END,
      NEW.id::text,
      format('could not put the haul-away items of refunded job %s back on sale: %s (%s)', NEW.id, SQLERRM, SQLSTATE));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_haul_away_job_refunded() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_job_refunded() TO service_role;

DROP TRIGGER IF EXISTS trg_declutter_haul_away_job_refunded ON public.jobs;
CREATE TRIGGER trg_declutter_haul_away_job_refunded
  AFTER UPDATE OF payment_status, status ON public.jobs
  FOR EACH ROW
  WHEN (NEW.payment_status::text IN ('refunded', 'cancelled') AND NEW.status::text IN ('completed', 'disputed', 'cancelled')
        AND (OLD.payment_status IS DISTINCT FROM NEW.payment_status OR OLD.status IS DISTINCT FROM NEW.status))
  EXECUTE FUNCTION public.declutter_haul_away_job_refunded();

-- DEC-527: a refund that ends the order, not the seller's fault, tells the buyer a linked setup job is still booked.
CREATE OR REPLACE FUNCTION public.declutter_refund_tells_setup_booked()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  j record;
BEGIN
  IF NEW.order_id IS NULL OR NEW.fee_policy = 'full_seller_pays_fee'
     -- Refunds that leave the order standing (another payment of the same order, a part refund): nothing to say.
     OR NEW.reason IN ('superseded', 'duplicate_payment', 'amount_mismatch', 'buyer_restarted_checkout', 'refund_request_part') THEN
    RETURN NULL;
  END IF;
  BEGIN
    -- An earlier refund of this order already ended it and told the buyer (a late payment refunded on a closed
    -- order, 'order_closed', comes after it): one notice per job, not one per refund (review of Q4-49). Read inside
    -- the sub-block so a failed read never blocks the refund.
    IF EXISTS (SELECT 1 FROM public.declutter_refunds r
                WHERE r.order_id = NEW.order_id AND r.id <> NEW.id
                  AND r.reason NOT IN ('superseded', 'duplicate_payment', 'amount_mismatch', 'buyer_restarted_checkout', 'refund_request_part')) THEN
      RETURN NULL;
    END IF;
    FOR j IN
      SELECT jb.id, jb.title, jb.customer_id
        FROM public.declutter_order_jobs l
        JOIN public.jobs jb ON jb.id = l.job_id
       WHERE l.order_id = NEW.order_id AND l.purpose = 'setup'
         AND jb.status::text IN ('open', 'accepted', 'in_progress', 'revision_requested')
         AND jb.helper_completed_at IS NULL
         AND COALESCE(jb.payment_status::text, 'unpaid') = 'escrow'
       ORDER BY jb.id
       -- Race-class rule: the job's state decides the notice, so the read holds the row (a cancel that holds it FOR
       -- UPDATE finishes first). lock_timeout 1s: a held row is logged below, never a stalled refund.
       FOR SHARE OF jb
    LOOP
      PERFORM public.declutter_notify(j.customer_id, 'info', 'Your Helpr job is still booked',
        format('Your Declutter order is being refunded, but "%s" is still booked. If you don''t need it now, cancel it from the job.', COALESCE(j.title, 'your setup job')),
        '/jobs?job=' || j.id::text);
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- The refund always lands, whatever happens to the notice.
    PERFORM public.log_cron_defect(
      'declutter_refund_tells_setup_booked' || CASE WHEN NEW.is_seed THEN '-seed' ELSE '' END, NEW.id::text,
      format('could not tell the buyer of Declutter refund %s that a setup job is still booked: %s (%s)', NEW.id, SQLERRM, SQLSTATE));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_refund_tells_setup_booked() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refund_tells_setup_booked() TO service_role;

DROP TRIGGER IF EXISTS trg_declutter_refund_tells_setup_booked ON public.declutter_refunds;
CREATE TRIGGER trg_declutter_refund_tells_setup_booked
  AFTER INSERT ON public.declutter_refunds
  FOR EACH ROW
  WHEN (NEW.fee_policy <> 'full_seller_pays_fee')
  EXECUTE FUNCTION public.declutter_refund_tells_setup_booked();

-- DEC-539: newest body 20261017073146 verbatim, but a just-paid job of the caller's with no link yet is taken too.
CREATE OR REPLACE FUNCTION public.declutter_link_setup_job(p_order_id uuid, p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_cur uuid;
  v_payment text;
  v_created timestamptz;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_add_helpr');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Already done: the caller's own job, already linked to the caller's own
  -- order. Answered yes BEFORE the job-state checks, because Post a Job links
  -- again before every retry of a payment hand-off whose answer was lost, and
  -- by then the job may be funded (a gift card settles inside the job checkout)
  -- (lh-money-escrow review of 4f45a073f #4, the haul-away rule). Changes
  -- nothing. '=' only: a NULL id never matches.
  IF EXISTS (SELECT 1 FROM public.declutter_order_jobs l
               JOIN public.jobs j ON j.id = l.job_id AND j.customer_id = v_uid
               JOIN public.declutter_orders o ON o.id = l.order_id AND o.buyer_id = v_uid
              WHERE l.job_id = p_job_id AND l.order_id = p_order_id
                FOR SHARE) THEN
    RETURN true;
  END IF;
  -- FOR SHARE: the ownership reads decide the write (race-class rule).
  SELECT j.payment_status, j.created_at INTO v_payment, v_created FROM public.jobs j
   WHERE j.id = p_job_id AND j.customer_id = v_uid AND j.status = 'open'
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not your open job' USING ERRCODE = '42501';
  END IF;
  -- An ALLOWLIST of never-paid states (lh-money-escrow review of 4f45a073f
  -- #3): anything else (payout_pending, released, refunded, cancelling,
  -- chargeback, an unknown value) is refused.
  -- DEC-539 (fix queue 12-03): PLUS a job whose money is held ('escrow') that
  -- the caller posted in the last 2 hours: PaymentSuccess's retry (Q1942) runs
  -- after Stripe returns, when the job is already funded. A job linked to
  -- another order is still never moved (ON CONFLICT below).
  IF COALESCE(v_payment, 'unpaid') NOT IN ('unpaid', 'abandoned', 'failed')
     AND NOT (v_payment = 'escrow' AND v_created > now() - interval '2 hours') THEN
    RAISE EXCEPTION 'job_already_funded' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_orders o
                  WHERE o.id = p_order_id AND o.buyer_id = v_uid
                    AND (o.status = 'paid'
                         OR (o.status = 'handed_over' AND COALESCE(o.handed_over_at, o.paid_at, '-infinity'::timestamptz) >= now() - interval '30 days'))
                    -- A seller who can no longer sell: no new link (review #2).
                    AND NOT public.declutter_seller_out(o.seller_id)
                  FOR SHARE) THEN
    RETURN false;
  END IF;
  INSERT INTO public.declutter_order_jobs (job_id, order_id, purpose)
  VALUES (p_job_id, p_order_id, 'setup')
  ON CONFLICT (job_id) DO NOTHING;
  SELECT l.order_id INTO v_cur FROM public.declutter_order_jobs l WHERE l.job_id = p_job_id;
  RETURN v_cur = p_order_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_link_setup_job(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_link_setup_job(uuid, uuid) TO authenticated, service_role;
