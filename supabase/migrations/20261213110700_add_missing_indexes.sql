-- Supabase performance advisor 2026-12-13: job_visits.cancelled_by is an unindexed FK
-- (job_visits_cancelled_by_fkey references auth.users). Add a covering index.
CREATE INDEX IF NOT EXISTS job_visits_cancelled_by_idx ON public.job_visits (cancelled_by);
