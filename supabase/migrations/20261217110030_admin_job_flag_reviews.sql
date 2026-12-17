-- JOB-572 (Jobs deep audit 12-03, admin on report): Admin > Jobs "Mark Resolved" on a flagged job was saved only in
-- this browser's localStorage (safeStorage 'admin_resolved_job_flags'). The Flagged count, the Resolved tab and the
-- "An admin reviewed this job" banner differed per device and per admin, and the decision had no audit row (payout
-- holds had the same defect and moved to the server, Q764).
--
--   * public.admin_job_flag_reviews: one row per reviewed job (who, when). RLS on; admins read; nobody writes directly.
--   * public.admin_set_job_flag_review(p_job_id, p_reviewed): admin only; sets or clears the row and writes
--     admin_audit_log ('job_flag_reviewed' / 'job_flag_reopened') when it changes anything.
--
-- No money, notice or member-visible change. Replay-safe: IF NOT EXISTS, DROP POLICY IF EXISTS, CREATE OR REPLACE.
-- Proof: src/test/pglite/adminJobFlagReviews.pglite.mjs.

CREATE TABLE IF NOT EXISTS public.admin_job_flag_reviews (
  job_id uuid PRIMARY KEY REFERENCES public.jobs (id) ON DELETE CASCADE,
  reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_job_flag_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_job_flag_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admin_job_flag_reviews TO authenticated;
GRANT ALL ON TABLE public.admin_job_flag_reviews TO service_role;
DROP POLICY IF EXISTS "Admins read job flag reviews" ON public.admin_job_flag_reviews;
CREATE POLICY "Admins read job flag reviews" ON public.admin_job_flag_reviews
  FOR SELECT TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'));
COMMENT ON TABLE public.admin_job_flag_reviews IS
  'JOB-572: a flagged job an admin reviewed and marked fine (Admin > Jobs, Mark Resolved). Written only by admin_set_job_flag_review.';

CREATE OR REPLACE FUNCTION public.admin_set_job_flag_review(p_job_id uuid, p_reviewed boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_changed integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id) THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  IF COALESCE(p_reviewed, false) THEN
    INSERT INTO public.admin_job_flag_reviews (job_id, reviewed_by, reviewed_at)
    VALUES (p_job_id, v_uid, now())
    ON CONFLICT (job_id) DO NOTHING;
  ELSE
    DELETE FROM public.admin_job_flag_reviews WHERE job_id = p_job_id;
  END IF;
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  IF v_changed > 0 THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, CASE WHEN COALESCE(p_reviewed, false) THEN 'job_flag_reviewed' ELSE 'job_flag_reopened' END,
            'job', p_job_id::text, '{}'::jsonb);
  END IF;
  RETURN COALESCE(p_reviewed, false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_set_job_flag_review(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_job_flag_review(uuid, boolean) TO authenticated, service_role;

-- Q807: every public table carries the unconfirmed-email write gate (replay check "every public table keeps its
-- unconfirmed-email gate"); attach it to the new table.
DO $$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END $$;
