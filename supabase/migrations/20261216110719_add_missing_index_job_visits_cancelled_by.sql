-- Add missing index on job_visits.cancelled_by FK
-- Flagged by Supabase performance advisor (unindexed_foreign_keys) on 2026-12-16
CREATE INDEX IF NOT EXISTS job_visits_cancelled_by_idx
  ON public.job_visits (cancelled_by);
