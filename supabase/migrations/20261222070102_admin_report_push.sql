-- JOB-575: a new member report reaches an admin's phone.
--
-- Before: a report wrote type admin_activity, whose push and email switches default OFF (20261112061000), so a single
-- "unsafe person" report waited until an admin opened the app. Turning that switch on would also push every listing,
-- offer and job post.
--
-- Now: admin_activity_notice writes kind 'report' as its own type, admin_report. Push is ON by default, email OFF, and
-- both are the admins-only Member reports row in Notification settings. Everything else about the notice is
-- unchanged: a test subject's report and an admin's own report still ring nobody, and more reports by the same member
-- inside 10 minutes still rewrite the one notice in place (an UPDATE, so no second push). Not an operator type: the
-- Slack mirror and texts are untouched.
--
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, DROP/ADD of the type CHECK, ON CONFLICT, CREATE OR REPLACE.
-- Proof: src/test/pglite/job575AdminReportPush.pglite.mjs (3x).

ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS admin_report boolean NOT NULL DEFAULT true;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS email_admin_report boolean NOT NULL DEFAULT false;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'info', 'success', 'warning', 'job_update', 'application', 'review', 'payment',
    'job_match', 'job_updates', 'work_status', 'transit_updates',
    'system_alert', 'new_offers', 'expired', 'financial_alerts', 'verified',
    'message',
    'admin_alert',
    'declutter_listings', 'declutter_offers', 'declutter_sales', 'declutter_pickups',
    'declutter_refunds', 'declutter_price_drops', 'declutter_wanted', 'declutter_questions',
    'shops_orders', 'shops_messages', 'shops_updates',
    -- Admin bell activity (20261112061000): bell only.
    'admin_activity',
    -- New from shops you follow (20261112070000).
    'shops_following',
    -- 25 Days of Louisiana Giveaways reminders (20261119200128).
    'giveaway_reminders',
    -- A new member report, for admins (JOB-575).
    'admin_report'
  ));

INSERT INTO public.notification_type_pref_map (type, pref_column, description) VALUES
  ('admin_report', 'admin_report', 'Admin: a member reported something. Push on by default.')
ON CONFLICT (type) DO UPDATE
  SET pref_column = EXCLUDED.pref_column,
      description = EXCLUDED.description;

-- Newest body before this file: 20261112061000. Only the type changes.
CREATE OR REPLACE FUNCTION public.admin_activity_notice(
  p_actor uuid, p_other uuid, p_kind text, p_title text, p_message text, p_link text, p_bulk text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_last public.admin_activity_last%ROWTYPE;
  v_name text;
  v_msg text;
  -- CHANGED 20261222070102 (JOB-575): a member report is its own type, whose push is on by default.
  v_type text := CASE WHEN p_kind = 'report' THEN 'admin_report' ELSE 'admin_activity' END;
BEGIN
  IF p_actor IS NULL OR p_kind IS NULL OR p_title IS NULL OR p_message IS NULL THEN
    RETURN 'skipped';
  END IF;
  -- Test data never reaches the owner: the actor or the other party a test subject.
  IF public.is_test_subject(p_actor) OR (p_other IS NOT NULL AND public.is_test_subject(p_other)) THEN
    RETURN 'test';
  END IF;
  -- An admin's own action rings nobody.
  IF public.has_role(p_actor, 'admin') THEN
    RETURN 'admin';
  END IF;
  SELECT * INTO v_last FROM public.admin_activity_last WHERE actor_id = p_actor AND kind = p_kind FOR UPDATE;
  IF FOUND AND v_last.sent_at > now() - interval '10 minutes' THEN
    -- Collapse: rewrite the admins' notice from the window in place (unread again), never a second row.
    UPDATE public.admin_activity_last SET n = n + 1 WHERE actor_id = p_actor AND kind = p_kind
      RETURNING * INTO v_last;
    SELECT public.member_display_name(p.full_name) INTO v_name FROM public.profiles p WHERE p.user_id = p_actor;
    v_msg := CASE WHEN p_bulk IS NOT NULL THEN coalesce(v_name, 'A member') || ' ' || format(p_bulk, v_last.n)
                  ELSE p_message || format(' (and %s more)', v_last.n - 1) END;
    UPDATE public.notifications x
       SET message = v_msg, read = false
     WHERE x.type = v_type AND x.title = p_title AND x.created_at = v_last.sent_at
       AND x.user_id IN (SELECT r.user_id FROM public.user_roles r WHERE r.role = 'admin');
    RETURN 'collapsed';
  END IF;
  INSERT INTO public.notifications (user_id, title, message, type, link, actor_id)
  SELECT ur.user_id, p_title, p_message, v_type, p_link, p_actor
    FROM (SELECT DISTINCT r.user_id FROM public.user_roles r WHERE r.role = 'admin') ur;
  INSERT INTO public.admin_activity_last (actor_id, kind, sent_at, n) VALUES (p_actor, p_kind, now(), 1)
  ON CONFLICT (actor_id, kind) DO UPDATE SET sent_at = EXCLUDED.sent_at, n = 1;
  RETURN 'sent';
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_activity_notice(uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activity_notice(uuid, uuid, text, text, text, text, text) TO service_role;
