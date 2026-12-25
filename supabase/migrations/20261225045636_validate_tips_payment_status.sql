-- Validate tips_payment_status_valid. 20260902054140 had validated it;
-- 20261222200101_tip_waits_for_the_bank dropped it and re-added it NOT VALID
-- to widen the list, and nothing validated it again. db-deploy's "every public
-- constraint is validated" step has been red since (runs 51677313862,
-- 51704637654). Live 2026-12-25: tips holds 28 paid, 3 failed and 1 pending
-- row, so 0 violators and the scan is 32 rows. Replay-safe: runs only when the
-- constraint exists unvalidated.

DO $$
BEGIN
  IF EXISTS (
       SELECT 1 FROM pg_constraint
        WHERE conrelid = to_regclass('public.tips')
          AND conname = 'tips_payment_status_valid'
          AND NOT convalidated
     ) THEN
    ALTER TABLE public.tips VALIDATE CONSTRAINT tips_payment_status_valid;
  END IF;
END $$;
