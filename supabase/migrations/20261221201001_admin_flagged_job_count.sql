-- JOB-582 (audit 12-21): a job asking for payment off Helpr is a failed automatic check, and nothing told an admin.
-- The Jobs number in the admin rail was "new jobs since you looked"; the flags were worked out in the browser, only once
-- Jobs was open. This counts them on the server: real (not is_seed) jobs that are still live (open, accepted, in
-- progress), carry a moderation flag, and no admin has marked reviewed (admin_job_flag_reviews).
--
-- The rules mirror detectFlags in src/components/admin/adminJobs/adminJobsHelpers.ts, minus "Date needed is in the past",
-- which is about the calendar and not about what the poster wrote. src/test/flaggedJobCountMatchesScreen1221.test.ts
-- keeps the two in step.

CREATE OR REPLACE FUNCTION public.admin_flagged_job_count()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM (
    SELECT j.*,
           lower(COALESCE(j.title, '') || ' ' || COALESCE(j.description, '')) AS words,
           regexp_replace(COALESCE(j.description, ''), '[^a-zA-Z]', '', 'g') AS letters
    FROM public.jobs j
    WHERE j.is_seed IS NOT TRUE
      AND j.status::text IN ('open', 'accepted', 'in_progress')
  ) f
  WHERE NOT EXISTS (SELECT 1 FROM public.admin_job_flag_reviews r WHERE r.job_id = f.id)
    AND (
      f.budget > 1000
      OR (f.budget <= 10 AND COALESCE(f.estimated_hours, 0) >= 4)
      OR f.words ~ 'cashapp|venmo|zelle|wire transfer|western union|crypto|bitcoin|pay outside|off platform|cash only|gift card|send money|wire me|advance payment'
      OR f.words ~ '\m\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\M'
      OR f.words ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
      OR char_length(btrim(COALESCE(f.description, ''), E' \t\n\r')) < 10
      OR (char_length(f.letters) > 20
          AND char_length(regexp_replace(f.letters, '[^A-Z]', '', 'g'))::numeric / char_length(f.letters) > 0.7)
      -- Open to Helprs with no money behind it, past the time a checkout could still be running.
      OR (f.status::text = 'open'
          AND NOT COALESCE(public.job_payment_is_listed(f.payment_status::text), false)
          AND f.created_at < now() - interval '30 minutes')
    );
  RETURN v_count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_flagged_job_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_flagged_job_count() TO authenticated, service_role;
COMMENT ON FUNCTION public.admin_flagged_job_count() IS
  'JOB-582: live real jobs with an unreviewed moderation flag. The number on Admin > Jobs in the rail. Admin only.';
