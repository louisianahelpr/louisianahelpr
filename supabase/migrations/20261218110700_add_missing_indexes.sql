-- Cover the two foreign keys the Supabase performance advisor flags as unindexed (2026-12-18).
-- Replay-safe: guarded on table/column existence, CREATE INDEX IF NOT EXISTS.
DO $$
BEGIN
  IF to_regclass('public.admin_job_flag_reviews') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='admin_job_flag_reviews' AND column_name='reviewed_by') THEN
    CREATE INDEX IF NOT EXISTS admin_job_flag_reviews_reviewed_by_idx
      ON public.admin_job_flag_reviews (reviewed_by);
  END IF;
  IF to_regclass('public.store_review_switch_grants') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='store_review_switch_grants' AND column_name='granted_by') THEN
    CREATE INDEX IF NOT EXISTS store_review_switch_grants_granted_by_idx
      ON public.store_review_switch_grants (granted_by);
  END IF;
END $$;
