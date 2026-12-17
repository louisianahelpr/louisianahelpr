-- JOB-396 (Jobs deep audit 12-03, audit 12-16 lane job-09): reviews.feedback and reviews.response_text had no length
-- cap on the server, so a direct API write could put a very large text on a public profile that every visitor's
-- profile read then loads. The review box now stops at 1,000 characters and the reply box at 500 (as Declutter's
-- replies, 20261212001030); these CHECKs hold the same caps for any writer.
-- NOT VALID first, so a long row written before today never blocks the deploy; then validated when every row fits.
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_feedback_length;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_feedback_length CHECK (feedback IS NULL OR char_length(feedback) <= 1000) NOT VALID;
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_response_text_length;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_response_text_length CHECK (response_text IS NULL OR char_length(response_text) <= 500) NOT VALID;

DO $do$
BEGIN
  BEGIN
    ALTER TABLE public.reviews VALIDATE CONSTRAINT reviews_feedback_length;
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'reviews_feedback_length left NOT VALID: an older review is longer than 1,000 characters';
  END;
  BEGIN
    ALTER TABLE public.reviews VALIDATE CONSTRAINT reviews_response_text_length;
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'reviews_response_text_length left NOT VALID: an older reply is longer than 500 characters';
  END;
END
$do$;
