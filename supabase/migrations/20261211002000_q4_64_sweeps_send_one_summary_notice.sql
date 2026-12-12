-- Fix queue 12-03, packet Q4-64, DEC-347: the listing-rounds, price-nudge and auto-free sweeps sent one notice (and one
-- push) per listing. Bunch listings share a live_at, so a 30-item bunch got 30 pushes in one run, the class fixed only
-- for publish notices in 20261030174314 / declutter_listing_submitted_notice.
--
-- New: declutter_notify_rollup. Same roll-up as declutter_listing_submitted_notice: when this member already has an
-- unread notice of this kind from the last 10 minutes (the single title, or the summary title), that row is turned into
-- (or counted up as) one summary ("3 of your listings ...", linked to the Selling tab) instead of a new row. The push and
-- email triggers on notifications are AFTER INSERT only, so the summary is one push. Otherwise it sends the single notice
-- through declutter_notify exactly as before. A run that straddles two minutes still rolls up (10-minute window).
-- Haul-away open (declutter_haul_away_sweep) already sends one notice per seller per run, so it is not touched.
--
-- Restated VERBATIM from their newest definitions, plus only the lines marked "CHANGED (Q4-64 DEC-347)":
--   declutter_listing_rounds_sweep  20261120152652_declutter_haul_away_opt_in.sql
--   declutter_price_nudge_sweep     20261209190000_declutter_price_nudge_skips_shop_sale_and_floor.sql
--   declutter_auto_free_due         20261209210000_q4_53_declutter_offers_bundles_recheck.sql
-- The single-item notices keep their words and links (the price nudge with one item keeps manage=<id>&drop=1).
-- The summary titles are filed with the single ones (declutter_notice_type is decided on the first row; the roll-up
-- updates that row, so its kind never changes).
-- MONEY: none. REPLAY-SAFE: CREATE OR REPLACE; grants restated (service_role only; the helper is never callable by
-- members). Proof: src/test/pglite/q464SweepsOneSummaryNotice.pglite.mjs (applied 3x; 3 items due -> 1 row; SKIP red).

CREATE OR REPLACE FUNCTION public.declutter_notify_rollup(p_user uuid, p_type text, p_title text, p_message text,
  p_link text, p_many_title text, p_many_message text, p_other uuid DEFAULT NULL, p_title_like text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_prior uuid;
  v_prior_title text;
  v_prior_message text;
  v_n integer;
BEGIN
  IF p_user IS NULL THEN
    RETURN;
  END IF;
  BEGIN
    -- Locked, so two sweeps finishing together still both count (as declutter_listing_submitted_notice).
    SELECT n.id, n.title, n.message INTO v_prior, v_prior_title, v_prior_message
      FROM public.notifications n
     WHERE n.user_id = p_user
       AND n.read = false
       AND n.created_at > now() - interval '10 minutes'
       AND (n.title = p_many_title OR n.title = p_title OR (p_title_like IS NOT NULL AND n.title LIKE p_title_like))
     ORDER BY n.created_at DESC
     LIMIT 1
     FOR UPDATE;
    IF v_prior IS NOT NULL THEN
      -- A single notice counts as one; a summary says its own count.
      v_n := CASE WHEN v_prior_title = p_many_title
                  THEN COALESCE(substring(v_prior_message FROM '^([0-9]+) ')::integer, 1) ELSE 1 END + 1;
      UPDATE public.notifications
         SET title = p_many_title, message = format(p_many_message, v_n), link = '/declutter?tab=selling', created_at = now()
       WHERE id = v_prior;
      RETURN;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- The roll-up must never cost the notice: fall through to the single one.
    RAISE WARNING 'declutter_notify_rollup: % for %: %', p_title, p_user, SQLERRM;
  END;
  PERFORM public.declutter_notify(p_user, p_type, p_title, p_message, p_link, p_other);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_notify_rollup(uuid, text, text, text, text, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_notify_rollup(uuid, text, text, text, text, text, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_listing_rounds_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_nudged integer := 0;
  v_relisted integer := 0;
  v_ended integer := 0;
  v_renewed integer := 0;
  v_errors integer := 0;
  it record;
  r record;
  v_left integer;
  v_day text;
BEGIN
  -- a. "Ends soon": once per round, 3 days ahead.
  FOR it IN
    SELECT i.id, i.seller_id, i.title, i.relist_count, i.listed_until
      FROM public.declutter_items i
     WHERE i.status = 'live'
       AND i.listed_until IS NOT NULL
       AND i.listed_until > now()
       AND i.listed_until <= now() + interval '3 days'
       AND i.round_nudged IS DISTINCT FROM i.relist_count
       -- Keep it up until it sells (owner 2026-10-29): no "ends soon" notice; it just renews.
       AND NOT public.declutter_keeps_up(i.id)
     ORDER BY i.listed_until
     LIMIT 500
  LOOP
    BEGIN
      -- Claimed under the row lock, skipping a row another sweep holds (it is told on the next run):
      -- never a plain UPDATE that waits while this run holds the rows it already claimed (review nit 2).
      SELECT i.id, i.current_price_cents INTO r
        FROM public.declutter_items i
       WHERE i.id = it.id AND i.status = 'live' AND i.round_nudged IS DISTINCT FROM it.relist_count
       FOR UPDATE SKIP LOCKED;
      -- Re-read under the row lock (declutter_set_keep_up takes the same lock): switched on since the scan, no notice.
      IF FOUND AND NOT public.declutter_keeps_up(it.id) THEN
        UPDATE public.declutter_items SET round_nudged = it.relist_count WHERE id = it.id;
        v_day := to_char(it.listed_until AT TIME ZONE 'America/Chicago', 'FMDay, Mon FMDD');
        v_left := 3 - it.relist_count;
        -- Only steps that exist (review should-fix 1): lowering the price (not for a free item), and after the
        -- last round a Helpr haul to donation (haul-away takes an 'ended' item). No "give it away" for an
        -- ended item: nothing moves one to the Free section.
        -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(it.seller_id, 'info',
          CASE WHEN v_left > 0 THEN 'Your listing goes back up soon' ELSE 'Your listing comes down soon' END,
          CASE
            WHEN v_left > 0 AND r.current_price_cents > 0
              THEN format('"%s" hasn''t sold yet. On %s it goes back up for another 30 days by itself (%s more %s after this). You could lower the price to help it sell.',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'time' ELSE 'times' END)
            WHEN v_left > 0
              THEN format('No one has claimed "%s" yet. On %s it goes back up for another 30 days by itself (%s more %s after this).',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'time' ELSE 'times' END)
            -- HAUL-OPT-IN: the Helpr-to-donation step only for a seller who asked to be offered a haul-away.
            WHEN r.current_price_cents > 0 AND public.declutter_haul_away_opted_in(it.id)
              THEN format('"%s" has been up four times without selling. It comes down on %s. Lower the price now, or after that you can have a Helpr take it to donation.',
                          it.title, v_day)
            WHEN r.current_price_cents > 0
              THEN format('"%s" has been up four times without selling. It comes down on %s. You could lower the price now to help it sell.',
                          it.title, v_day)
            WHEN public.declutter_haul_away_opted_in(it.id)
              THEN format('No one has claimed "%s" after four rounds. It comes down on %s. After that you can have a Helpr take it to donation.',
                        it.title, v_day)
            ELSE format('No one has claimed "%s" after four rounds. It comes down on %s.',
                        it.title, v_day)
          END,
          '/declutter?view=selling',
          -- CHANGED (Q4-64 DEC-347): the summary.
          CASE WHEN v_left > 0 THEN 'Your listings go back up soon' ELSE 'Your listings come down soon' END,
          CASE WHEN v_left > 0
            THEN '%s of your listings haven''t sold yet. Each one goes back up for another 30 days by itself. Open Selling to see them.'
            ELSE '%s of your listings have been up four times without selling. They come down in the next 3 days. Open Selling to see them.'
          END);
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      RAISE WARNING 'declutter_listing_rounds_sweep: notice for % failed: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_listing_rounds_sweep', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;

  -- b. A round ended: relist, or after the last round take it down.
  FOR it IN
    SELECT i.id
      FROM public.declutter_items i
     WHERE i.status = 'live' AND i.listed_until IS NOT NULL AND i.listed_until <= now()
     ORDER BY i.listed_until
     LIMIT 500
  LOOP
    BEGIN
      -- Under the row lock, re-read: a sale or a pause since the scan wins.
      SELECT i.id, i.seller_id, i.title, i.relist_count INTO r
        FROM public.declutter_items i
       WHERE i.id = it.id AND i.status = 'live' AND i.listed_until <= now()
       FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
      IF public.declutter_keeps_up(r.id) THEN
        -- Keep it up until it sells (owner 2026-10-29): another 30 days, no cap, no notice. relist_count is
        -- not counted up, so switching it off picks up the normal rounds where they were.
        UPDATE public.declutter_items
           SET listed_until = now() + interval '30 days', round_nudged = NULL, updated_at = now()
         WHERE id = r.id;
        v_renewed := v_renewed + 1;
      ELSIF r.relist_count < 3 THEN
        UPDATE public.declutter_items
           SET relist_count = r.relist_count + 1, listed_until = now() + interval '30 days', round_nudged = NULL, updated_at = now()
         WHERE id = r.id;
        -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(r.seller_id, 'info', 'Back up for another 30 days',
          format('"%s" is up again for 30 more days (round %s of 4).', r.title, r.relist_count + 2),
          '/declutter?view=selling',
          'Listings back up for 30 more days', '%s of your listings are up again for 30 more days.');
        v_relisted := v_relisted + 1;
      ELSE
        -- Its open offers close (buyers told, nothing charged), as a pause does.
        PERFORM public.declutter_listing_round_close_offers(r.id, r.title, r.seller_id);
        UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = r.id;
        -- CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(r.seller_id, 'info', 'Your listing came down',
          -- HAUL-OPT-IN: the Helpr-to-donation step only for a seller who asked to be offered a haul-away.
          CASE WHEN public.declutter_haul_away_opted_in(r.id)
            THEN format('"%s" was up four times without a buyer, so it''s off sale now. Open Selling to have a Helpr take it to donation.', r.title)
            ELSE format('"%s" was up four times without a buyer, so it''s off sale now.', r.title)
          END,
          '/declutter?view=selling',
          'Your listings came down',
          '%s of your listings were up four times without a buyer, so they''re off sale now. Open Selling to see them.');
        v_ended := v_ended + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      RAISE WARNING 'declutter_listing_rounds_sweep: item % not moved: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_listing_rounds_sweep', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;

  RETURN jsonb_build_object('nudged', v_nudged, 'relisted', v_relisted, 'renewed', v_renewed, 'ended', v_ended, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_listing_rounds_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_listing_rounds_sweep() TO service_role;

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
       AND i.live_at + interval '14 days' <= now()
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
    SELECT i.id, i.title, i.seller_id, COALESCE(i.live_at, i.submitted_at, i.created_at) AS started
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE p.auto_free_days IS NOT NULL
       AND i.status = 'live'
       AND NOT i.seller_hidden
       AND i.current_price_cents > 0
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(days => p.auto_free_days) <= now()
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
