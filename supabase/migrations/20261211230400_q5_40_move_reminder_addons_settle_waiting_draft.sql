-- Q5-40 (DEC-553, DEC-549). Restates declutter_move_reminder_sweep (newest before this: 20261030221156) with two changes:
-- both notices name the two add-ons built for the moment (a Helpr for moving day, a haul-away) and open the moving-sale
-- screen where those buttons are (/declutter/sell?mode=moving). Nothing else about who is told, or when, changes.
-- Haul-away is opt-in only (owner 2026-11-20, 20261120152652): the haul-away is named only when at least one of the
-- seller's moving-sale listings has haul-away turned on (declutter_haul_away_opted_in); otherwise only the Helpr.
-- Also: a draft the seller posts herself while her manager's submission is still "waiting" settles that submission, so
-- it leaves "Waiting for your OK" and the manager is no longer blocked (waiting_for_seller).
CREATE OR REPLACE FUNCTION public.declutter_move_reminder_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  r record;
  v_kind text;
  v_claimed uuid;
  v_haul boolean;
  v_next text;
  v_told integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  FOR r IN
    SELECT s.seller_id, s.move_out_on, s.up, s.live
      FROM (
        SELECT i.seller_id,
               max(p.move_out_on) AS move_out_on,
               count(*) FILTER (WHERE i.status IN ('live', 'paused'))::integer AS up,
               count(*) FILTER (WHERE i.status = 'live')::integer AS live
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.in_moving_sale
           AND i.status IN ('draft', 'pending_review', 'live', 'paused', 'reserved')
           AND NOT COALESCE(i.is_seed, false)
         GROUP BY i.seller_id
      ) s
     WHERE s.move_out_on IS NOT NULL
       -- Owner rule: test stuff never shows.
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = s.seller_id)
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = s.seller_id AND pr.is_seed)
       -- The seller's own choice: Listings notices off means none of this.
       AND NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = s.seller_id AND np.declutter_listings IS FALSE)
       AND public.feature_enabled_for_user('declutter', s.seller_id)
       AND public.feature_enabled_for_user('declutter_moving_out', s.seller_id)
       AND NOT public.declutter_member_out(s.seller_id)
     ORDER BY s.seller_id
     LIMIT 500
  LOOP
    BEGIN
      v_kind := CASE
        WHEN r.move_out_on = v_today + 1 AND r.up > 0 THEN 'day_before'
        WHEN r.move_out_on BETWEEN v_today - 3 AND v_today - 1 AND r.live > 0 THEN 'day_after'
      END;
      CONTINUE WHEN v_kind IS NULL;
      -- Claim first: two runs never tell a seller twice.
      v_claimed := NULL;
      INSERT INTO public.declutter_move_reminders (seller_id, move_out_on, kind)
        VALUES (r.seller_id, r.move_out_on, v_kind)
        ON CONFLICT (seller_id, move_out_on, kind) DO NOTHING
        RETURNING seller_id INTO v_claimed;
      CONTINUE WHEN v_claimed IS NULL;
      v_haul := EXISTS (
        SELECT 1 FROM public.declutter_items i
         WHERE i.seller_id = r.seller_id AND i.in_moving_sale
           AND i.status IN ('draft', 'pending_review', 'live', 'paused', 'reserved')
           AND public.declutter_haul_away_opted_in(i.id));
      v_next := CASE WHEN v_haul
        THEN 'Take down what''s left, book a Helpr for moving day, or have a Helpr haul away what didn''t sell.'
        ELSE 'Take down what''s left or book a Helpr for moving day.' END;
      IF v_kind = 'day_before' THEN
        PERFORM public.declutter_notify(r.seller_id, 'declutter_listings',
          'Your move is tomorrow', v_next,
          '/declutter/sell?mode=moving', NULL);
      ELSE
        PERFORM public.declutter_notify(r.seller_id, 'declutter_listings',
          'Your move date has passed',
          format('%s still up. %s',
                 CASE WHEN r.live = 1 THEN '1 listing is' ELSE r.live || ' listings are' END, v_next),
          '/declutter/sell?mode=moving', NULL);
      END IF;
      v_told := v_told + 1;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_move_reminder_sweep', r.seller_id::text,
        format('move reminder for seller %s failed: %s (%s)', r.seller_id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  RETURN jsonb_build_object('told', v_told, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_move_reminder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_move_reminder_sweep() TO service_role;

-- DEC-549. Not a boolean function: a trigger function, no arguments to validate.
CREATE OR REPLACE FUNCTION public.declutter_settle_waiting_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  UPDATE public.declutter_manager_submissions
     SET status = 'approved', decided_at = now()
   WHERE item_id = NEW.id AND status = 'waiting';
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_settle_waiting_submission() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS declutter_items_settle_waiting_submission ON public.declutter_items;
CREATE TRIGGER declutter_items_settle_waiting_submission
  AFTER UPDATE OF status ON public.declutter_items
  FOR EACH ROW
  WHEN (OLD.status = 'draft' AND NEW.status IS DISTINCT FROM 'draft')
  EXECUTE FUNCTION public.declutter_settle_waiting_submission();
