-- JOB-373 (Jobs deep audit 12-03, audit 12-16 lane job-09): admin "Remove Review" hard-deleted the row. That freed
-- UNIQUE (job_id, reviewer_id, reviewee_id), so inside the review window the reviewer could post the same review
-- again at once (their card offered Review again, the nag could ask them to), and the reviewer was never told.
-- Now the review is hidden, not deleted: status 'removed'. Every public reader keeps only status = 'published'
-- (the reviews read policy, get_public_profile_reviews / stats, get_platform_benchmarks), so it is gone from
-- everyone, and the unique key still blocks a re-post. The reviewer gets one notice. The reporter already hears
-- the outcome when the admin resolves the report (notify_reporter_report_outcome). The audit row is unchanged in
-- shape; its action reads 'remove_review'. A test or seed reviewer gets no notice.
CREATE OR REPLACE FUNCTION public.admin_delete_review(_review_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _job_id uuid;
  _reviewer_id uuid;
  _reviewee_id uuid;
  _name text;
  _job_title text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF NOT public.has_role(_uid, 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  IF _reason IS NULL OR length(trim(_reason)) = 0 THEN
    RAISE EXCEPTION 'reason required';
  END IF;

  SELECT job_id, reviewer_id, reviewee_id INTO _job_id, _reviewer_id, _reviewee_id
    FROM public.reviews
   WHERE id = _review_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'review not found';
  END IF;

  UPDATE public.reviews SET status = 'removed' WHERE id = _review_id;

  IF _reviewer_id IS NOT NULL AND NOT public.is_test_subject(_reviewer_id) THEN
    SELECT public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = _reviewee_id), 'a member')
      INTO _name;
    SELECT j.title INTO _job_title FROM public.jobs j WHERE j.id = _job_id;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (_reviewer_id, 'Your review was removed',
            'We removed your review of ' || _name || ' for "' || COALESCE(_job_title, 'a job')
              || '". It broke our review rules, so it no longer shows to anyone.',
            'info', '/help', _job_id);
  END IF;

  BEGIN
    INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
    VALUES (
      _uid,
      'remove_review',
      _review_id,
      'review',
      jsonb_build_object('reason', _reason, 'job_id', _job_id, 'reviewee_id', _reviewee_id, 'reviewer_id', _reviewer_id)
    );
  EXCEPTION WHEN OTHERS THEN
    -- Removing the review is the load-bearing action; an audit-log write
    -- failure must never roll it back (same pattern as rpc_decide_dispute).
    NULL;
  END;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_review(uuid, text) TO authenticated;
