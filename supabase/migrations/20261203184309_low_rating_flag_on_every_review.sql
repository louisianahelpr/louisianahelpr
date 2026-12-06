-- JOB-374 / FTU-0424 (Jobs deep audit and first-time user audit, 12-03): repeat low ratings are flagged to admin
-- whichever button the reviewer pressed.
--
-- The problem. apply_low_rating_flag (re-count the reviewee's ratings of 2 stars or less, flag at 3, one flag per 30
-- days, tell every admin) was called from ONE place: the Job done prompt (CompletionPrompts). The card's Review, the
-- Helpr's "Leave a review" and the job page all write through ReviewForm, which never called it, and no trigger on
-- reviews did. A member could collect any number of 1 and 2 star reviews through those paths and never reach the
-- admin "Low rating alert".
--
-- The fix. An AFTER INSERT trigger on reviews runs the same function for every review of 2 stars or less, whatever
-- screen wrote it. It runs in the reviewer's own session, so apply_low_rating_flag's checks hold as written: auth.uid()
-- is the reviewer, and the row just inserted is their standing to report. A trusted server write (service role, an
-- admin script, a test harness: public.is_server_context(), 20260915101102) is skipped, because apply_low_rating_flag
-- raises not_authenticated there and a review must never fail to save over its alert. The skip tests the server
-- context, never a bare NULL auth.uid() (anon has a NULL uid too); any other uid-less writer falls through and
-- apply_low_rating_flag refuses it, which the block below turns into a WARNING. A failure inside the flag is raised as
-- a WARNING (Postgres log) and never rolls the review back. apply_low_rating_flag itself is unchanged; the client call
-- in CompletionPrompts is removed in the same change (older app builds still calling it are deduped by the function's
-- own 30-day rule).
--
-- Replay-safe: CREATE OR REPLACE function, DROP TRIGGER IF EXISTS then CREATE TRIGGER.

CREATE OR REPLACE FUNCTION public.reviews_low_rating_flag_tg()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF public.is_server_context() OR NEW.reviewee_id IS NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.apply_low_rating_flag(NEW.reviewee_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'reviews_low_rating_flag_tg: % (reviewee %)', SQLERRM, NEW.reviewee_id;
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.reviews_low_rating_flag_tg() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reviews_low_rating_flag ON public.reviews;
CREATE TRIGGER trg_reviews_low_rating_flag
  AFTER INSERT ON public.reviews
  FOR EACH ROW
  WHEN (NEW.rating <= 2)
  EXECUTE FUNCTION public.reviews_low_rating_flag_tg();
