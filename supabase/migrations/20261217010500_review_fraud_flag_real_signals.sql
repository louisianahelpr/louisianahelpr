-- JOB-395 (Jobs deep audit 12-03, audit 12-16 lane job-09): flag_suspicious_review could never fire. It flagged a
-- review only when the job's budget was under $20 AND jobs.updated_at - created_at was under 30 minutes, and a
-- completed job has passed a hire, a check-in and the 30-minute completion floor (20260824235000), so the duration
-- arm was never met. Same-person review farming was only hidden from profiles (profile_review_same_person), never
-- flagged for admin.
-- Now the trigger flags (fraud_flags, the existing shape, 'review_manipulation') signals that can happen:
--   1. the reviewer and reviewee are one person (the same phone: profile_review_same_person, the profile rule);
--   2. the same pair with 3 or more 5-star reviews in 30 days (once per pair while an open flag says so).
-- Seed jobs never flag (no test-made admin flags). It still never raises, so the review always commits.
CREATE OR REPLACE FUNCTION public.flag_suspicious_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_seed boolean;
  v_pair_fives integer;
BEGIN
  IF NEW.reviewer_id IS NULL OR NEW.reviewee_id IS NULL OR NEW.job_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT j.is_seed INTO v_seed FROM public.jobs j WHERE j.id = NEW.job_id;
  IF NOT FOUND OR COALESCE(v_seed, false) THEN
    RETURN NEW;
  END IF;

  IF public.profile_review_same_person(NEW.reviewer_id, NEW.reviewee_id) THEN
    INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
    VALUES (NEW.reviewer_id, 'review_manipulation',
            'Same person: the reviewer and the reviewee have the same phone number.', NEW.job_id);
    RETURN NEW;
  END IF;

  IF NEW.rating = 5 THEN
    SELECT count(*) INTO v_pair_fives
      FROM public.reviews r
     WHERE r.reviewer_id = NEW.reviewer_id
       AND r.reviewee_id = NEW.reviewee_id
       AND r.rating = 5
       AND r.created_at > now() - interval '30 days';
    IF v_pair_fives >= 3 AND NOT EXISTS (
      SELECT 1 FROM public.fraud_flags f
       WHERE f.user_id = NEW.reviewer_id
         AND f.flag_type = 'review_manipulation'
         AND NOT f.resolved
         AND f.details LIKE 'Same pair:%'
         AND f.created_at > now() - interval '30 days'
    ) THEN
      INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
      VALUES (NEW.reviewer_id, 'review_manipulation',
              'Same pair: ' || v_pair_fives || ' five-star reviews of one member in 30 days.', NEW.job_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.flag_suspicious_review() FROM PUBLIC, anon, authenticated;
