-- FTUD-130 / FTUD-133 (Declutter first-time-user audit 12-11, lane M6).
--   declutter_price_nudge_cents (20261030141656): a lowest price at or over the price is how a listing put up with
--     price drops off is saved, so it counts as no lowest price. The "Drop the price?" nudge and Selling's "Drop prices"
--     to-do almost never fired because most listings sit there. Same rule as src/lib/declutter/priceNudge.ts.
--   declutter_listing_rounds_sweep (20261211230000): only the last round gets an "ends soon" notice, and a renewal
--     sends nothing (the listing stays up the whole time).
-- Replay-safe: CREATE OR REPLACE only.

CREATE OR REPLACE FUNCTION public.declutter_price_nudge_cents(p_current integer, p_floor integer)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN s.cents < p_current THEN s.cents END
    FROM (SELECT GREATEST((floor(p_current * 85 / 100.0 / 100) * 100)::integer,
                          -- CHANGED 20261212013600 (FTUD-130): a lowest price at or over the price counts as none.
                          GREATEST(100, (ceil(GREATEST(CASE WHEN p_floor < p_current THEN p_floor ELSE 0 END, 0) / 100.0) * 100)::integer)) AS cents) s
   WHERE p_current IS NOT NULL AND p_current > 100;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_price_nudge_cents(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_price_nudge_cents(integer, integer) TO service_role;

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
       -- CHANGED 20261212013600 (FTUD-133): only the last round is told. A renewal leaves the listing up, so a
       -- "renews soon" push asked the seller to act on a listing that never comes down.
       AND i.relist_count >= 3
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
        -- CHANGED Q5-31 (DEC-486): "renews", not "goes back up". CHANGED (Q4-64 DEC-347): one summary per seller per run, not one push per listing.
        PERFORM public.declutter_notify_rollup(it.seller_id, 'info',
          CASE WHEN v_left > 0 THEN 'Your listing renews soon' ELSE 'Your listing comes down soon' END,
          CASE
            WHEN v_left > 0 AND r.current_price_cents > 0
              THEN format('"%s" hasn''t sold yet. On %s it renews for another 30 days on its own (%s more %s after this). A lower price can help it sell.',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'renewal' ELSE 'renewals' END)
            WHEN v_left > 0
              THEN format('No one has claimed "%s" yet. On %s it renews for another 30 days on its own (%s more %s after this).',
                          it.title, v_day, v_left, CASE WHEN v_left = 1 THEN 'renewal' ELSE 'renewals' END)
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
          CASE WHEN v_left > 0 THEN 'Your listings renew soon' ELSE 'Your listings come down soon' END,
          CASE WHEN v_left > 0
            THEN '%s of your listings haven''t sold yet. Each one renews for another 30 days on its own. Open Selling to see them.'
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
        -- CHANGED 20261212013600 (FTUD-133): no "Back up for another 30 days" notice. It never came down; it stays up.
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
