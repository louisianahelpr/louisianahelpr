-- FTU-0270 (fix queue 12-03, Q3-12): "Finish posting your job" reached a poster who had already posted and paid.
--
-- A poster backs out of Stripe, picks up the draft and pays. The re-submit keeps the first job row because its
-- checkout session is still live, and when that session expires (~1 h later) the webhook nudges it: "isn't posted
-- yet ... you weren't charged", with a link that posts and pays a duplicate. claim_checkout_nudge only checked that
-- THIS row was open and never paid.
--
-- Now it also answers 'not_nudgeable' when the same poster has a job created after this one, within 24 hours of it,
-- in a listed or paid state (held, escrow, payout_pending, released) with the same title or the same category: that
-- job is the one they finished, so this one was superseded.
--
-- RESTATED FROM THE NEWEST CREATE (20261025170841_checkout_nudge.sql), verbatim except the block marked FTU-0270.
-- Replay-safe: CREATE OR REPLACE, REVOKE/GRANT restated.
-- Proof: src/test/pglite/checkoutNudgeSuperseded.pglite.mjs (3x). Guard: src/test/fixQueue1203/q3-12.test.tsx.

CREATE OR REPLACE FUNCTION public.claim_checkout_nudge(
  p_job_id uuid, p_user_id uuid, p_session_id text, p_owner_approved boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF p_job_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_args' USING ERRCODE = '22023';
  END IF;
  -- The hidden switch, decided for this poster, unless the owner approved
  -- this one job (checkout-nudge-backfill).
  IF NOT coalesce(p_owner_approved, false)
     AND NOT public.feature_enabled_for_user('checkout_nudge', p_user_id) THEN
    RETURN 'switch_off';
  END IF;
  -- Only the poster's own open job that was never paid: "finish posting"
  -- must be true when it lands.
  -- Lock the job row: a payment landing at the same moment cannot slip past
  -- the never-paid check (race class, scripts/check-race-class.mjs).
  PERFORM 1 FROM public.jobs j
   WHERE j.id = p_job_id
     AND j.customer_id = p_user_id
     AND j.status = 'open'
     AND coalesce(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_nudgeable';
  END IF;
  -- FTU-0270: the poster already re-posted this job and finished paying (a newer job of theirs, made within 24 hours
  -- of this one, with the same title or category, is listed or paid). Telling them it "isn't posted yet" is false.
  -- The newer job is read FOR SHARE (race class): its payment state cannot move under this decision.
  PERFORM 1
     FROM public.jobs this_job
     JOIN public.jobs newer
       ON newer.customer_id = this_job.customer_id
      AND newer.id <> this_job.id
      AND newer.created_at > this_job.created_at
      AND newer.created_at <= this_job.created_at + INTERVAL '24 hours'
      AND newer.payment_status IN ('escrow', 'payout_pending', 'released', 'held')
      AND (lower(btrim(newer.title)) = lower(btrim(this_job.title)) OR newer.category = this_job.category)
    WHERE this_job.id = p_job_id
    LIMIT 1
    FOR SHARE OF newer;
  IF FOUND THEN
    RETURN 'not_nudgeable';
  END IF;
  INSERT INTO public.job_checkout_nudges (job_id, user_id, stripe_session_id)
  VALUES (p_job_id, p_user_id, p_session_id)
  ON CONFLICT (job_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN 'duplicate';
  END IF;
  RETURN 'claimed';
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_checkout_nudge(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_checkout_nudge(uuid, uuid, text, boolean) TO service_role;

COMMENT ON FUNCTION public.claim_checkout_nudge(uuid, uuid, text, boolean) IS
  'Abandoned-checkout nudge: claims ONE job for the "Finish posting your job" notice. Answers switch_off, not_nudgeable (also when a newer job of the poster, made within 24 h with the same title or category, is listed or paid: FTU-0270), duplicate or claimed (row written; send now). p_owner_approved skips the checkout_nudge switch (checkout-nudge-backfill, one owner-approved job). service_role only.';
