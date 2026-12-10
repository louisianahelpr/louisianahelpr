-- Fix queue 12-03 Q4-79 (DEC-307): saved-search and Wanted alerts went out for a new listing before its photo check.
--
-- A listing goes live at Post and the automatic check runs right after (LEAD-POST-SLOW). The triggers
-- saved_search_on_item_live and declutter_wanted_on_item_live queue it the moment it is live, and
-- deliver_saved_search_item_alerts (queue every minute) and declutter_wanted_sweep checked only that it is live. So a
-- listing the check then took down (declutter_record_ai_check -> pending_review) had already been pushed to members,
-- title and link included.
--
-- Fix: both wait for the check. Unless an admin approved the listing since it went live (admin_approved_at >=
-- live_at, the admin's decision stands, as in declutter_record_ai_check):
--   * flagged (declutter_item_private.ai_flag_reason set): no alert, dropped from the queue;
--   * not checked yet (ai_checked_at null) and live under 30 minutes: stays queued (saved search: retry in 2 minutes;
--     Wanted: the next sweep). After 30 minutes the unchecked-hold fail-safe has decided: a listing it held is no
--     longer live and drops out on the existing status check; one still live is alerted as before.
-- Both functions are restated VERBATIM from their newest definitions
-- (20261206150101_declutter_saved_search_alert_free_word.sql, 20261207163627_wanted_notices_say_wanted_post.sql);
-- only the lines marked "CHANGED 20261209172403" are new. No money moves; grants restated (service_role only).
-- Replay-safe: CREATE OR REPLACE of the same signatures.
-- Proof: src/test/pglite/q479AlertsWaitForCheck.pglite.mjs (applied 3x; red with NEW_MIGRATION=skip).
-- Guard: src/test/fixQueue1203/q4-79.test.tsx (DEC-307).

CREATE OR REPLACE FUNCTION public.deliver_saved_search_item_alerts(p_item uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_item public.declutter_items%ROWTYPE;
  r record;
  v_ids uuid[];
  v_email_ids uuid[];
  v_sent integer := 0;
  v_title text := 'New item matches your saved search';
  v_price text;
  v_total integer;
  v_message text;
  v_link text;
  v_seller_seed boolean;
  v_rerun boolean;
  v_more integer;
  v_retry timestamptz;
  -- CHANGED 20261209172403 (DEC-307): the listing's photo check.
  v_ai_checked timestamptz;
  v_ai_flag text;
BEGIN
  -- FOR SHARE NOWAIT: a sale cannot take the item between this check and the
  -- sends; a held row raises lock_not_available and stays queued.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item FOR SHARE NOWAIT;
  IF NOT FOUND
     OR v_item.status <> 'live'
     OR (COALESCE(v_item.is_seed, false) AND public.seed_jobs_hidden_publicly())
     OR public.declutter_seller_hidden(v_item.seller_id)
  THEN
    RETURN 0;
  END IF;

  -- CHANGED 20261209172403 (DEC-307): no alert goes out before the listing's photo check says it is fine. A listing
  -- goes live at Post and is checked right after (LEAD-POST-SLOW); this queue runs every minute, so it used to alert
  -- before the check and a listing the check then took down had already been sent to members. Unless an admin
  -- approved it since it went live (their decision stands): a flagged listing is dropped, and an unchecked one waits
  -- on the queue (2 minutes) for up to 30 minutes after it went live. After that the unchecked-hold fail-safe
  -- (declutter_hold_unchecked_listings) has decided: a listing it held is no longer live and was dropped above.
  SELECT pv.ai_checked_at, pv.ai_flag_reason INTO v_ai_checked, v_ai_flag
    FROM public.declutter_item_private pv WHERE pv.item_id = v_item.id;
  IF v_item.admin_approved_at IS NULL OR v_item.live_at IS NULL OR v_item.admin_approved_at < v_item.live_at THEN
    IF v_ai_flag IS NOT NULL THEN
      RETURN 0;
    END IF;
    IF v_ai_checked IS NULL AND COALESCE(v_item.live_at, now()) > now() - interval '30 minutes' THEN
      INSERT INTO public.saved_search_item_queue (item_id, retry_after) VALUES (v_item.id, now() + interval '2 minutes')
      ON CONFLICT (item_id) DO UPDATE SET retry_after = EXCLUDED.retry_after;
      RETURN 0;
    END IF;
  END IF;

  v_link := '/declutter/item/' || v_item.id::text;
  -- Q137: a test seller never alerts a real member, in the app OR by email
  -- (declutter_notify drops only the in-app row; this skips the whole send).
  v_seller_seed := COALESCE((SELECT sp.is_seed FROM public.profiles sp WHERE sp.user_id = v_item.seller_id), false);
  -- DEC-006: the alert names the price the card it links to shows (fee included).
  v_total := public.declutter_buyer_total_cents(v_item.current_price_cents);
  -- CHANGED 20261206150101 (DEC-002): the card's label exactly (buyerPriceLabel): "Free" for a free item, otherwise
  -- the fee-included total with two decimals.
  v_price := CASE WHEN v_total <= 0 THEN 'Free'
                  ELSE '$' || to_char(v_total / 100.0, 'FM999999990.00') END;
  -- BUY-50: a listing with match rows was matched before; this run is for the searches still owed it.
  v_rerun := EXISTS (SELECT 1 FROM public.saved_search_item_matches m WHERE m.item_id = v_item.id);

  FOR r IN
    SELECT
      s.user_id,
      (ARRAY_AGG(s.name ORDER BY s.created_at DESC) FILTER (WHERE s.last_notified_at IS NULL OR s.last_notified_at < now() - interval '1 hour'))[1] AS search_name,
      ARRAY_AGG(s.id ORDER BY s.id) FILTER (WHERE s.last_notified_at IS NULL OR s.last_notified_at < now() - interval '1 hour') AS search_ids,
      ARRAY_AGG(s.id ORDER BY s.id)                     AS all_ids,
      MIN(s.last_notified_at) FILTER (WHERE s.last_notified_at >= now() - interval '1 hour') + interval '1 hour' AS free_at
    FROM public.saved_searches s
    JOIN public.profiles p ON p.user_id = s.user_id
    LEFT JOIN public.notification_preferences np ON np.user_id = s.user_id
    WHERE s.section = 'declutter'
      AND s.notify_enabled = true
      AND p.email_verified
      AND COALESCE(p.ban_status, 'active') = 'active'
      AND s.user_id <> v_item.seller_id
      AND (NOT v_seller_seed OR COALESCE(p.is_seed, false))
      -- DEC-458: no App (push) switch gate here. declutter_wanted is the App column; push is gated by
      -- fan_out_push_on_notification and email by send-notification-email (email_declutter_wanted), so the bell row
      -- always lands ("Everything still shows in your notifications").
      AND NOT COALESCE(np.saved_searches_paused, false)
      -- Declutter Browse for THIS member: the switch is theirs.
      AND public.feature_enabled_for_user('declutter', s.user_id)
      AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                       WHERE (b.blocker_id = s.user_id AND b.blocked_id = v_item.seller_id)
                          OR (b.blocker_id = v_item.seller_id AND b.blocked_id = s.user_id))
      AND (s.category IS NULL OR s.category = v_item.category)
      -- DEC-006: the budget is the price the buyer sees (fee included), as Browse's price filter reads it.
      AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(v_item.current_price_cents) <= s.max_budget * 100)
      AND (s.min_budget IS NULL OR public.declutter_buyer_total_cents(v_item.current_price_cents) >= s.min_budget * 100)
      -- Declutter Browse's rule (DA-1): every word, in the title, description or category, plurals folded.
      AND public.declutter_search_matches(s.query, v_item.title, v_item.description, v_item.category)
      -- BUY-13: Free, porch pickup, price drops and condition, as Declutter Browse applies them.
      AND (NOT s.free_only OR v_item.current_price_cents = 0)
      AND (NOT s.drops_only OR (v_item.sale_mode = 'offers' AND NOT v_item.drops_stopped AND COALESCE(v_item.drop_pct, 5) > 0))
      AND (cardinality(s.conditions) = 0 OR v_item.condition_stars = ANY (s.conditions))
      -- DEC-009: Open to trades, and "How you get it" as one group with porch pickup (Browse's offersWay): an item
      -- offering ANY picked way passes. Porch reads porch_ok; Helpr delivery is open on every paid item; meet up and
      -- seller delivers need the seller's tick, and an older item with no ticks allows every way.
      AND (NOT s.trades_only OR v_item.accepts_trades)
      AND ((NOT s.porch_only AND cardinality(s.ways) = 0)
           OR (s.porch_only AND v_item.porch_ok)
           OR ('delivery' = ANY (s.ways) AND v_item.current_price_cents > 0)
           OR EXISTS (SELECT 1 FROM unnest(s.ways) w
                       WHERE w IN ('meetup', 'seller_delivery') AND (v_item.handovers IS NULL OR w = ANY (v_item.handovers))))
      -- BUY-49: from where the search was saved; else the profile, as before.
      AND (s.radius_miles IS NULL
           OR (COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
               AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), v_item.area_lat::numeric, v_item.area_lng::numeric) <= s.radius_miles))
      -- BUY-50: on a re-run, never a search already told of this listing. BUY-52: a search with no row for it is
      -- reached too (its price dropped into that search's budget; else the filters above still say no).
      AND (NOT v_rerun OR NOT EXISTS (SELECT 1 FROM public.saved_search_item_matches m
                                       WHERE m.item_id = v_item.id AND m.search_id = s.id AND NOT m.held))
    GROUP BY s.user_id
    ORDER BY s.user_id
  LOOP
    v_ids := NULL;
    IF r.search_ids IS NOT NULL THEN
      -- The deliver_saved_search_alert lock: a concurrent send for the same
      -- searches waits, then finds the throttle spent.
      SELECT ARRAY_AGG(x.id)
        INTO v_ids
        FROM (
          SELECT s.id
            FROM public.saved_searches s
           WHERE s.id = ANY(r.search_ids)
             AND s.notify_enabled = true
             AND (s.last_notified_at IS NULL OR s.last_notified_at < now() - interval '1 hour')
           ORDER BY s.id
             FOR UPDATE
        ) x;
    END IF;

    IF v_ids IS NULL THEN
      -- BUY-50: inside the member's hour. Held, and the listing comes back when the hour is up.
      INSERT INTO public.saved_search_item_matches (item_id, search_id, held, at)
        SELECT v_item.id, x, true, now() FROM unnest(r.all_ids) x
      ON CONFLICT (item_id, search_id) DO UPDATE SET held = true, at = now();
      v_retry := LEAST(v_retry, COALESCE(r.free_at, now() + interval '1 hour'));
      CONTINUE;
    END IF;

    UPDATE public.saved_searches SET last_notified_at = now() WHERE id = ANY(v_ids);

    -- BUY-50: the listings held for this member's searches are told now, with this one; the live ones are counted.
    WITH told AS (
      UPDATE public.saved_search_item_matches m
         SET held = false, at = now()
       WHERE m.held
         AND m.item_id <> v_item.id
         AND m.search_id IN (SELECT s.id FROM public.saved_searches s WHERE s.user_id = r.user_id AND s.section = 'declutter')
      RETURNING m.item_id
    )
    SELECT COUNT(DISTINCT t.item_id) INTO v_more
      FROM told t JOIN public.declutter_items i ON i.id = t.item_id AND i.status = 'live';
    INSERT INTO public.saved_search_item_matches (item_id, search_id, held, at)
      SELECT v_item.id, x, false, now() FROM unnest(r.all_ids) x
    ON CONFLICT (item_id, search_id) DO UPDATE SET held = false, at = now();

    -- D4-15: the default name already carries its own quotes and "in Declutter" (src/lib/savedSearches.ts defaultName),
    -- so it is written as it is. Only a name with neither is quoted here.
    v_message := 'Something new matches '
      || CASE WHEN r.search_name ~ '["“”]' OR r.search_name ~ ' in Declutter$' THEN r.search_name
              ELSE '"' || r.search_name || '"' END
      || ': ' || v_item.title || ' (' || v_price || ')'
      || CASE WHEN v_more > 0 THEN ', and ' || v_more || ' more' ELSE '' END;
    -- Q2464: a Declutter kind, so the bell, push and email follow Wanted matches.
    PERFORM public.declutter_notify(r.user_id, 'declutter_wanted', v_title, v_message, v_link, v_item.seller_id);

    SELECT ARRAY_AGG(s.id)
      INTO v_email_ids
      FROM public.saved_searches s
     WHERE s.id = ANY(v_ids)
       AND s.notify_email
       AND (s.last_emailed_at IS NULL OR s.last_emailed_at < now() - interval '1 day');
    IF v_email_ids IS NOT NULL THEN
      UPDATE public.saved_searches SET last_emailed_at = now() WHERE id = ANY(v_email_ids);
      PERFORM net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
        ),
        body := jsonb_build_object(
          'user_id', r.user_id,
          'title', v_title,
          'message', v_message,
          'type', 'declutter_wanted',
          'link', v_link
        )
      );
    END IF;
    v_sent := v_sent + 1;
  END LOOP;

  -- BUY-50: someone is still owed this listing: back on the queue for the end of the earliest hour.
  -- (sweep_saved_search_alert_queue deleted the row just before this call; a failure rolls this back with it.)
  IF v_retry IS NOT NULL THEN
    INSERT INTO public.saved_search_item_queue (item_id, retry_after) VALUES (v_item.id, v_retry)
    ON CONFLICT (item_id) DO UPDATE SET retry_after = EXCLUDED.retry_after, attempts = 0;
  END IF;

  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.deliver_saved_search_item_alerts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_saved_search_item_alerts(uuid) TO service_role;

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
  g record; -- CHANGED 20261209172403 (DEC-307)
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
      -- CHANGED 20261209172403 (DEC-307): Wanted matches wait for the listing's photo check, the same rule as
      -- deliver_saved_search_item_alerts: unless an admin approved it since it went live, a flagged listing is
      -- dropped from the queue, and an unchecked one stays queued for up to 30 minutes after it went live.
      SELECT i.live_at, i.admin_approved_at, pv.ai_checked_at, pv.ai_flag_reason INTO g
        FROM public.declutter_items i LEFT JOIN public.declutter_item_private pv ON pv.item_id = i.id
       WHERE i.id = q.item_id;
      IF FOUND AND (g.admin_approved_at IS NULL OR g.live_at IS NULL OR g.admin_approved_at < g.live_at) THEN
        IF g.ai_flag_reason IS NOT NULL THEN
          DELETE FROM public.declutter_wanted_queue WHERE item_id = q.item_id;
          CONTINUE;
        END IF;
        IF g.ai_checked_at IS NULL AND COALESCE(g.live_at, now()) > now() - interval '30 minutes' THEN
          CONTINUE;
        END IF;
      END IF;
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
