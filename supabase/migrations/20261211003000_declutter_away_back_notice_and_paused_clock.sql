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
-- DEC-350: paused and away days counted toward "make it free after N days", the 14-day price nudge and Selling's
--   price_drops, because those count from live_at and pause/relist/away never moved it. live_at itself is left alone:
--   saved-search "new matches", Browse's newest-first order and the owner's new-listing counts read it as "when it was
--   listed", so moving it would show a listing back from Pause or Away as new. Instead:
--     declutter_items.paused_at: stamped when a listing goes to 'paused' (every path: Pause, bulk Pause, away mode).
--     declutter_items.paused_seconds: on the way out of 'paused', the paused span is added to it. A fresh start (an
--       update that sets live_at itself) zeroes it.
--   One BEFORE UPDATE OF status, live_at trigger covers every pause and return path. Only these three now count from
--   live_at + paused_seconds, each restated from its newest definition with that one change:
--     declutter_auto_free_due (20261209210000), declutter_price_nudge_sweep (20261209190000),
--     declutter_selling_home (20261209190100, todo.price_drops and todo.price_drop_ids only).
-- MONEY: none moves. AUTHZ: no new member-callable function; the trigger function is not callable by members.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Grants restated as before.
-- Proof: src/test/pglite/q4-80AwayAndPausedClock.pglite.mjs (18 PASS applied 3x; NEW_MIGRATION=skip, which keeps the
-- prior sweeps, is red: a listing 4 days on sale after 10 days paused is made free).

-- ---------------------------------------------------------------------------
-- DEC-350: the paused clock.
ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS paused_seconds integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.declutter_items.paused_at IS
  'DEC-350: when this listing was last paused; cleared when it leaves paused.';
COMMENT ON COLUMN public.declutter_items.paused_seconds IS
  'DEC-350: seconds this listing spent paused since live_at. Auto-free, the price nudge and price_drops count from live_at + this.';

CREATE OR REPLACE FUNCTION public.declutter_items_paused_clock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.live_at IS DISTINCT FROM OLD.live_at THEN
    -- A fresh start (the update sets live_at itself): the clock starts again with nothing paused.
    NEW.paused_seconds := 0;
    NEW.paused_at := CASE WHEN NEW.status = 'paused' THEN now() END;
  ELSIF NEW.status = 'paused' AND OLD.status IS DISTINCT FROM 'paused' THEN
    NEW.paused_at := now();
  ELSIF OLD.status = 'paused' AND NEW.status IS DISTINCT FROM 'paused' THEN
    IF OLD.paused_at IS NOT NULL THEN
      NEW.paused_seconds := COALESCE(OLD.paused_seconds, 0)
        + greatest(0, floor(extract(epoch FROM now() - OLD.paused_at)))::integer;
    END IF;
    NEW.paused_at := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_items_paused_clock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_items_paused_clock ON public.declutter_items;
CREATE TRIGGER trg_declutter_items_paused_clock
  BEFORE UPDATE OF status, live_at ON public.declutter_items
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

-- ---------------------------------------------------------------------------
-- DEC-350: declutter_auto_free_due, restated from 20261211002000_q4_64_sweeps_send_one_summary_notice.sql (Q4-64 DEC-347 summary notices kept); CHANGED: counts from live_at + paused_seconds.
CREATE OR REPLACE FUNCTION public.declutter_auto_free_due()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
  it record;
  o record;
  v_days integer;
  v_buyers uuid[];
  b uuid;
BEGIN
  FOR it IN
    SELECT i.id, i.title, i.seller_id, COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(secs => i.paused_seconds) AS started
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE p.auto_free_days IS NOT NULL
       AND i.status = 'live'
       AND NOT i.seller_hidden
       AND i.current_price_cents > 0
       -- CHANGED 20261211003000 (DEC-350): days paused (Pause or away) do not count.
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(secs => i.paused_seconds)
           + make_interval(days => p.auto_free_days) <= now()
     ORDER BY i.id
       FOR UPDATE OF i
  LOOP
    -- One item at a time: a failure frees nothing for that item and never undoes the evening's other
    -- work (review #4); it is logged where ops sees it.
    BEGIN
      -- Claim with a fresh read of the day count, under the item lock: a seller who chose Never, or a
      -- later day, while the sweep waited on the lock is respected (review #3).
      SELECT p.auto_free_days INTO v_days FROM public.declutter_item_private p WHERE p.item_id = it.id FOR UPDATE;
      CONTINUE WHEN v_days IS NULL OR it.started + make_interval(days => v_days) > now();
      UPDATE public.declutter_item_private
         SET floor_price_cents = 0, drop_stop_cents = NULL, auto_free_days = NULL, auto_free_day12 = false, updated_at = now()
       WHERE item_id = it.id;
      -- Open offers close: an offer must be below the price, and the item is now free to claim.
      v_buyers := '{}';
      FOR o IN
        UPDATE public.declutter_offers
           SET status = 'voided', close_reason = 'free', closed_at = now(), updated_at = now()
         WHERE item_id = it.id AND status = 'open'
        RETURNING id, buyer_id
      LOOP
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (o.id, 'system', 'void');
        v_buyers := v_buyers || o.buyer_id;
      END LOOP;
      -- The watchers' "now free" notice: trg_declutter_items_price_drop_alert (Q2429).
      -- CHANGED 20261204004921 (DEC-387): a free item is picked up from the porch (a new free listing is ['porch'] only,
      -- useSellFlowState), and a free order takes only porch or pickup_home. A listing whose ways had no porch (meetup,
      -- seller delivery or shipping only) became "free" with no way to get it; it now allows the porch too.
      UPDATE public.declutter_items
         SET price_cents = 0, current_price_cents = 0, updated_at = now(),
             handovers = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN handovers
                              ELSE array_append(handovers, 'porch') END,
             porch_ok = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN porch_ok ELSE true END
       WHERE id = it.id;
      -- Each buyer whose offer closed is told, unless the watchers' alert just told them (one notice,
      -- not two; and never none, e.g. a watcher over the daily alert cap: review #1).
      FOREACH b IN ARRAY v_buyers LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                               WHERE a.item_id = it.id AND a.user_id = b AND a.sent_at = now());
        PERFORM public.declutter_notify(b, 'new_offers', 'Now free',
          -- CHANGED 20261204004921 (DEC-393): nobody claims a free item since Q2487; people ask and the giver picks.
          format('"%s" is now free, so your offer is closed. Nothing was charged. Open it to ask for it.', it.title),
          '/declutter/item/' || it.id::text, it.seller_id);
      END LOOP;
      -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
      PERFORM public.declutter_notify_rollup(it.seller_id, 'info', 'Your item is now free',
        format('"%s" didn''t sell in %s days, so it is now free, as you asked.%s', it.title, v_days,
          -- HAUL-OPT-IN: the haul-away line only for a seller who asked to be offered one.
          CASE WHEN v_days <= 14 AND public.declutter_haul_away_opted_in(it.id) THEN ' One more chance before haul-away.' ELSE '' END),
        '/declutter/item/' || it.id::text,
        'Your items are now free',
        '%s of your items didn''t sell by the day you picked, so they are now free, as you asked.');
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_auto_free_due: item % not made free: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_auto_free_due', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_auto_free_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_auto_free_due() TO service_role;

-- ---------------------------------------------------------------------------
-- DEC-350: declutter_price_nudge_sweep, restated from 20261211002000_q4_64_sweeps_send_one_summary_notice.sql (Q4-64 DEC-347 summary notices kept); CHANGED: counts from live_at + paused_seconds.
CREATE OR REPLACE FUNCTION public.declutter_price_nudge_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_cents integer;
  v_claimed uuid;
  v_told integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  FOR r IN
    SELECT i.id, i.seller_id, i.title, i.current_price_cents, p.floor_price_cents
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.status = 'live'
       AND i.current_price_cents > 0
       AND NOT COALESCE(i.is_seed, false)
       -- Owner rule: test stuff never shows. A test account's or a seed profile's listing is never nudged.
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = i.seller_id)
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = i.seller_id AND pr.is_seed)
       AND i.live_at IS NOT NULL
       -- CHANGED 20261211003000 (DEC-350): days paused (Pause or away) do not count.
       AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= now()
       AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
       AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = i.id AND o.status = 'accepted')
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                        WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid'))
       -- CHANGED 20261209190000 (DEC-354): a listing in a running shop sale cannot have its price changed (Change price
       -- refuses "End your sale to change prices"), so it is never told to drop it.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_price_nudges n
                        WHERE n.item_id = i.id AND n.notified_at > now() - interval '14 days')
       AND public.feature_enabled_for_user('declutter', i.seller_id)
       AND NOT public.declutter_member_out(i.seller_id)
     ORDER BY i.id
     LIMIT 500
  LOOP
    BEGIN
      v_cents := public.declutter_price_nudge_cents(r.current_price_cents, r.floor_price_cents);
      CONTINUE WHEN v_cents IS NULL;
      -- Claim first: a listing another run told in the last 14 days is never told twice.
      v_claimed := NULL;
      INSERT INTO public.declutter_price_nudges AS n (item_id, notified_at) VALUES (r.id, now())
        ON CONFLICT (item_id) DO UPDATE SET notified_at = now()
        WHERE n.notified_at <= now() - interval '14 days'
        RETURNING n.item_id INTO v_claimed;
      CONTINUE WHEN v_claimed IS NULL;
      -- CHANGED (Q4-64 DEC-347): one summary per seller per run; a single listing keeps its manage=<id>&drop=1 link.
      PERFORM public.declutter_notify_rollup(r.seller_id, 'declutter_listings',
        format('%s hasn''t sold yet. Drop the price?', r.title),
        format('Try $%s, about 15%% less. Nothing changes until you save it.', v_cents / 100),
        '/declutter?tab=selling&manage=' || r.id::text || '&drop=1',
        'Listings that haven''t sold',
        '%s of your listings haven''t sold in 2 weeks. Open Selling to drop a price. Nothing changes until you save it.',
        r.seller_id, '%hasn''t sold yet. Drop the price?');
      v_told := v_told + 1;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_price_nudge_sweep', r.id::text,
        format('price nudge for listing %s failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  RETURN jsonb_build_object('told', v_told, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_price_nudge_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_price_nudge_sweep() TO service_role;

-- ---------------------------------------------------------------------------
-- DEC-350: declutter_selling_home, restated from 20261209190100_declutter_selling_home_keeps_refunds_and_nudge_rules.sql; CHANGED: counts from live_at + paused_seconds.
CREATE OR REPLACE FUNCTION public.declutter_selling_home()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_week jsonb;
  v_last jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- CHANGED 20261209171446 (DEC-246): items_cents is already the bundle-discounted total (checkout sums the discounted line prices;
  -- bundle_discount_cents is kept for the record), so it is no longer taken off twice. A refund after the handover
  -- leaves the order 'handed_over'; what it took back is the payout's refunded_cents (declutter_rebook_payout), so it
  -- comes off the earnings, and a sale refunded in full (items and all) is no longer counted as a sale.
  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM (SELECT o2.paid_at,
                 greatest(0, o2.items_cents - least(COALESCE(p.refunded_cents, 0), o2.items_cents)) AS earned,
                 COALESCE(p.refunded_cents, 0) > 0 AND COALESCE(p.refunded_cents, 0) >= o2.items_cents AS refunded_whole
            FROM public.declutter_orders o2
            LEFT JOIN public.declutter_payouts p ON p.order_id = o2.id
           WHERE o2.seller_id = v_uid
             AND o2.status IN ('paid', 'handed_over')
             AND o2.paid_at > v_now - interval '14 days'
             -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
             AND o2.items_cents > 0) o;

  v_week := v_week || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at > v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at <= v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');

  v_week := v_week || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at > v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at <= v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');

  RETURN jsonb_build_object(
    'week', v_week,
    'last_week', v_last,
    'todo', jsonb_build_object(
      'to_relist', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'paused'),
      'price_drops', (
        SELECT count(*)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      -- CHANGED 20261209190000 (DEC-354): which listings those are, oldest live first, so Selling's "Drop prices" opens
      -- exactly the listings this count holds (the floor is private to this read; the screen cannot tell on its own).
      'price_drop_ids', (
        SELECT COALESCE(jsonb_agg(i.id ORDER BY i.live_at, i.id), '[]'::jsonb)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + make_interval(secs => i.paused_seconds) + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      'savers_to_offer', (
        SELECT count(*)
          FROM public.declutter_items i
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents >= 200
           AND EXISTS (SELECT 1 FROM public.declutter_watchlist w WHERE w.item_id = i.id AND w.user_id <> v_uid)
           AND NOT EXISTS (SELECT 1 FROM public.declutter_saver_offer_sends s
                            WHERE s.item_id = i.id AND s.created_at > v_now - interval '24 hours'))),
    -- CHANGED 20261209083513 (FTU-1782): "items for sale, worth $X if they sell" counts priced listings only, so a
    -- free giveaway never reads as "1 item for sale, worth $0 if it sells".
    'live_count', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'live'
                     AND i.current_price_cents > 0),
    'live_value_cents', (SELECT COALESCE(sum(i.current_price_cents), 0) FROM public.declutter_items i
                          WHERE i.seller_id = v_uid AND i.status = 'live' AND i.current_price_cents > 0));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_selling_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_selling_home() TO authenticated, service_role;
