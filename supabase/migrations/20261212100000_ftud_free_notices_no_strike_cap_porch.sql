-- FTUD-180, FTUD-183, FTUD-184 (Declutter first-time-user audit 12-11): free giveaway notices.
--  180: sweep_declutter_free_asks told an asker "Your pickup time passed" when the giver simply didn't pick anyone. It
--       now says "Nobody was picked in time" and "No strike". Restated from 20261108202546; only that notice changed.
--  183: declutter_price_drop_alert: a "now free" alert (price_cents 0 in declutter_price_alerts) no longer counts toward
--       a watcher's 5 price notices a day. Restated from 20261211210250; only the cap's count changed. The alert's
--       next step ("Open it to ask for it...") is already in that migration.
--  184: declutter_auto_free_due: the seller's "Your item is now free" says people can ask and she picks, and says when
--       this run turned porch pickup on. Restated from 20261211003000; only the notice (and v_porch_added) changed.
-- Proof: src/test/pglite/ftudFreeNotices.pglite.mjs (3 replays).

CREATE OR REPLACE FUNCTION public.sweep_declutter_free_asks(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ids uuid[];
  v_done integer := 0;
  r record;
  v_time text;
BEGIN
  -- a. CLOSE every open ask whose own time has passed.
  WITH closed AS (
    UPDATE public.declutter_free_requests q SET status = 'expired', closed_at = p_now
     WHERE q.status = 'open'
       AND ((q.pickup_at IS NOT NULL AND q.pickup_at <= p_now)
            -- M3 (audit 11-08): an ask with no pickup time (older app builds) ends 48 hours after it was made.
            OR (q.pickup_at IS NULL AND q.created_at <= p_now - interval '48 hours'))
    RETURNING q.id
  )
  SELECT array_agg(c.id) INTO v_ids FROM closed c;
  v_done := COALESCE(cardinality(v_ids), 0);
  IF v_done > 0 THEN
    FOR r IN
      SELECT q.requester_id, q.seller_id, q.item_id, COALESCE(NULLIF(btrim(i.title), ''), 'the free item') AS what,
             q.pickup_at IS NULL AS no_time
        FROM public.declutter_free_requests q
        JOIN public.declutter_items i ON i.id = q.item_id
       WHERE q.id = ANY (v_ids) AND COALESCE(i.is_seed, false) = false
    LOOP
      IF r.no_time THEN
        PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'Your ask ended',
          format('The giver didn''t pick anyone for "%s" within 48 hours. Ask again with a pickup time if it''s still up.', r.what),
          '/declutter/item/' || r.item_id::text, r.seller_id);
      ELSE
      -- CHANGED (FTUD-180): the giver simply didn't pick anyone; nothing the asker did, so it says no strike.
      PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'Nobody was picked in time',
        format('The giver didn''t pick anyone for "%s" before your pickup time. No strike. Ask again with a new time if it''s still up.', r.what),
        '/declutter/item/' || r.item_id::text, r.seller_id);
      END IF;
    END LOOP;
    FOR r IN
      SELECT q.seller_id, q.item_id, count(*)::int AS n, COALESCE(NULLIF(btrim(max(i.title)), ''), 'your free item') AS what,
             q.pickup_at IS NULL AS no_time
        FROM public.declutter_free_requests q
        JOIN public.declutter_items i ON i.id = q.item_id
       WHERE q.id = ANY (v_ids) AND COALESCE(i.is_seed, false) = false
       GROUP BY q.seller_id, q.item_id, (q.pickup_at IS NULL)
    LOOP
      PERFORM public.declutter_notify(r.seller_id, 'declutter_offers', 'An ask ended',
        format(CASE WHEN r.no_time THEN '%s for "%s" ended: nobody was picked within 48 hours. Anyone can ask again.'
                    ELSE '%s for "%s" ended: the pickup time passed before you picked. Anyone can ask again.' END,
               CASE WHEN r.n = 1 THEN '1 ask' ELSE r.n::text || ' asks' END, r.what),
        '/declutter/item/' || r.item_id::text, NULL);
    END LOOP;
  END IF;

  -- b. REMIND the giver about 2 hours before the earliest open asked time.
  IF public.needs_you_reminder_quiet(p_now) THEN
    RETURN v_done;
  END IF;
  FOR r IN
    SELECT DISTINCT ON (q.item_id) q.id, q.item_id, q.seller_id, q.pickup_at,
           COALESCE(NULLIF(btrim(i.title), ''), 'your free item') AS what,
           (SELECT count(*)::int FROM public.declutter_free_requests q2 WHERE q2.item_id = q.item_id AND q2.status = 'open') AS n
      FROM public.declutter_free_requests q
      JOIN public.declutter_items i ON i.id = q.item_id
     WHERE q.status = 'open' AND q.pickup_at > p_now AND q.pickup_at <= p_now + interval '2 hours'
       AND i.status = 'live' AND COALESCE(i.is_seed, false) = false
       AND NOT EXISTS (SELECT 1 FROM public.declutter_free_requests q3
                        WHERE q3.item_id = q.item_id AND q3.status = 'open' AND q3.giver_reminded_at IS NOT NULL)
     ORDER BY q.item_id, q.pickup_at, q.created_at
  LOOP
    v_time := to_char(r.pickup_at AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM');
    BEGIN
      UPDATE public.declutter_free_requests SET giver_reminded_at = p_now WHERE id = r.id;
      PERFORM public.declutter_notify_strict(r.seller_id, 'declutter_offers', 'Pick who gets it',
        CASE WHEN r.n = 1
          THEN format('1 person asked for "%s" and wants %s. Next: pick them by then, or the ask ends.', r.what, v_time)
          ELSE format('%s people asked for "%s"; the first wants %s. Next: pick someone by then.', r.n, r.what, v_time) END,
        '/declutter/item/' || r.item_id::text, NULL);
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('sweep_declutter_free_asks', 'remind:' || r.id::text, SQLERRM,
        jsonb_build_object('request_id', r.id, 'item_id', r.item_id));
    END;
  END LOOP;
  RETURN v_done;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_declutter_free_asks(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_declutter_free_asks(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_price_drop_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  w record;
  v_free boolean := NEW.current_price_cents = 0;
  v_title text;
  v_message text;
  v_link text := '/declutter/item/' || NEW.id::text;
  v_notified uuid;
BEGIN
  -- A seller out of Declutter keeps 'live' rows hidden (seller_hidden): their watchers cannot open them (review #3).
  IF NEW.status <> 'live' OR NEW.seller_hidden OR NEW.current_price_cents >= OLD.current_price_cents THEN
    RETURN NEW;
  END IF;
  v_title := CASE WHEN v_free THEN 'Now free' ELSE 'Price dropped' END;
  v_message := CASE WHEN v_free THEN format('"%s" is now free. Open it to ask for it: pick a pickup time, and the giver picks who gets it.', NEW.title)
                    -- CHANGED 20261203181503 (FTU-1760): the price the watcher would pay, as the item card shows it
                    -- (item + buyer fee). The alert ledger below keeps the item price.
                    ELSE format('"%s" dropped to %s.', NEW.title,
                                public.declutter_price_text(NEW.current_price_cents + public.declutter_buyer_fee_cents(NEW.current_price_cents))) END;
  FOR w IN
    SELECT wl.user_id
      FROM public.declutter_watchlist wl
      LEFT JOIN public.profiles wp ON wp.user_id = wl.user_id
     WHERE wl.item_id = NEW.id
       AND wl.user_id IS DISTINCT FROM NEW.seller_id
       -- Q137: a seed (test) listing never alerts a real watcher.
       AND (NOT NEW.is_seed OR COALESCE(wp.is_seed, false))
       AND NOT public.are_users_blocked(wl.user_id, NEW.seller_id)
       -- One per item per watcher every 3 days ("now free" always goes: it is the last drop).
       AND (v_free OR NOT EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                                   WHERE a.item_id = NEW.id AND a.user_id = wl.user_id AND a.sent_at > now() - interval '3 days'))
       -- At most 5 price notices per watcher a day, across items. "Now free" is exempt: it is the last drop (DEC-407).
       -- CHANGED (FTUD-183): a "now free" alert sent earlier no longer uses up one of the 5 (price_cents 0 = now free).
       AND (v_free OR (SELECT count(*) FROM public.declutter_price_alerts a
                        WHERE a.user_id = wl.user_id AND a.sent_at > now() - interval '1 day' AND a.price_cents > 0) < 5)
  LOOP
    BEGIN
      v_notified := NULL;
      INSERT INTO public.notifications (user_id, type, title, message, link)
      VALUES (w.user_id, 'declutter_price_drops', v_title, v_message, v_link)
      RETURNING id INTO v_notified;
      -- The seed boundary trigger can suppress the bell: then nothing was told, nothing is counted, no email (review #4).
      IF v_notified IS NOT NULL THEN
        INSERT INTO public.declutter_price_alerts (item_id, user_id, price_cents) VALUES (NEW.id, w.user_id, NEW.current_price_cents);
        -- The email in its own block: a failed email never takes the bell and the ledger with it (review #1).
        BEGIN
          IF to_regnamespace('net') IS NOT NULL THEN
            PERFORM net.http_post(
              url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
              headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)),
              body := jsonb_build_object('user_id', w.user_id, 'title', v_title, 'message', v_message, 'type', 'declutter_price_drops', 'link', v_link));
          END IF;
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'declutter_price_drop_alert: item % watcher % email not queued: %', NEW.id, w.user_id, SQLERRM;
          PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
            jsonb_build_object('watcher', w.user_id, 'step', 'email'));
        END;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- A price change never fails because a watcher could not be told; the defect is logged where ops sees it (review #2).
      RAISE WARNING 'declutter_price_drop_alert: item % watcher % not told: %', NEW.id, w.user_id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
        jsonb_build_object('watcher', w.user_id, 'step', 'notice'));
    END;
  END LOOP;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_price_drop_alert() FROM PUBLIC, anon, authenticated;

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
  v_porch_added boolean;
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
      -- FTUD-184: whether this run turns porch pickup on, so the seller's notice can say so.
      SELECT NOT ('porch' = ANY (COALESCE(i.handovers, ARRAY['porch']::text[]))) INTO v_porch_added
        FROM public.declutter_items i WHERE i.id = it.id;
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
        -- CHANGED (FTUD-184): what happens next (people ask, she picks), and that porch pickup was turned on.
        format('"%s" didn''t sell in %s days, so it is now free, as you asked. People can ask for it now, and you pick who gets it.%s%s', it.title, v_days,
          CASE WHEN v_porch_added THEN ' We turned on porch pickup for it, so the person you pick picks it up from your porch.' ELSE '' END,
          -- HAUL-OPT-IN: the haul-away line only for a seller who asked to be offered one.
          CASE WHEN v_days <= 14 AND public.declutter_haul_away_opted_in(it.id) THEN ' One more chance before haul-away.' ELSE '' END),
        '/declutter/item/' || it.id::text,
        'Your items are now free',
        '%s of your items didn''t sell by the day you picked, so they are now free, as you asked. People can ask for them now, and you pick who gets each one.');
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
