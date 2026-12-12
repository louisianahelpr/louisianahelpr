-- Vinted vs Declutter 12-11 #16 (owner 12-12 "Build all 17"): a "most per day" choice for saved-search alerts and
-- price-drop alerts, as Vinted lets each alert type be capped (1, 2, 5, 10, 20 or all).
--
-- notification_preferences gains two columns, NULL by default (= all, so nothing changes for anyone until they choose):
--   saved_search_daily_max  the most saved-search pushes a day (Declutter saved searches);
--   price_drop_daily_max    the most price-drop pushes a day.
-- Each is CHECKed to 1, 2, 5, 10 or 20. The member writes them on the Notifications screen through the table's existing
-- own-row policies (no new grant, no new function the client can call).
--
-- Which notices a cap applies to lives in the type map, not in the push gate (the gate's rule,
-- src/test/edge/declutterPushRouting.test.ts: no notice type is named inside fan_out_push_on_notification, so a later
-- restatement cannot drop a rule it does not know about; the same shape as title_pref_columns). notification_type_pref_map
-- gains daily_max_columns (jsonb): notice title -> the preference column holding its cap, or '*' -> the column for
-- every title of that type. A '*' cap counts every notice of the type that day; a per-title cap counts that title only.
--   declutter_price_drops: '*' -> price_drop_daily_max (every price-drop alert);
--   declutter_wanted: 'New item matches your saved search' -> saved_search_daily_max (saved-search alerts only, never a
--   Wanted reply).
--
-- fan_out_push_on_notification is restated VERBATIM from its newest definition (20261209214121_q4_61_test_push_checks_
-- the_device.sql, matching pg_get_functiondef on prod 2026-12-12) except the lines marked "CHANGED 20261212055843":
-- past the member's cap for the day the push is skipped. The bell row is never dropped. Grants restated
-- (service_role only, FROM PUBLIC, anon, authenticated).
-- Replay-safe: ADD COLUMN IF NOT EXISTS, constraints added only when missing, CREATE OR REPLACE of the same signature.
-- Proof: src/test/pglite/noticeDailyMaxForAlerts.pglite.mjs (applied 3x). Guard: src/test/noticeDailyMaxForAlerts.test.tsx.

ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS saved_search_daily_max smallint;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS price_drop_daily_max smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_preferences_saved_search_daily_max_check') THEN
    ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_saved_search_daily_max_check
      CHECK (saved_search_daily_max IS NULL OR saved_search_daily_max IN (1, 2, 5, 10, 20));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_preferences_price_drop_daily_max_check') THEN
    ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_price_drop_daily_max_check
      CHECK (price_drop_daily_max IS NULL OR price_drop_daily_max IN (1, 2, 5, 10, 20));
  END IF;
END
$$;

ALTER TABLE public.notification_type_pref_map ADD COLUMN IF NOT EXISTS daily_max_columns jsonb;

COMMENT ON COLUMN public.notification_type_pref_map.daily_max_columns IS
  'Title (or ''*'' for every title) -> the notification_preferences column holding the member''s most pushes a day (read by fan_out_push_on_notification).';

-- Same value each run (replay-safe). Both rows exist on prod (SELECT 2026-12-12).
UPDATE public.notification_type_pref_map
   SET daily_max_columns = jsonb_build_object('*', 'price_drop_daily_max')
 WHERE type = 'declutter_price_drops';
UPDATE public.notification_type_pref_map
   SET daily_max_columns = jsonb_build_object('New item matches your saved search', 'saved_search_daily_max')
 WHERE type = 'declutter_wanted';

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
  -- CHANGED 20261212055843 (Vinted vs Declutter 12-11 #16): the member's "most a day" for this kind of alert.
  v_daily_max smallint;
  v_daily_col text;
  v_daily_any_title boolean;
  v_sent_today integer;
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

  -- CHANGED 20261212055843 (Vinted vs Declutter 12-11 #16): a member may cap saved-search alerts and price-drop
  -- alerts at 1, 2, 5, 10 or 20 pushes a day (NULL = all, the default). The bell row always lands; past the cap only
  -- the push is skipped. "A day" is the Louisiana calendar day. Which notices are capped, and by which column, is the
  -- type map's daily_max_columns (title -> column, or '*' -> column for every title of the type); no type is named
  -- here. A '*' cap counts every notice of the type; a per-title cap counts that title only. Counted on
  -- idx_notifications_user_type_created; this row itself is excluded.
  SELECT COALESCE(m.daily_max_columns ->> NEW.title, m.daily_max_columns ->> '*'),
         (m.daily_max_columns ->> NEW.title) IS NULL
    INTO v_daily_col, v_daily_any_title
    FROM public.notification_type_pref_map m
   WHERE m.type = NEW.type;
  IF v_daily_col IS NOT NULL THEN
    -- A map row naming a column that does not exist must never stop the bell row landing: no cap, and say so.
    BEGIN
      EXECUTE format('SELECT ($1).%I', v_daily_col) INTO v_daily_max USING prefs;
    EXCEPTION WHEN undefined_column THEN
      RAISE WARNING 'fan_out_push_on_notification: daily_max_columns names % for type %, not a preference column; no cap applied (notification %)', v_daily_col, NEW.type, NEW.id;
      v_daily_max := NULL;
    END;
  END IF;
  IF v_daily_max IS NOT NULL THEN
    SELECT count(*) INTO v_sent_today
      FROM public.notifications n
     WHERE n.user_id = NEW.user_id
       AND n.type = NEW.type
       AND n.id <> NEW.id
       AND (v_daily_any_title OR n.title = NEW.title)
       AND n.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago');
    IF v_sent_today >= v_daily_max THEN
      RETURN NEW;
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
