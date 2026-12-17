-- JOB-585 (Jobs deep audit 12-03, admin on report): the admin bell's "New report" notice read 'reported a application'
-- and 'reported a support', and rang a second time for a support ticket, which has its own admin notice.
-- admin_activity_on_report is restated from 20261112061000_admin_activity_bell.sql with:
--   * reported_type 'support' skipped (support tickets are announced by their own path);
--   * the same noun map notify_reporter_report_outcome uses ('a job', 'an application', 'a member', ...);
--   * the link names the report: /admin?view=reports&report=<id>.
-- Unchanged: admin_activity_notice (test-subject skip, admin's own action, 10-minute collapse), the trigger, grants.
-- Replay-safe: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.admin_activity_on_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_noun text;
BEGIN
  IF NEW.reported_type = 'support' THEN
    RETURN NULL;
  END IF;
  v_noun := CASE NEW.reported_type
    WHEN 'job' THEN 'a job'
    WHEN 'user' THEN 'a member'
    WHEN 'message' THEN 'a message'
    WHEN 'review' THEN 'a review'
    WHEN 'application' THEN 'an application'
    WHEN 'declutter_item' THEN 'a listing'
    WHEN 'declutter_wanted' THEN 'a Wanted post'
    WHEN 'declutter_question' THEN 'a question'
    WHEN 'declutter_answer' THEN 'an answer'
    WHEN 'declutter_review' THEN 'a review'
    WHEN 'shop' THEN 'a shop'
    WHEN 'shop_item' THEN 'a shop item'
    WHEN 'shop_talk_message' THEN 'a message'
    WHEN 'home_listing' THEN 'a home listing'
    WHEN 'home_talk_message' THEN 'a message'
    WHEN 'shop_review' THEN 'a review'
    ELSE 'a post'
  END;
  PERFORM public.admin_activity_notice(NEW.reporter_id, NULL, 'report', 'New report',
    public.admin_activity_name(NEW.reporter_id) || ' reported ' || v_noun
      || coalesce(' · ' || left(NEW.reason, 60), ''),
    '/admin?view=reports&report=' || NEW.id::text, 'filed %s reports');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'admin_activity_on_report: %', SQLERRM;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_activity_on_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activity_on_report() TO service_role;
