-- SHO-502 (Shops deep audit 12-03): a shop could not post a special, though the owner approved it (docs/specs/
-- local-shops-prep.md, O10 / O12: free, up to 30 days, apart from boosts).
--   * public.shop_specials: one row per shop (UNIQUE shop_id; saving a new special replaces the old one). No client
--     grants: reads and writes go through the functions below. The cleaning and contact checks sit on the TABLE.
--   * trg_shop_specials_tell_followers: the first time a special runs (its start day has come), each follower gets one
--     shops_following notice, with the same skips and the same 24-hour collapse as shop_items_tell_followers.
--     A special the shop could not announce yet (paused, not in good standing) is not stamped, so it is tried again.
--   * shops_set_my_special / shops_remove_my_special (the caller's own shop) and shops_shop_special (what a viewer may see).
--   * shops-specials-start (daily): announces a special that was saved ahead of its start day.
--   * export_my_data gains the shop_specials section.
-- REPLAY-SAFE: IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS, a guarded rewrite, unschedule before schedule.

CREATE TABLE IF NOT EXISTS public.shop_specials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL UNIQUE REFERENCES public.shops(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 300),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  followers_told_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_specials_dates_check CHECK (ends_on BETWEEN starts_on AND starts_on + 30)
);
ALTER TABLE public.shop_specials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_specials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_specials TO service_role;
-- Q807: the new table refuses a write from a session whose email is not confirmed.
SELECT public.attach_unconfirmed_email_gate();

CREATE OR REPLACE FUNCTION public.shop_special_clean_and_check()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_reason text;
BEGIN
  NEW.title := btrim(public.shop_text_clean(NEW.title));
  NEW.body := btrim(public.shop_text_clean(COALESCE(NEW.body, '')));
  -- Each field, then both together, so a phone number split across them is caught too.
  v_reason := COALESCE(public.shop_contact_leak_reason(NEW.title), public.shop_contact_leak_reason(NEW.body),
    public.shop_contact_leak_reason(NEW.title || ' ' || NEW.body), public.contact_leak_reason(NEW.title || NEW.body));
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      MESSAGE = v_reason || ' in your special. Keep phone numbers, emails, websites and social accounts out of your shop''s text. Add your social pages under Social pages instead.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_special_clean_and_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_special_clean_and_check() TO service_role;
DROP TRIGGER IF EXISTS trg_shop_special_clean_and_check ON public.shop_specials;
CREATE TRIGGER trg_shop_special_clean_and_check
  BEFORE INSERT OR UPDATE OF title, body ON public.shop_specials
  FOR EACH ROW EXECUTE FUNCTION public.shop_special_clean_and_check();

CREATE OR REPLACE FUNCTION public.shop_specials_tell_followers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_shop public.shops%ROWTYPE;
  v_link text;
  v_message text;
  v_today date := public.shop_local_today();
BEGIN
  IF NEW.followers_told_at IS NOT NULL OR v_today NOT BETWEEN NEW.starts_on AND NEW.ends_on THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT * INTO v_shop FROM public.shops s WHERE s.id = NEW.shop_id;
    IF NOT FOUND OR coalesce(v_shop.paused, false) OR NOT public.shop_state_ok(v_shop.id) THEN
      RETURN NEW;
    END IF;
    -- A test shop never tells anybody, and is never tried again.
    IF coalesce(v_shop.is_seed, false) OR public.is_test_subject(v_shop.owner_id) THEN
      NEW.followers_told_at := now();
      RETURN NEW;
    END IF;
    v_link := '/shops/' || v_shop.id::text;
    v_message := 'Special at ' || v_shop.name || ': ' || NEW.title;
    -- The same collapse as a new item (shop_items_tell_followers): any notice for this shop from the last 24 hours is
    -- rewritten and unread again (an UPDATE, so no new push). At most one notice per shop a day.
    UPDATE public.notifications n
       SET message = v_message, read = false, link = v_link
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND n.user_id = f.user_id
       AND n.type = 'shops_following' AND (n.link = v_link OR n.link LIKE v_link || '?item=%')
       AND n.created_at > now() - interval '24 hours'
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id);
    INSERT INTO public.notifications (user_id, title, message, type, link, actor_id)
    SELECT f.user_id,
           CASE WHEN char_length('New from ' || v_shop.name) <= 40 THEN 'New from ' || v_shop.name ELSE 'New from a shop you follow' END,
           v_message, 'shops_following', v_link, v_shop.owner_id
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
          WHERE n.user_id = f.user_id AND n.type = 'shops_following' AND (n.link = v_link OR n.link LIKE v_link || '?item=%')
            AND n.created_at > now() - interval '24 hours');
    NEW.followers_told_at := now();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'shop_specials_tell_followers: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_specials_tell_followers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_specials_tell_followers() TO service_role;
-- Runs after trg_shop_special_clean_and_check (triggers fire in name order), so the notice carries the cleaned title.
DROP TRIGGER IF EXISTS trg_shop_specials_tell_followers ON public.shop_specials;
CREATE TRIGGER trg_shop_specials_tell_followers
  BEFORE INSERT OR UPDATE ON public.shop_specials
  FOR EACH ROW EXECUTE FUNCTION public.shop_specials_tell_followers();

-- What a viewer may see: the same rule as the shop's questions (shop_extras_readable). A special that is not running
-- today comes back only to the shop's owner and admins, with live = false.
CREATE OR REPLACE FUNCTION public.shops_shop_special(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_today date := public.shop_local_today();
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT public.shop_extras_readable(p_shop_id) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object('title', p.title, 'body', p.body, 'starts_on', p.starts_on, 'ends_on', p.ends_on,
             'live', v_today BETWEEN p.starts_on AND p.ends_on)
      FROM public.shop_specials p
      JOIN public.shops s ON s.id = p.shop_id
     WHERE p.shop_id = p_shop_id
       AND (v_today BETWEEN p.starts_on AND p.ends_on
            OR s.owner_id = v_uid
            OR public.has_role(v_uid, 'admin'::public.app_role)));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_special(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shops_shop_special(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_set_my_special(p_title text, p_body text, p_starts_on date, p_ends_on date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_shop uuid;
  v_hidden timestamptz;
  v_old public.shop_specials%ROWTYPE;
  v_title text := btrim(public.shop_text_clean(COALESCE(p_title, '')));
  v_body text := btrim(public.shop_text_clean(COALESCE(p_body, '')));
  v_today date := public.shop_local_today();
  v_running boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  SELECT id, hidden_at INTO v_shop, v_hidden FROM public.shops WHERE owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_hidden IS NOT NULL THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501', HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  IF char_length(v_title) NOT BETWEEN 3 AND 80 OR char_length(v_body) > 300 THEN
    RAISE EXCEPTION 'invalid_special' USING ERRCODE = '22023', HINT = 'A special needs a title of 3 to 80 characters and details of up to 300.';
  END IF;
  SELECT * INTO v_old FROM public.shop_specials WHERE shop_id = v_shop;
  v_running := FOUND AND v_old.ends_on >= v_today;
  IF p_starts_on IS NULL OR p_ends_on IS NULL
     OR p_ends_on NOT BETWEEN p_starts_on AND p_starts_on + 30
     OR p_ends_on < v_today
     OR p_starts_on > v_today + 60
     -- A special already running keeps its own start day; any other start is today or later.
     OR (p_starts_on < v_today AND NOT (v_running AND p_starts_on = v_old.starts_on)) THEN
    RAISE EXCEPTION 'invalid_special_dates' USING ERRCODE = '22023', HINT = 'A special can start today or later and run up to 30 days.';
  END IF;
  -- Update, then insert: ON CONFLICT would run the BEFORE INSERT trigger first and tell the followers a second time.
  -- Changing the words or the last day never tells the followers again. A new first day, or one saved over an ended
  -- special, is a new special (the 24-hour collapse still holds).
  UPDATE public.shop_specials
     SET title = v_title, body = v_body, starts_on = p_starts_on, ends_on = p_ends_on, updated_at = now(),
         followers_told_at = CASE WHEN v_running AND starts_on = p_starts_on THEN followers_told_at END
   WHERE shop_id = v_shop;
  IF NOT FOUND THEN
    INSERT INTO public.shop_specials (shop_id, title, body, starts_on, ends_on)
    VALUES (v_shop, v_title, v_body, p_starts_on, p_ends_on);
  END IF;
  UPDATE public.shops SET updated_at = now() WHERE id = v_shop;
  RETURN (SELECT jsonb_build_object('title', p.title, 'body', p.body, 'starts_on', p.starts_on, 'ends_on', p.ends_on,
                   'live', v_today BETWEEN p.starts_on AND p.ends_on)
            FROM public.shop_specials p WHERE p.shop_id = v_shop);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_my_special(text, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_my_special(text, text, date, date) TO authenticated, service_role;

-- Taking a special down publishes nothing, so it stays open at 3 Shops strikes. true = one was removed.
CREATE OR REPLACE FUNCTION public.shops_remove_my_special()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_shop uuid;
  v_hidden timestamptz;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT id, hidden_at INTO v_shop, v_hidden FROM public.shops WHERE owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_hidden IS NOT NULL THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501', HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  DELETE FROM public.shop_specials WHERE shop_id = v_shop;
  RETURN FOUND;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_remove_my_special() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_remove_my_special() TO authenticated, service_role;

-- The daily pass: a special whose start day has come and whose followers were not told yet. The touch fires the trigger.
CREATE OR REPLACE FUNCTION public.shop_specials_start_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_today date := public.shop_local_today();
  r record;
  v_told integer := 0;
  v_stamp timestamptz;
BEGIN
  FOR r IN
    SELECT p.id FROM public.shop_specials p
     WHERE p.followers_told_at IS NULL AND v_today BETWEEN p.starts_on AND p.ends_on
  LOOP
    UPDATE public.shop_specials SET updated_at = now() WHERE id = r.id RETURNING followers_told_at INTO v_stamp;
    IF v_stamp IS NOT NULL THEN
      v_told := v_told + 1;
    END IF;
  END LOOP;
  RETURN v_told;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_specials_start_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_specials_start_sweep() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('shops-specials-start', interval '26 hours',
            'Shop specials (SHO-502): daily at 14:05 UTC, tells followers about a special whose start day has come.',
            'exempt',
            'A special saved for today tells followers at once, so a run that finds none waiting is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'shops-specials-start') THEN
      PERFORM cron.unschedule('shops-specials-start');
    END IF;
    PERFORM cron.schedule('shops-specials-start', '5 14 * * *',
      $c$SELECT public.cron_record_work('shops-specials-start', to_jsonb(public.shop_specials_start_sweep()));$c$);
  END IF;
END
$do$;

-- Notification settings: the same kind now covers specials too.
DO $do$
BEGIN
  IF to_regclass('public.notification_type_pref_map') IS NOT NULL THEN
    UPDATE public.notification_type_pref_map SET description = 'Shops: new items and specials from shops you follow.' WHERE type = 'shops_following';
  END IF;
END
$do$;

-- Download my data: the member's own shop's special. The live body is rewritten in place (the form the guards replay,
-- scripts/lib/functionRewrites.mjs), so a later version of the function is never rolled back by this file.
DO $do$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'export_my_data', $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('shop_item_variants',$p$,
       $q$v_out := v_out || v_t; v_t := jsonb_build_object('shop_specials', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM public.shop_specials t
      WHERE t.shop_id IN (SELECT s.id FROM public.shops s WHERE s.owner_id = v_uid)));
  \&$q$, '')
    ) AS x(ord, fn, pattern, replacement, flags) ORDER BY ord
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    CONTINUE WHEN v_def IS NULL OR position('shop_specials' IN v_def) > 0;
    v_new := regexp_replace(v_def, r.pattern, r.replacement, r.flags);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'shop_specials: % has no shop_item_variants section to follow', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$do$;
