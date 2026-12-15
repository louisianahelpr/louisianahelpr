-- DEC-520 (Declutter deep audit 12-03; owner "fix all, use your picks" 12-15): "Move it to my place" (GROW-5) books an
-- ordinary moving job that sends a Helpr to the seller's home or porch to collect the item for the buyer, and the
-- seller was never told (spec A9 lane default, "owner to confirm").
--
-- The pick (the second checker's corrected fix): keep 'move'. The seller is told once, when the moving job is first
-- linked to the order. The job's description gets the pickup day and time, and says the address and pickup code come
-- in the job chat after hire; the seller's address is NEVER written into the job (an open job is shown to every Helpr;
-- address-private rule, owner 11-20: a street address only after accepting). The buyer's Add a Helpr card says to
-- send the address and code to the hired Helpr (src/components/declutter/DeclutterAddHelpr.tsx).
--
-- declutter_link_setup_job is restated from 20261209180500_declutter_addons_q4_49.sql, changing only the lines marked
-- CHANGED 20261215092000. MONEY: none (no amount, no status, no payment read changes). AUTHZ: unchanged; grants
-- restated. REPLAY-SAFE: CREATE OR REPLACE only.
-- Proof: src/test/pglite/moveJobTellsSeller.pglite.mjs (3x replay; NEW_MIGRATION=skip red) and
-- src/test/dec520MoveJobTellsSeller.test.ts.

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
  -- CHANGED 20261215092000 (DEC-520): a new link of a moving job tells the seller (read after the link, never a gate).
  v_category text;
  v_new integer;
  v_seller uuid;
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
  -- CHANGED 20261215092000 (DEC-520): "Move it to my place" sends a Helpr to the seller's to collect the item for the
  -- buyer. The seller is told once, when that job is first linked, so a stranger at the door is expected. The notice
  -- names the item only (no address, no code: the buyer hands those to the hired Helpr in the job chat). A failed
  -- notice never stops the link.
  -- The category is read only here, after the link: it gates no link (a re-picked category still links).
  GET DIAGNOSTICS v_new = ROW_COUNT;
  SELECT jc.category INTO v_category FROM public.jobs jc WHERE jc.id = p_job_id FOR SHARE;
  IF v_new = 1 AND v_category = 'moving' THEN
    BEGIN
      SELECT o.seller_id INTO v_seller FROM public.declutter_orders o WHERE o.id = p_order_id;
      PERFORM public.declutter_notice_ref(p_order_id);
      PERFORM public.declutter_notify(v_seller, 'declutter_pickups', 'A Helpr may pick up for the buyer',
        format('The buyer posted a job for a Helpr to pick up %s and move it for them. If a Helpr comes, hand it over as usual: they''ll have the buyer''s pickup code.',
               public.declutter_order_items_named(p_order_id)),
        '/declutter?tab=selling', v_uid);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_link_setup_job: seller notice for order % not sent: %', p_order_id, SQLERRM;
    END;
  END IF;
  SELECT l.order_id INTO v_cur FROM public.declutter_order_jobs l WHERE l.job_id = p_job_id;
  RETURN v_cur = p_order_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_link_setup_job(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_link_setup_job(uuid, uuid) TO authenticated, service_role;
