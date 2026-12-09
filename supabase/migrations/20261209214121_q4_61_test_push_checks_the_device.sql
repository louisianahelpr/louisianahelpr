-- Fix queue 12-03 Q4-61, JOB-611: "Send a test" said it pushed to a device when the push was never sent.
--
-- The self-test row is type 'info', so fan_out_push_on_notification gated its push on the work_status column
-- ("Helpr's progress"), a switch that has nothing to do with the test. It now skips the category check for that one
-- row (type 'info', title 'Test from Helpr', the fixed copy of the 'test' template in
-- supabase/functions/_shared/notification-templates.ts). push_enabled still applies, and create-notification now
-- reports 'push_off' / 'quiet_hours' instead of 'queued' when either holds the push.
--
-- fan_out_push_on_notification restated verbatim from 20261030031059 (its newest definition) except the block marked
-- CHANGED 20261209214121. Grants restated as before. MONEY: none. AUTHZ: none. REPLAY-SAFE: CREATE OR REPLACE.
-- Guard: src/test/fixQueue1203/q4-61.test.tsx (JOB-611).

CREATE OR REPLACE FUNCTION public.fan_out_push_on_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  prefs public.notification_preferences;
  pref_col text;
  pref_value boolean;
  supabase_url text;
  service_role_key text;
  v_rem_kind text;
  v_rem_always boolean;
  v_rem_col text;
BEGIN
  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = NEW.user_id;

  -- Self-heal. The old code skipped the WHOLE gate when the row was absent,
  -- so `push_enabled = false` went unhonoured for the 85% of accounts that had
  -- none. Materialising the defaults keeps the DB column defaults as the one
  -- definition of "default" instead of restating them here. After the backfill
  -- in this migration this branch should effectively never run.
  IF prefs.user_id IS NULL THEN
    INSERT INTO public.notification_preferences (user_id)
    VALUES (NEW.user_id)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = NEW.user_id;
  END IF;

  -- Master switch, now checked unconditionally.
  IF prefs.user_id IS NOT NULL AND prefs.push_enabled IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Job reminders (owner 2026-10-29, 20261030031059): an always-on reminder
  -- pushes even with its category off ("Always on" in Settings); a switchable
  -- one follows its own Job reminders switch, not the category.
  SELECT r.kind, r.always_on, r.pref_column INTO v_rem_kind, v_rem_always, v_rem_col
    FROM public.job_reminder_kind(NEW.type, NEW.title, NEW.message) r;

  IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN
    NULL;
  -- CHANGED 20261209214121 (JOB-611): the member's own "Send a test" (template 'test', create-notification) checks
  -- the device, not an unrelated category switch ('info' is filed under "Helpr's progress"). Push off (above) and
  -- quiet hours (send-push-notification) still apply, and create-notification says when either held it.
  ELSIF NEW.type = 'info' AND NEW.title = 'Test from Helpr' THEN
    NULL;
  ELSIF v_rem_kind IS NOT NULL AND v_rem_col IS NOT NULL THEN
    EXECUTE format('SELECT ($1).%I', v_rem_col) INTO pref_value USING prefs;
    IF pref_value IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT pref_column INTO pref_col
      FROM public.notification_type_pref_map
      WHERE type = NEW.type;

    IF pref_col IS NULL THEN
      -- Every value permitted by notifications_type_check now has a map row, so
      -- reaching this means someone widened the CHECK without widening the map.
      -- Announce it rather than silently sending past the user's preferences —
      -- that silence is exactly how 43.9% of notifications came to ignore the
      -- gate. Still sends: failing closed here would mute admin operator alerts,
      -- which are 81% of the affected volume.
      RAISE WARNING 'fan_out_push_on_notification: notification type % has no notification_type_pref_map row — push sent WITHOUT a category check (notification %)', NEW.type, NEW.id;
    ELSE
      EXECUTE format('SELECT ($1).%I', pref_col) INTO pref_value USING prefs;
      IF pref_value IS NOT TRUE THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  -- STABLE helpers — Postgres caches result across rows within a single
  -- statement, so a 1000-row broadcast insert decrypts vault once, not 1000x.
  supabase_url := public.get_supabase_url();
  service_role_key := public.get_service_role_key();

  IF supabase_url IS NULL OR service_role_key IS NULL THEN
    RAISE WARNING 'fan_out_push_on_notification: vault secrets missing — push skipped for notification %', NEW.id;
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := supabase_url || '/functions/v1/send-push-notification',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || service_role_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'user_id', NEW.user_id,
      'title', NEW.title,
      'body', NEW.message,
      'link', NEW.link,
      'thread_id', NEW.type
    )
  );

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fan_out_push_on_notification() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fan_out_push_on_notification() TO service_role;
