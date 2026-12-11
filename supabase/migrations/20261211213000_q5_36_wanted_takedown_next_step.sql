-- Fix queue 12-03, packet Q5-36: DEC-448 (Declutter Wanted posts).
-- A taken-down Wanted post leaves the poster's list (declutter_my_wanted hides removed posts), so the notice ended on
-- the reason and the poster landed on a list without the post and no word on what to do. The notice now ends with the
-- next step. Restates declutter_admin_take_down_wanted from 20261211004101_q4_78_reports_resolve_together.sql with only
-- the format() line changed. CREATE OR REPLACE, same signature: replay-safe, grants restated.
-- PGlite proof: src/test/pglite/q536WantedTakedownNextStep.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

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
  -- CHANGED (DEC-574): every open report on this Wanted post is resolved with it.
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_wanted' AND reported_id = p_wanted_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_wanted_taken_down', 'declutter_wanted', p_wanted_id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id));
  PERFORM public.declutter_wanted_notify(w.user_id, 'Your Wanted post was taken down',
    -- FTU-1305: "Wanted post", never the bare noun "Your Wanted".
    -- DEC-448: the post vanishes from the poster's list, so the notice says what to do next.
    format('Your Wanted post for "%s" was taken down: %s. You can make a new Wanted post that follows the rules from the Wanted tab.', w.what, rtrim(v_note, '.!? ')), '/declutter?tab=wanted');
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_take_down_wanted(p_wanted_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;
