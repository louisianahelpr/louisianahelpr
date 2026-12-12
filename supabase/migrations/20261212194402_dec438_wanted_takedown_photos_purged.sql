-- Declutter deep audit 12-03, DEC-438: a taken-down Wanted post's photos stayed at their public URLs for good.
--
-- declutter_admin_take_down_wanted kept photo_paths, and the owner-only storage DELETE policy refuses while any
-- declutter_wanted row names a path, and the poster can no longer see the removed post. So a photo taken down for
-- nudity or an address kept serving to anyone who had its URL.
--
-- Fix (no new edge function): the existing declutter-photo-purge cron removes queued paths through the Storage API
-- (service role) from the same job-photos bucket every 15 minutes. So:
--   1. declutter_photo_purge_queue's path CHECK also accepts the Wanted photo shape <uid>/wanted/<wanted id>/<file>
--      (constraint name read on prod 2026-12-12: declutter_photo_purge_queue_storage_path_check). The item_folder
--      CHECK (third segment = item_id) is unchanged; for a Wanted photo item_id holds the Wanted post's id.
--   2. declutter_admin_take_down_wanted (restated from 20261211213000_q5_36_wanted_takedown_next_step.sql) clears
--      photo_paths and photos_held, queues the post's own-folder paths for removal, and keeps the paths in the
--      admin_audit_log details.
-- Replay-safe: DROP CONSTRAINT IF EXISTS + ADD, CREATE OR REPLACE, grants restated.
-- PGlite proof: src/test/pglite/dec438WantedTakedownPhotosPurged.pglite.mjs (applied 3x).

ALTER TABLE public.declutter_photo_purge_queue DROP CONSTRAINT IF EXISTS declutter_photo_purge_queue_storage_path_check;
ALTER TABLE public.declutter_photo_purge_queue ADD CONSTRAINT declutter_photo_purge_queue_storage_path_check
  CHECK (storage_path ~ '^[0-9a-f-]{36}/(declutter|wanted)/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$');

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
  v_paths text[];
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
  -- CHANGED (DEC-438): the post's photos are detached and queued for removal from the public bucket. The paths are kept
  -- in the audit row below, so the record still names which photos were taken down.
  v_paths := COALESCE(w.photo_paths, '{}'::text[]);
  UPDATE public.declutter_wanted
     SET status = 'closed', closed_at = COALESCE(closed_at, now()), removed_at = now(), photos_cleared = '{}',
         photo_paths = '{}', photos_held = '{}'
   WHERE id = p_wanted_id;
  INSERT INTO public.declutter_photo_purge_queue (storage_path, item_id, seller_id)
  SELECT p.path, p_wanted_id, w.user_id
    FROM unnest(v_paths) AS p(path)
   WHERE p.path ~ ('^' || w.user_id::text || '/wanted/' || p_wanted_id::text || '/[A-Za-z0-9._-]{1,100}$')
  ON CONFLICT (storage_path) DO NOTHING;
  -- CHANGED (DEC-574): every open report on this Wanted post is resolved with it.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_wanted' AND reported_id = p_wanted_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_wanted_taken_down', 'declutter_wanted', p_wanted_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id, 'photo_paths', to_jsonb(v_paths)));
  PERFORM public.declutter_wanted_notify(w.user_id, 'Your Wanted post was taken down',
    -- FTU-1305: "Wanted post", never the bare noun "Your Wanted".
    -- DEC-448: the post vanishes from the poster's list, so the notice says what to do next.
    format('Your Wanted post for "%s" was taken down: %s. You can make a new Wanted post that follows the rules from the Wanted tab.', w.what, rtrim(v_note, '.!? ')), '/declutter?tab=wanted');
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;
