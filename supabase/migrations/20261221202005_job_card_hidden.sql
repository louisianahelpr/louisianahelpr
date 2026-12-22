-- JOB-211 (audit 12-21): the cards a member hides on Jobs (finished or cancelled ones only) follow the account.
-- They lived in one browser's localStorage, so a new phone or a reinstall brought every hidden card back.
-- A row is a list-view preference: it changes nothing about the job, its money, or what the other side sees.
-- jobs_list: which list hid it ('posted' = my posts, 'working' = jobs I applied to), so "Show hidden" clears one list only.
-- The member reads, adds and removes their own rows; nobody else can see them. Replay-safe.
CREATE TABLE IF NOT EXISTS public.job_card_hidden (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  jobs_list text NOT NULL CHECK (jobs_list IN ('posted', 'working')),
  hidden_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, jobs_list, job_id)
);
CREATE INDEX IF NOT EXISTS job_card_hidden_job_idx ON public.job_card_hidden (job_id);

ALTER TABLE public.job_card_hidden ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_card_hidden FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.job_card_hidden TO authenticated;
GRANT INSERT (user_id, job_id, jobs_list) ON public.job_card_hidden TO authenticated;
GRANT ALL ON public.job_card_hidden TO service_role;

DROP POLICY IF EXISTS job_card_hidden_read_own ON public.job_card_hidden;
CREATE POLICY job_card_hidden_read_own ON public.job_card_hidden
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS job_card_hidden_add_own ON public.job_card_hidden;
CREATE POLICY job_card_hidden_add_own ON public.job_card_hidden
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS job_card_hidden_remove_own ON public.job_card_hidden;
CREATE POLICY job_card_hidden_remove_own ON public.job_card_hidden
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- Every member table carries the same write gate.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
