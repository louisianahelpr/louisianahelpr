-- Fix queue 12-03 Q4-43 (DEC-006, DEC-009, DEC-458): Declutter saved searches.
--
-- DEC-006: every card shows ONE price, fee included (buyerPriceLabel: price + 5% + 70c, Free stays $0), but the budget
--   checks compared the bare price, so "Under $20" alerted on a $20.00 item whose card reads $21.70, and the alert said
--   "($20)" for that card. New helper declutter_buyer_total_cents (built on declutter_buyer_fee_cents, the fee checkout
--   charges); saved_search_new_counts, deliver_saved_search_item_alerts (both budget checks and the alert's price) and
--   declutter_dropped_into_budget (from and to) use it. Browse's filter does the same (browseFilters.ts).
-- DEC-009: saving a search dropped Open to trades and "How you get it". New columns trades_only and ways (meetup,
--   seller_delivery, delivery); the count and the alert apply them as Browse does (offersWay), porch_only joining ways
--   as one group.
-- DEC-458: the alert skipped a member whose Wanted matches App (push) switch was off, so the bell and the email went too.
--   The gate is removed; push and email keep their own gates in their senders.
--
-- RESTATED FROM (newest CREATEs, checked 2026-12-03 on origin/train/ftux-1203): deliver_saved_search_item_alerts from
-- 20261102025235_declutter_saved_search_alerts_wanted_matches.sql; declutter_dropped_into_budget from
-- 20261031224850_saved_search_price_drop_counts.sql; saved_search_new_counts from
-- 20261204070812_saved_search_jobs_match_take_home.sql (its Jobs branch, JOB-016's take-home, kept as is). Only the lines marked DEC-006,
-- DEC-009 and DEC-458 changed. No money moves: these only choose who is told about a listing.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS; the CHECK is dropped and added again; CREATE OR REPLACE.
-- Proof: src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

ALTER TABLE public.saved_searches
  ADD COLUMN IF NOT EXISTS trades_only boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ways text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.saved_searches DROP CONSTRAINT IF EXISTS saved_searches_declutter_ways_check;
ALTER TABLE public.saved_searches ADD CONSTRAINT saved_searches_declutter_ways_check CHECK (
  ways <@ ARRAY['meetup', 'seller_delivery', 'delivery']::text[]
  AND cardinality(ways) <= 3
  AND (section = 'declutter' OR (NOT trades_only AND cardinality(ways) = 0))
);

-- DEC-006: what Buy now on one item costs, the figure every card shows; a free item stays 0.
CREATE OR REPLACE FUNCTION public.declutter_buyer_total_cents(p_price_cents integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN COALESCE(p_price_cents, 0) <= 0 THEN 0
              ELSE p_price_cents + public.declutter_buyer_fee_cents(p_price_cents) END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_buyer_total_cents(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_buyer_total_cents(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_dropped_into_budget(p_since timestamptz, p_max_budget numeric)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT DISTINCT d.item_id
    FROM public.declutter_item_price_drops d
    JOIN public.declutter_items i ON i.id = d.item_id AND i.status = 'live'
   WHERE p_max_budget IS NOT NULL
     AND p_since IS NOT NULL
     AND d.at > p_since
     -- DEC-006: over and within the top price as the buyer sees it (fee included).
     AND public.declutter_buyer_total_cents(d.from_cents) > p_max_budget * 100
     AND public.declutter_buyer_total_cents(i.current_price_cents) <= p_max_budget * 100
     -- A definer any signed-in member can call: the declutter_items SELECT policy (20261020033623) for the caller, as
     -- saved_search_new_counts' Declutter branch applies it, so no id comes back that the caller could not read.
     AND (SELECT public.feature_enabled_for('declutter'))
     AND NOT public.declutter_seller_hidden(i.seller_id)
     AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
     AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                      WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = i.seller_id)
                         OR (b.blocker_id = i.seller_id AND b.blocked_id = (SELECT auth.uid())));
$function$;
REVOKE ALL ON FUNCTION public.declutter_dropped_into_budget(timestamptz, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_dropped_into_budget(timestamptz, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.saved_search_new_counts()
 RETURNS TABLE(search_id uuid, new_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    s.id,
    CASE s.section
      WHEN 'jobs' THEN (
        SELECT count(*)::integer
          FROM public.open_jobs_browse j
         WHERE j.created_at > COALESCE(s.last_seen_at, s.created_at)
           AND j.customer_id IS DISTINCT FROM s.user_id
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = j.customer_id)
                               OR (b.blocker_id = j.customer_id AND b.blocked_id = s.user_id))
           AND public.saved_search_category_matches(s.category, j.category)
           AND (s.parish IS NULL OR s.parish = j.parish)
           -- JOB-016: the take-home the card shows, the figure Browse's price filter checks, never the posted budget.
           AND (s.max_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) <= s.max_budget)
           AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) >= s.min_budget)
           AND (s.query IS NULL OR btrim(s.query) = ''
                OR strpos(lower(j.title), lower(btrim(s.query))) > 0
                OR strpos(lower(COALESCE(j.description, '')), lower(btrim(s.query))) > 0)
           AND (s.location_keyword IS NULL OR s.location_keyword ~ '^nearby:'
                OR strpos(lower(COALESCE(j.location, '')), lower(s.location_keyword)) > 0)
           AND (s.radius_miles IS NULL
                OR (p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                    AND j.latitude IS NOT NULL AND j.longitude IS NOT NULL
                    AND public.miles_between(p.latitude, p.longitude, j.latitude, j.longitude) <= s.radius_miles)
                OR ((p.latitude IS NULL OR p.longitude IS NULL OR j.latitude IS NULL OR j.longitude IS NULL)
                    AND p.parish IS NOT NULL AND j.parish IS NOT NULL AND p.parish = j.parish))
      )
      WHEN 'declutter' THEN (
        SELECT count(*)::integer
          FROM public.declutter_items i
         WHERE i.status = 'live'
           -- BUY-52: new since the last look, or dropped into this search's budget since then.
           AND (i.live_at > COALESCE(s.last_seen_at, s.created_at)
                OR i.id IN (SELECT public.declutter_dropped_into_budget(COALESCE(s.last_seen_at, s.created_at), s.max_budget)))
           AND i.seller_id <> s.user_id
           -- The declutter_items SELECT policy (20261020033623), for the caller:
           AND (SELECT public.feature_enabled_for('declutter'))
           AND NOT public.declutter_seller_hidden(i.seller_id)
           AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = i.seller_id)
                               OR (b.blocker_id = i.seller_id AND b.blocked_id = s.user_id))
           AND (s.category IS NULL OR s.category = i.category)
           -- DEC-006: the price the buyer sees (fee included), as Browse's price filter reads it.
           AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) <= s.max_budget * 100)
           AND (s.min_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) >= s.min_budget * 100)
           -- Declutter Browse's rule (DA-1): every word, in the title, description or category, plurals folded.
           AND public.declutter_search_matches(s.query, i.title, i.description, i.category)
           -- BUY-13: Free, porch pickup, price drops and condition, as Declutter Browse applies them.
           AND (NOT s.free_only OR i.current_price_cents = 0)
           AND (NOT s.drops_only OR (i.sale_mode = 'offers' AND NOT i.drops_stopped AND COALESCE(i.drop_pct, 5) > 0))
           AND (cardinality(s.conditions) = 0 OR i.condition_stars = ANY (s.conditions))
           -- DEC-009: Open to trades, and "How you get it" as one group with porch pickup (Browse's offersWay): an item
           -- offering ANY picked way passes. Porch reads porch_ok; Helpr delivery is open on every paid item; meet up and
           -- seller delivers need the seller's tick, and an older item with no ticks allows every way.
           AND (NOT s.trades_only OR i.accepts_trades)
           AND ((NOT s.porch_only AND cardinality(s.ways) = 0)
                OR (s.porch_only AND i.porch_ok)
                OR ('delivery' = ANY (s.ways) AND i.current_price_cents > 0)
                OR EXISTS (SELECT 1 FROM unnest(s.ways) w
                            WHERE w IN ('meetup', 'seller_delivery') AND (i.handovers IS NULL OR w = ANY (i.handovers))))
           AND (s.radius_miles IS NULL
                OR (COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
                    AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), i.area_lat::numeric, i.area_lng::numeric) <= s.radius_miles))
      )
      ELSE 0
    END
  FROM public.saved_searches s
  LEFT JOIN public.profiles p ON p.user_id = s.user_id
  WHERE s.user_id = (SELECT auth.uid());
$function$;
REVOKE ALL ON FUNCTION public.saved_search_new_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.saved_search_new_counts() TO authenticated;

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

  v_link := '/declutter/item/' || v_item.id::text;
  -- Q137: a test seller never alerts a real member, in the app OR by email
  -- (declutter_notify drops only the in-app row; this skips the whole send).
  v_seller_seed := COALESCE((SELECT sp.is_seed FROM public.profiles sp WHERE sp.user_id = v_item.seller_id), false);
  -- DEC-006: the alert names the price the card it links to shows (fee included).
  v_total := public.declutter_buyer_total_cents(v_item.current_price_cents);
  v_price := '$' || CASE WHEN v_total % 100 = 0
                         THEN (v_total / 100)::text
                         ELSE to_char(v_total / 100.0, 'FM999999990.00') END;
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
