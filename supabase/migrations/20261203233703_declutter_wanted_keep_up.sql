-- DEC-429 (fix queue 12-03 Q4-30): an open Wanted could not be kept up, and the "ends soon" notice said to wait.
--
-- The sweep's notice (declutter_wanted_sweep, newest 20261030225143_declutter_wanted_report_block_photo_check.sql) read 'Your Wanted for "crib" ends within 3 days.
-- You can post it again from the Wanted tab once it ends.' While a post is open, its card had only Edit and Stop
-- looking, and declutter_reopen_wanted (newest 20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql) gave back the old end for an open post. So the
-- poster had to remember to come back after it lapsed, and matches in the gap were lost.
--
-- Fix, both restated whole from their newest definitions:
--   * declutter_reopen_wanted: an open post with 3 days or less left gets expires_at = now() + 30 days and
--     expiry_told_at = NULL (so the next "ends soon" can be sent). Earlier than that, an open post keeps its end.
--     No open-post limit check here: the post is already one of the member's open posts.
--   * declutter_wanted_sweep: the notice names the day and says how to keep it up: 'Your Wanted for "crib" ends
--     Fri, Dec 12. Tap to keep it up 30 more days.' (the link opens the Wanted tab, where the card shows the button).
-- Grants restated as they are (reopen: authenticated + service_role; sweep: service_role only).
--
-- REPLAY-SAFETY: CREATE OR REPLACE of functions created by earlier migrations; nothing here depends on a later one.
-- Proof: src/test/pglite/declutterWantedKeepUp.pglite.mjs (applied 3x; NEW_MIGRATION=skip shows the old behaviour).

CREATE OR REPLACE FUNCTION public.declutter_reopen_wanted(p_wanted_id uuid)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  v_w public.declutter_wanted%ROWTYPE;
  v_until timestamptz := now() + interval '30 days';
  v_told integer := 0;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  v_uid := (SELECT auth.uid());
  PERFORM pg_advisory_xact_lock(hashtext('declutter_wanted_post:' || v_uid::text));
  SELECT * INTO v_w FROM public.declutter_wanted WHERE id = p_wanted_id AND user_id = v_uid AND removed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_w.status = 'open' AND v_w.expires_at > now() THEN
    -- DEC-429: an open post with 3 days or less left is kept up 30 more days from now (the "ends soon" notice and the
    -- card's "Keep it up 30 more days"); the notice may come again before the new end. Earlier, an open post keeps
    -- its end, as before.
    IF v_w.expires_at <= now() + interval '3 days' THEN
      UPDATE public.declutter_wanted SET expires_at = v_until, expiry_told_at = NULL WHERE id = p_wanted_id;
      RETURN v_until;
    END IF;
    RETURN v_w.expires_at;
  END IF;
  IF (SELECT count(*) FROM public.declutter_wanted w
       WHERE w.user_id = v_uid AND w.status = 'open' AND w.expires_at > now()) >= 10 THEN
    RAISE EXCEPTION 'wanted_open_limit'
      USING ERRCODE = '42501', HINT = 'You have 10 open wanted posts. Close one to post another.';
  END IF;
  UPDATE public.declutter_wanted
     SET status = 'open', closed_at = NULL, expires_at = v_until, expiry_told_at = NULL
   WHERE id = p_wanted_id;
  FOR r IN SELECT * FROM public.declutter_wanted_pairs(NULL, p_wanted_id, false) LOOP
    v_told := v_told + public.declutter_wanted_record_match(r.wanted_id, r.item_id, v_told < 20, false);
  END LOOP;
  RETURN v_until;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_reopen_wanted(p_wanted_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_reopen_wanted(p_wanted_id uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_wanted_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  q record;
  e record;
  h record;
  v_items integer := 0;
  v_alerts integer := 0;
  v_failed integer := 0;
BEGIN
  -- Nobody can have the feature while either switch is off: empty the queue
  -- (a listing that goes live again later is queued again).
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches s
                  WHERE s.key = 'declutter_wanted' AND s.audience IN ('testers', 'everyone'))
     OR NOT EXISTS (SELECT 1 FROM public.feature_switches s
                     WHERE s.key = 'declutter' AND s.audience IN ('testers', 'everyone')) THEN
    DELETE FROM public.declutter_wanted_queue;
    RETURN jsonb_build_object('items', 0, 'alerts', 0, 'failed', 0, 'switch', 'off');
  END IF;
  FOR e IN SELECT w.id, w.user_id, w.what, w.expires_at FROM public.declutter_wanted w
            WHERE w.status = 'open' AND w.removed_at IS NULL AND w.expiry_told_at IS NULL
              AND w.expires_at > now() AND w.expires_at <= now() + interval '3 days'
            ORDER BY w.expires_at, w.id LIMIT 200 LOOP
    BEGIN
      UPDATE public.declutter_wanted SET expiry_told_at = now() WHERE id = e.id;
      IF public.declutter_wanted_alert_block(e.user_id) IS NULL THEN
        v_alerts := v_alerts + public.declutter_wanted_notify(e.user_id,
          'Your Wanted ends soon',
          -- DEC-429: the post can be kept up now, while it is still open (declutter_reopen_wanted below).
          'Your Wanted for "' || e.what || '" ends ' || to_char(e.expires_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD')
            || '. Tap to keep it up 30 more days.',
          '/declutter?tab=wanted');
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_wanted_sweep', 'expiry:' || e.id::text, SQLERRM);
    END;
  END LOOP;
  -- A photo whose check never came back (the app closed, or the check kept failing) goes to an admin after an hour. It
  -- stays hidden from members meanwhile, so skipping the check never gets a photo shown.
  FOR h IN SELECT w.id FROM public.declutter_wanted w
            WHERE w.status = 'open' AND w.removed_at IS NULL AND w.photo_added_at <= now() - interval '1 hour'
              AND EXISTS (SELECT 1 FROM unnest(w.photo_paths) AS p(path)
                           WHERE NOT p.path = ANY (w.photos_cleared) AND NOT p.path = ANY (w.photos_held))
            ORDER BY w.photo_added_at, w.id LIMIT 200 LOOP
    BEGIN
      PERFORM public.declutter_wanted_hold_photos(h.id, NULL, 'The automatic photo check did not finish.');
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_wanted_sweep', 'photo:' || h.id::text, SQLERRM);
    END;
  END LOOP;
  FOR q IN SELECT * FROM public.declutter_wanted_queue ORDER BY queued_at, item_id LIMIT 200 LOOP
    BEGIN
      v_alerts := v_alerts + public.declutter_wanted_match_item(q.item_id);
      DELETE FROM public.declutter_wanted_queue WHERE item_id = q.item_id;
      v_items := v_items + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      IF q.attempts + 1 >= 12 THEN
        -- Out of tries: drop the row (so a later go-live queues it afresh)
        -- and say so plainly.
        DELETE FROM public.declutter_wanted_queue WHERE item_id = q.item_id;
        PERFORM public.log_cron_defect('declutter_wanted_sweep', q.item_id::text,
          'gave up after 12 tries, no wanted alerts for this listing: ' || SQLERRM);
      ELSE
        UPDATE public.declutter_wanted_queue SET attempts = attempts + 1 WHERE item_id = q.item_id;
        PERFORM public.log_cron_defect('declutter_wanted_sweep', q.item_id::text, SQLERRM);
      END IF;
    END;
  END LOOP;
  RETURN jsonb_build_object('items', v_items, 'alerts', v_alerts, 'failed', v_failed);
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_wanted_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_sweep() TO service_role;
