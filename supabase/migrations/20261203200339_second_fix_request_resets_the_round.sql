-- JOB-285 (Jobs deep audit 12-03, High): a second fix request could never be finished.
--
-- THE GAP. After the Helpr sends a fix, create-payment resolve_revision stamps revision_completed_at and
-- revision_acceptance_deadline and the job stays 'revision_requested'. If the poster then says "Something's not
-- right" again, CompletionChoiceSheet writes status 'revision_requested' (with a new revision_requested_at) onto a job
-- that is ALREADY 'revision_requested'. set_revision_deadline (20260330203504) and track_revision_scope_creep
-- (20261109193417) both fired only on a transition INTO 'revision_requested', so neither ran:
--   * revision_completed_at stayed set: the Helpr's card lost 'Mark fixed', and /jobs/:id's 'Mark it done' hit
--     resolve_revision's `.is('revision_completed_at', null)` write, matched 0 rows and toasted success anyway;
--   * revision_acceptance_deadline kept the first round's value, so auto-release filed an approval escalation and an
--     admin could 'Approve for the poster' over the poster's fresh 'not done';
--   * the undelivered-fix sweep (needs revision_completed_at IS NULL) never fired;
--   * revision_count did not go up from the trigger, so the 3+ changes flag never fired from a second round.
--
-- THE RULE. A new round is a write that moves INTO 'revision_requested' OR stamps a new revision_requested_at while
-- it stays there: `NEW.status = 'revision_requested' AND (OLD.status IS DISTINCT FROM 'revision_requested' OR
-- NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at)`. The transition clause is kept, so a write
-- that moves in without a new stamp still starts a round as before. On a new round set_revision_deadline gives the
-- Helpr 72 hours again and clears the delivered stamps; track_revision_scope_creep counts it. Any other write to a
-- 'revision_requested' job (the Helpr's resolve_revision, a note edit) keeps the round's stamps.
--
-- Both bodies are their newest definitions (set_revision_deadline 20260330203504, track_revision_scope_creep
-- 20261109193417) with only the IF predicate changed. Replay-safe: CREATE OR REPLACE; the triggers already exist
-- (set_revision_deadline_trigger, jobs_track_revision_scope_creep) and are not touched. Grants restated.
-- Proof: src/test/pglite/secondFixRequestResetsTheRound.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).

CREATE OR REPLACE FUNCTION public.set_revision_deadline()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'revision_requested'
     AND (OLD.status IS DISTINCT FROM 'revision_requested'
          OR NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at) THEN
    NEW.revision_deadline := now() + interval '72 hours';
    NEW.revision_completed_at := NULL;
    NEW.revision_acceptance_deadline := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_revision_deadline() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_revision_deadline() TO service_role;

CREATE OR REPLACE FUNCTION public.track_revision_scope_creep()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Detect a NEW revision request: a transition into revision_requested, or a new revision_requested_at stamped
  -- while it stays there (JOB-285: the second "Something's not right" after a fix was sent).
  IF NEW.status = 'revision_requested'
     AND (OLD.status IS DISTINCT FROM 'revision_requested'
          OR NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at) THEN
    NEW.revision_count := COALESCE(OLD.revision_count, 0) + 1;

    -- Flag scope creep at 3+ revisions
    IF NEW.revision_count >= 3 THEN
      INSERT INTO public.fraud_flags (user_id, flag_type, details, job_id)
      VALUES (
        NEW.customer_id,
        'scope_creep',
        'Job "' || NEW.title || '" has been revised ' || NEW.revision_count || ' times. Possible scope creep or dispute brewing.',
        NEW.id
      );

      -- Notify both parties + admins via in-app notification
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        NEW.customer_id,
        'Several changes asked on this job',
        'You''ve asked for ' || NEW.revision_count || ' changes on "' || NEW.title || '". If it still isn''t right, you can approve the work or ask our team to step in.',
        'warning',
        '/posts?job=' || NEW.id::text,
        NEW.id
      );

      IF NEW.helper_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (
          NEW.helper_id,
          'Several changes asked on your job',
          NEW.revision_count || ' changes were asked on "' || NEW.title || '". Our team can see this and will step in if needed. Keep messages in the app.',
          'warning',
          '/jobs?job=' || NEW.id::text,
          NEW.id
        );
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.track_revision_scope_creep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_revision_scope_creep() TO service_role;
