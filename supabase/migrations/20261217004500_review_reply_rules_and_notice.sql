-- JOB-378 (Jobs deep audit 12-03, audit 12-16 lane job-09): respond_to_review checked nothing but who and status.
--   1. An empty or over-500-character reply is refused here (the Textarea's maxLength=500 was the only cap), with a
--      check_violation the app shows as written.
--   2. A reply needs the review to be revealed (feedback_visible_at <= now()). The reviewee never sees a held
--      review, so this only closes a direct API call answering a review that is still double-blind.
--   3. The reviewer is told once, on the first reply: '<First L.> replied to your review' -> /user/<reviewee>.
--      Edits of a reply send nothing more. Type 'review' (the Reviews push switch); this title is not on the
--      jobs_notice_email_type list, so it is in-app and push only.
-- Who may reply (the reviewee) and on what (status 'published') is unchanged.
CREATE OR REPLACE FUNCTION public.respond_to_review(
  _review_id uuid,
  _response_text text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_text text := btrim(COALESCE(_response_text, ''));
  v_review record;
  v_name text;
  v_job_title text;
BEGIN
  IF v_text = '' THEN
    RAISE EXCEPTION 'Write a reply first.' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(v_text) > 500 THEN
    RAISE EXCEPTION 'Replies can be up to 500 characters.' USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.id, r.reviewer_id, r.reviewee_id, r.job_id, r.response_text, r.feedback_visible_at
    INTO v_review
    FROM public.reviews r
   WHERE r.id = _review_id
     AND r.reviewee_id = auth.uid()
     AND r.status = 'published'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review not found or you are not the reviewee';
  END IF;
  IF v_review.feedback_visible_at IS NULL OR v_review.feedback_visible_at > now() THEN
    RAISE EXCEPTION 'You can reply once this review shows on your profile.' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.reviews
     SET response_text = v_text,
         response_at   = now()
   WHERE id = _review_id;

  IF v_review.response_text IS NULL AND v_review.reviewer_id IS NOT NULL THEN
    SELECT public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = v_review.reviewee_id), 'Someone')
      INTO v_name;
    SELECT j.title INTO v_job_title FROM public.jobs j WHERE j.id = v_review.job_id;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_review.reviewer_id, v_name || ' replied to your review',
            v_name || ' replied to your review for "' || COALESCE(v_job_title, 'a job') || '". Replies show on their profile.',
            'review', '/user/' || v_review.reviewee_id, v_review.job_id);
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.respond_to_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_review(uuid, text) TO authenticated;
