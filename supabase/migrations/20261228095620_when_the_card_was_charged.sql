-- PRO-07 (audit 2026-12-27): a receipt's "Paid on" was the day the job was finished or cancelled, because nothing stored
-- the day the card was charged. A job paid on Oct 27 and finished on Nov 13 got a receipt 17 days late, and one paid in
-- December and finished in January landed in the wrong year.
--
-- jobs.card_charged_at is stamped the moment the payment is taken (payment_status becomes 'escrow': a checkout paid, a
-- held card captured at the hire, a bank payment that arrived, a recurring visit charged, a gift card that covered it
-- all). A later chargeback that is won, or a cancel that is undone, puts the job back in 'escrow' without a new charge,
-- so the first day stands. A job refunded and paid for again gets the new day.
-- Older jobs have no day: their receipts say "Finished on" or "Cancelled on" instead of "Paid on".
--
-- Server-owned: the trigger keeps whatever a member sends out of it.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, trigger dropped and made again. MONEY: no amount changes.
-- Proof: src/test/pglite/giftsAndCharges1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS card_charged_at timestamptz;
COMMENT ON COLUMN public.jobs.card_charged_at IS
  'PRO-07: when the payment for this job was taken. Stamped by jobs_stamp_card_charged_at; NULL on jobs paid before 2026-12-28.';

CREATE OR REPLACE FUNCTION public.jobs_stamp_card_charged_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO public, pg_temp
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.card_charged_at := CASE WHEN NEW.payment_status = 'escrow' THEN now() END;
    RETURN NEW;
  END IF;
  NEW.card_charged_at := OLD.card_charged_at;
  IF NEW.payment_status = 'escrow'
     AND OLD.payment_status IS DISTINCT FROM 'escrow'
     AND COALESCE(OLD.payment_status, '') NOT IN ('chargeback', 'cancelling', 'payout_pending', 'released') THEN
    NEW.card_charged_at := now();
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_stamp_card_charged_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_stamp_card_charged_at ON public.jobs;
CREATE TRIGGER trg_jobs_stamp_card_charged_at
  BEFORE INSERT OR UPDATE OF payment_status, card_charged_at ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_stamp_card_charged_at();

-- Columns are granted one by one on jobs: without this a read naming the new column fails (42501).
SELECT public.sync_jobs_select_grants();
