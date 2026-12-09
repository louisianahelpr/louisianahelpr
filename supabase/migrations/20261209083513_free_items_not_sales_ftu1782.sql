-- FTU-1782 (first-time user audit 12-03, Low, "Free giveaways are worded as sales"): a giver's free item read as a sale.
-- The "is live" notice said "Buyers can see it now", and Selling's week counted a free handover as a Sale and a free
-- live listing as "1 item for sale, worth $0 if it sells".
--
-- Now: the single "is live" notice for a free item says "Neighbors can see it now." (a priced item is unchanged), and
-- declutter_selling_home leaves free orders (items_cents = 0) out of Sales and free listings out of live_count and
-- live_value_cents. Earned, views, saves and the to-do counts are unchanged.
--
-- Both functions are restated VERBATIM from their newest definitions (declutter_selling_home 20261120121830,
-- declutter_listing_submitted_notice 20261111200834), changing only the lines marked CHANGED 20261209083513.
-- Replay-safe: CREATE OR REPLACE keeps the trigger; grants restated as live.
-- Proof: src/test/pglite/freeItemsNotSales.pglite.mjs (NEW_MIGRATION=skip -> red; applied 3x -> green).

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

  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days'),
           'earnings_cents', COALESCE(sum(o.items_cents - o.bundle_discount_cents) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days'),
           'earnings_cents', COALESCE(sum(o.items_cents - o.bundle_discount_cents) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM public.declutter_orders o
   WHERE o.seller_id = v_uid
     AND o.status IN ('paid', 'handed_over')
     AND o.paid_at > v_now - interval '14 days'
     -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
     AND o.items_cents > 0;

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
           AND i.live_at + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))),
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
COMMENT ON FUNCTION public.declutter_selling_home() IS
  'Declutter top 5 #2 (owner 11-19): the caller''s own Selling home: to-do counts and the last 7 days vs the 7 before.';

CREATE OR REPLACE FUNCTION public.declutter_listing_submitted_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_title text;
  v_name text := COALESCE(NULLIF(btrim(NEW.title), ''), 'Your item');
  v_prior uuid;
  v_prior_message text;
  v_n integer;
  v_names text;
  v_list text[];
BEGIN
  IF NEW.status NOT IN ('pending_review', 'live')
     OR (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'draft') THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_title := CASE WHEN NEW.status = 'live' THEN 'Your listing is live' ELSE 'Listing sent for review' END;
    -- Locked, so two listings finishing together still both count.
    SELECT n.id, n.message INTO v_prior, v_prior_message
      FROM public.notifications n
     WHERE n.user_id = NEW.seller_id
       AND n.type = 'declutter_listings'
       AND n.read = false
       AND n.created_at > now() - interval '10 minutes'
       AND CASE WHEN NEW.status = 'live'
             THEN n.title = 'Your listings are live'
               OR (n.title = 'Your listing is live' AND n.link LIKE '/declutter/item/%')
             ELSE n.title IN ('Listing sent for review', 'Listings sent for review')
           END
     ORDER BY n.created_at DESC
     LIMIT 1
     FOR UPDATE;
    IF v_prior IS NOT NULL THEN
      -- A named notice counts as one; a summary says its own count.
      v_n := COALESCE(substring(v_prior_message FROM '^([0-9]+) listings ')::integer, 1) + 1;
      -- CHANGED 20261111200834 (F484): the newest live listings, at most three and never more than the count.
      -- Its own block: a failure here costs only the names, never the roll-up.
      IF NEW.status = 'live' THEN
       BEGIN
        SELECT array_agg('"' || COALESCE(NULLIF(btrim(x.title), ''), 'Your item') || '"' ORDER BY x.at DESC, x.id)
          INTO v_list
          FROM (SELECT i.id, i.title, COALESCE(i.live_at, i.created_at) AS at
                  FROM public.declutter_items i
                 WHERE i.seller_id = NEW.seller_id AND i.status = 'live' AND NOT COALESCE(i.seller_hidden, false)
                 ORDER BY COALESCE(i.live_at, i.created_at) DESC, i.id
                 LIMIT LEAST(v_n, 3)) x;
        v_names := CASE
          WHEN COALESCE(cardinality(v_list), 0) = 0 THEN NULL
          WHEN cardinality(v_list) = 1 THEN v_list[1]
          ELSE array_to_string(v_list[1:cardinality(v_list) - 1], ', ') || ' and ' || v_list[cardinality(v_list)] END;
       EXCEPTION WHEN OTHERS THEN
        v_names := NULL;
        RAISE WARNING 'declutter_listing_submitted_notice: names for item %: %', NEW.id, SQLERRM;
       END;
      END IF;
      UPDATE public.notifications
         SET title = CASE WHEN NEW.status = 'live' THEN 'Your listings are live' ELSE 'Listings sent for review' END,
             message = CASE WHEN NEW.status = 'live'
                         THEN v_n || ' listings are live' || COALESCE(', including ' || v_names, '') || '. Buyers can see them now.'
                         ELSE v_n || ' listings are being checked before buyers see them. We''ll tell you when they''re live.'
                       END,
             link = '/declutter?tab=selling',
             created_at = now()
       WHERE id = v_prior;
      RETURN NULL;
    END IF;
    IF NEW.status = 'live' THEN
      PERFORM public.declutter_notify(NEW.seller_id, 'declutter_listings', v_title,
        -- CHANGED 20261209083513 (FTU-1782): a free item is a giveaway; neighbors ask for it, nobody buys it.
        '"' || v_name || '" is live. ' || CASE WHEN COALESCE(NEW.current_price_cents, 0) = 0
          THEN 'Neighbors can see it now.' ELSE 'Buyers can see it now.' END,
        '/declutter/item/' || NEW.id::text);
    ELSE
      PERFORM public.declutter_notify(NEW.seller_id, 'declutter_listings', v_title,
        'We''re checking "' || v_name || '" before buyers see it. We''ll tell you when it''s live.',
        '/declutter?tab=selling');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_listing_submitted_notice: item %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_listing_submitted_notice', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_listing_submitted_notice() FROM PUBLIC, anon, authenticated;
