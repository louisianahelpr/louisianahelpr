-- Fix queue 1203 Q4-80 (Declutter: Selling tab and seller tools): DEC-348 and DEC-350.
--
-- DEC-348: away mode ended silently. declutter_away_return (newest 20261120015456) sent no notice when the hourly cron
-- put a seller back, and when the seller could not go back up (no pickup time, or out of Declutter) it put nothing back
-- yet still deleted the away row, so the card flipped to "Go away" with every listing still paused and no word why.
--   declutter_away_return: restated from 20261120015456 with two CHANGED parts: on the cron path it sends the seller ONE
--     notice, "You're back" (N listings for sale again) or why they stay paused (no pickup time -> /declutter/settings;
--     out of Declutter -> the plain reason). The row is still deleted so the hourly cron does not loop. The manual
--     "I'm back" path (declutter_come_back) sets declutter.away_manual for its transaction, and then no notice is sent:
--     the app's toast says it.
--   declutter_come_back: restated from 20261120015456. Before returning anything it now refuses, KEEPING the away row,
--     with pickup_windows_required (no pickup time: add one, tap I'm back again) or away_seller_out (the seller can't
--     sell right now). Nothing else changes.
-- DEC-350: paused and away days counted toward "make it free after N days" and the 14-day price nudge, because those
--   count from live_at and pause/relist/away never moved it. Now declutter_items.paused_at is stamped when a listing
--   goes to 'paused' (every path: Pause, bulk Pause, away mode) and, when it comes back to 'live', live_at moves forward
--   by the time it was paused (never past now). One BEFORE UPDATE OF status trigger, so every pause and return path is
--   covered, and declutter_auto_free_due, declutter_price_nudge_sweep and declutter_selling_home keep reading live_at
--   unchanged. A function that sets live_at itself on that same update is left alone.
--
-- MONEY: none moves. AUTHZ: no new member-callable function; the trigger function is not callable by members.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Grants restated as before.
-- Proof: src/test/pglite/q4-80AwayAndPausedClock.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

-- ---------------------------------------------------------------------------
-- DEC-350: the paused clock.
ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS paused_at timestamptz;
COMMENT ON COLUMN public.declutter_items.paused_at IS
  'DEC-350: when this listing was last paused; on its return to live, live_at moves forward by the paused span.';

CREATE OR REPLACE FUNCTION public.declutter_items_paused_clock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status = 'paused' AND OLD.status IS DISTINCT FROM 'paused' THEN
    NEW.paused_at := now();
  ELSIF OLD.status = 'paused' AND NEW.status IS DISTINCT FROM 'paused' THEN
    IF NEW.status = 'live' AND OLD.paused_at IS NOT NULL AND NEW.live_at IS NOT DISTINCT FROM OLD.live_at THEN
      NEW.live_at := least(now(), COALESCE(OLD.live_at, OLD.submitted_at, OLD.created_at) + (now() - OLD.paused_at));
    END IF;
    NEW.paused_at := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_paused_clock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_items_paused_clock ON public.declutter_items;
CREATE TRIGGER trg_declutter_items_paused_clock
  BEFORE UPDATE OF status ON public.declutter_items
  FOR EACH ROW EXECUTE FUNCTION public.declutter_items_paused_clock();

-- ---------------------------------------------------------------------------
-- DEC-348: the return says so.
CREATE OR REPLACE FUNCTION public.declutter_away_return(p_seller uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_away public.declutter_seller_away%ROWTYPE;
  v_ok boolean;
  v_has_times boolean;
  v_id uuid;
  v_n integer := 0;
  v_manual boolean := COALESCE(current_setting('declutter.away_manual', true), '') = '1';
BEGIN
  SELECT * INTO v_away FROM public.declutter_seller_away WHERE seller_id = p_seller FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  -- Relist's own checks (declutter_relist_listing): a pickup time on file; a seller out of Declutter stays paused.
  v_has_times := EXISTS (SELECT 1 FROM public.declutter_pickup_windows w WHERE w.seller_id = p_seller);
  v_ok := v_has_times AND NOT public.declutter_seller_out(p_seller);
  IF v_ok THEN
    FOREACH v_id IN ARRAY v_away.paused_item_ids LOOP
      BEGIN
        UPDATE public.declutter_items SET status = 'live', updated_at = now()
         WHERE id = v_id AND seller_id = p_seller AND status = 'paused';
        IF FOUND THEN
          v_n := v_n + 1;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        -- One listing that cannot go back up (a list-time check) stays paused for the seller; the rest still return.
        PERFORM public.log_cron_defect('declutter_away_return', v_id::text,
          format('away return of listing %s failed: %s (%s)', v_id, SQLERRM, SQLSTATE));
      END;
    END LOOP;
  END IF;
  -- CHANGED (DEC-348): the cron path tells the seller once, either what came back or why nothing did.
  IF NOT v_manual THEN
    IF NOT v_has_times THEN
      PERFORM public.declutter_notify(p_seller, 'declutter_listings', 'Your listings are still paused',
        'Away mode ended, but you have no pickup time saved. Add one, then put your listings back on sale.',
        '/declutter/settings');
    ELSIF NOT v_ok THEN
      PERFORM public.declutter_notify(p_seller, 'declutter_listings', 'Your listings are still paused',
        'Away mode ended, but you can''t sell on Declutter right now, so your listings stay paused.',
        '/declutter?tab=selling');
    ELSIF v_n > 0 THEN
      PERFORM public.declutter_notify(p_seller, 'declutter_listings', 'You''re back',
        CASE WHEN v_n = 1 THEN '1 listing is for sale again.' ELSE format('%s listings are for sale again.', v_n) END,
        '/declutter?tab=selling');
    END IF;
  END IF;
  DELETE FROM public.declutter_seller_away WHERE seller_id = p_seller;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_away_return(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_away_return(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_come_back()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  -- The ban gate (banGateCoverage); a banned seller's away row ends by itself on its date.
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_seller_away a WHERE a.seller_id = v_uid) THEN
    RAISE EXCEPTION 'not_away' USING ERRCODE = 'PT404', HINT = 'Your shop is already open.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('declutter_away:' || v_uid::text));
  -- CHANGED (DEC-348): nothing can go back up, so say why and KEEP the away row (they fix it and tap I'm back again).
  IF NOT EXISTS (SELECT 1 FROM public.declutter_pickup_windows w WHERE w.seller_id = v_uid) THEN
    RAISE EXCEPTION 'pickup_windows_required' USING ERRCODE = '22023';
  END IF;
  IF public.declutter_seller_out(v_uid) THEN
    RAISE EXCEPTION 'away_seller_out' USING ERRCODE = '42501',
      HINT = 'You can''t sell on Declutter right now, so your listings stay paused.';
  END IF;
  -- The app's toast says what came back; no bell notice on this path.
  PERFORM set_config('declutter.away_manual', '1', true);
  RETURN public.declutter_away_return(v_uid);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_come_back() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_come_back() TO authenticated, service_role;
