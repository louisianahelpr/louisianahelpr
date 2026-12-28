-- Review of 8858d68e05 (JWO-05): a crew's poster was never reminded to confirm an arrival the phone couldn't prove.
-- arrival-confirm-reminder read jobs with a helper_id, and a crew has none (each member checks in on their own roster
-- row), so a member who checked in with location off could wait for "Confirm they've arrived" for good, and can't mark
-- their part done without it.
--
-- The function now reads the roster too. Its stages are claimed per MEMBER, so two members of one crew are each asked
-- about, and this is that ledger: the crew's twin of job_arrival_confirm_nudges, which is keyed by job. A member who
-- leaves the crew takes their row with them.
--
-- Server only: RLS on, no policy, no client grant (as job_arrival_confirm_nudges, 20260915070651). REPLAY-SAFE.
CREATE TABLE IF NOT EXISTS public.crew_arrival_confirm_nudges (
  slot_id         uuid PRIMARY KEY REFERENCES public.group_job_helpers(id) ON DELETE CASCADE,
  first_sent_at   timestamptz,
  second_sent_at  timestamptz,
  escalated_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.crew_arrival_confirm_nudges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crew_arrival_confirm_nudges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crew_arrival_confirm_nudges TO service_role;
-- Q807: writes from an unconfirmed email are refused on every public table.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
COMMENT ON TABLE public.crew_arrival_confirm_nudges IS
  'Which arrival-confirm reminders have gone out per crew member (JWO-05). Written only by arrival-confirm-reminder (service role).';
