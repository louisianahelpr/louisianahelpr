-- FTU-1305 (fix queue 12-03 Q3-15, review): the Wanted notices called a post "your Wanted".
--
-- The audit found that the noun "a Wanted" / "your Wanted" is jargon to a first-time member; the app now says
-- "Wanted post" (or plain words like "what you're looking for") everywhere. Two server notices still said it:
--   * declutter_wanted_sweep (newest 20261203233703_declutter_wanted_keep_up.sql): 'Your Wanted ends soon' /
--     'Your Wanted for "crib" ends Fri, Dec 12. Tap to keep it up 30 more days.'
--   * declutter_admin_take_down_wanted (newest 20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql):
--     'Your Wanted for "crib" was taken down: <note>' (its title already said "Your Wanted post was taken down").
--
-- Fix, both restated whole from those newest definitions with only the words changed:
--   * the sweep: 'Your Wanted post ends soon' / 'Your Wanted post for "crib" ends Fri, Dec 12. Tap to keep it up 30
--     more days.'
--   * the take-down: 'Your Wanted post for "crib" was taken down: <note>'.
-- Nothing else changes: same checks, same order, same links. Grants restated as they are (sweep: service_role only;
-- take-down: authenticated + service_role, the body refuses anyone not admin).
--
-- REPLAY-SAFETY: CREATE OR REPLACE of functions created by earlier migrations; nothing here depends on a later one.
-- Proof: src/test/pglite/wantedNoticesSayWantedPost.pglite.mjs (applied 3x; NEW_MIGRATION=skip shows the old words).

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
          -- FTU-1305: "Wanted post", never the bare noun "Your Wanted".
          'Your Wanted post ends soon',
          -- DEC-429: the post can be kept up now, while it is still open (declutter_reopen_wanted below).
          'Your Wanted post for "' || e.what || '" ends ' || to_char(e.expires_at AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD')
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

CREATE OR REPLACE FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  w public.declutter_wanted%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO w FROM public.declutter_wanted WHERE id = p_wanted_id FOR UPDATE;
  IF NOT FOUND OR w.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF w.user_id = v_uid THEN
    RAISE EXCEPTION 'own_post' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_wanted' AND rp.reported_id = p_wanted_id) THEN
    RAISE EXCEPTION 'report_not_for_post' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_wanted
     SET status = 'closed', closed_at = COALESCE(closed_at, now()), removed_at = now(), photos_cleared = '{}'
   WHERE id = p_wanted_id;
  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_wanted_taken_down', 'declutter_wanted', p_wanted_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id));
  PERFORM public.declutter_wanted_notify(w.user_id, 'Your Wanted post was taken down',
    -- FTU-1305: "Wanted post", never the bare noun "Your Wanted".
    format('Your Wanted post for "%s" was taken down: %s', w.what, v_note), '/declutter?tab=wanted');
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;
