-- JOB-213 (Jobs deep audit 12-03): crew roster changes arrive live on both sides' cards.
--
-- Problem: a crew member's own stamps (on the way, arrived, done, the poster's confirms) live on
-- group_job_helpers, which was never in the supabase_realtime publication. The Working list's jobs binding is
-- helper_id=eq.<me>, which never matches a crew job (its helper_id is NULL), so a member's card did not move when the
-- poster confirmed them, and the poster's roster did not move when a member headed out, unless a notice happened to
-- be inserted for that viewer.
--
-- Decision: publish the table. Realtime delivers a row only to a subscriber whose RLS SELECT allows it ("Admins and
-- job participants can view group helpers", 20261026002027): the job's poster, its crew and admins, the same people
-- who can already read these rows. The table has no column-level grants, so a change event carries nothing a
-- participant cannot already select. The client binds it on its own channel (useActivityData, 'activity-crew').
-- Idempotent: a rerun (or a database where it is already published) does nothing.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_job_helpers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_job_helpers;
  END IF;
END
$$;
