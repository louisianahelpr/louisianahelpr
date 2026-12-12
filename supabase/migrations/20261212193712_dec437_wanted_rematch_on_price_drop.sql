-- Declutter deep audit 12-03, DEC-437: a price drop or an edit did not re-match open Wanted posts.
--
-- Listings were matched only when they went live, and each (post, listing) pair once. So a $50 listing that a
-- "$40 or less" post matched was never alerted to the poster after the seller dropped it to $35, and a title edited
-- to add the searched word never matched at all.
--
-- 1. declutter_wanted_matches.poster_skip_reason: 'over_max' when the pair was recorded while the listing cost more
--    than the poster's highest price. Nothing else sets it, so a pair skipped for a mute or a cap never replays (W6).
--    Rows from before this have no reason and stay as they are.
-- 2. declutter_wanted_record_match: restates the newest definition (20261212000000_q5_35_wanted_seller_alert_next_step.sql)
--    and adds the one replay above. The seller side is unchanged and stays once-only.
-- 3. Two triggers queue a LIVE listing again (the same declutter_wanted_queue the go-live triggers fill, drained by
--    declutter_wanted_sweep, which keeps the photo-check wait): when its price goes down, and when its title,
--    description or category changes. New pairs are matched as usual; old pairs stay silent except the replay above.
--
-- Replay-safe: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Grants restated.
-- PGlite proof: src/test/pglite/dec437WantedRematchOnPriceDrop.pglite.mjs (applied 3x).

ALTER TABLE public.declutter_wanted_matches ADD COLUMN IF NOT EXISTS poster_skip_reason text;

CREATE OR REPLACE FUNCTION public.declutter_wanted_record_match(p_wanted uuid, p_item uuid, p_tell_seller boolean, p_tell_poster boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  w public.declutter_wanted%ROWTYPE;
  i public.declutter_items%ROWTYPE;
  v_floor integer;
  v_n integer;
  v_sent integer := 0;
BEGIN
  SELECT * INTO w FROM public.declutter_wanted WHERE id = p_wanted;
  SELECT * INTO i FROM public.declutter_items WHERE id = p_item;
  IF w.id IS NULL OR i.id IS NULL THEN
    RETURN 0;
  END IF;
  INSERT INTO public.declutter_wanted_matches (wanted_id, item_id, poster_skip_reason)
  VALUES (w.id, i.id, CASE WHEN i.current_price_cents > w.max_price_cents THEN 'over_max' END)
  ON CONFLICT (wanted_id, item_id) DO NOTHING;
  IF NOT FOUND THEN
    -- CHANGED (DEC-437): W6, a pair handled before is never handled again, with ONE exception. When the poster was
    -- not told only because the listing cost more than their highest price ('over_max'), and the price is now at or
    -- under it, the poster is told once. A pair muted or over a cap never has that reason, so it never replays.
    -- The seller side stays once-only.
    IF p_tell_poster IS TRUE AND i.current_price_cents <= w.max_price_cents
       AND EXISTS (SELECT 1 FROM public.declutter_wanted_matches m
                    WHERE m.wanted_id = w.id AND m.item_id = i.id
                      AND m.poster_skip_reason = 'over_max' AND m.poster_notified_at IS NULL) THEN
      -- Spent now, whatever happens below: a later cap or mute is not retried.
      UPDATE public.declutter_wanted_matches SET poster_skip_reason = NULL
       WHERE wanted_id = w.id AND item_id = i.id;
      IF NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.item_id = i.id)
         AND public.declutter_wanted_alert_block(w.user_id) IS NULL
         AND (SELECT count(*) FROM public.declutter_wanted_matches m
                JOIN public.declutter_wanted mw ON mw.id = m.wanted_id
               WHERE mw.user_id = w.user_id AND m.poster_notified_at > now() - interval '1 day') < 10 THEN
        v_n := public.declutter_wanted_notify(w.user_id,
          'A match for what you want',
          CASE WHEN i.current_price_cents = 0 THEN '"' || i.title || '" is free near you now.'
               ELSE '"' || i.title || '" dropped to ' || public.declutter_money_words(i.current_price_cents) || ' near you.' END,
          '/declutter/item/' || i.id::text);
        IF v_n > 0 THEN
          UPDATE public.declutter_wanted_matches SET poster_notified_at = now()
           WHERE wanted_id = w.id AND item_id = i.id;
          RETURN 1;
        END IF;
      END IF;
    END IF;
    RETURN 0; -- W6: this pair was handled before; never again.
  END IF;

  -- The seller: told when an offer at the buyer's highest price would clear
  -- their own hidden floor (W5). Only the seller ever learns of that test.
  -- W15: the alert never repeats the poster's words; it names the seller's
  -- own listing, so it cannot carry a message from a stranger.
  SELECT p.floor_price_cents INTO v_floor FROM public.declutter_item_private p WHERE p.item_id = i.id;
  IF p_tell_seller IS TRUE AND v_floor IS NOT NULL AND v_floor <= w.max_price_cents
     -- DEC-417: a free listing can't answer a Wanted (I have this leaves it out), so its seller is not told.
     AND i.current_price_cents >= 100
     -- DEC-418: a seller who already answered this post (a quick-list reply, or any listing) is not told about it.
     AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = i.seller_id)
     AND public.declutter_wanted_alert_block(i.seller_id) IS NULL
     -- W7: at most 5 wanted alerts a day per seller ...
     AND (SELECT count(*) FROM public.declutter_wanted_matches m
            JOIN public.declutter_items mi ON mi.id = m.item_id
           WHERE mi.seller_id = i.seller_id AND m.seller_notified_at > now() - interval '1 day') < 5
     -- ... and at most one per poster per seller a week.
     AND NOT EXISTS (SELECT 1 FROM public.declutter_wanted_matches m
                       JOIN public.declutter_items mi ON mi.id = m.item_id
                       JOIN public.declutter_wanted mw ON mw.id = m.wanted_id
                      WHERE mi.seller_id = i.seller_id AND mw.user_id = w.user_id
                        AND m.seller_notified_at > now() - interval '7 days') THEN
    v_n := public.declutter_wanted_notify(i.seller_id,
      'Someone near you wants an item like yours',
      'Someone near you wants an item like your "' || i.title || '" for '
        || public.declutter_money_words(w.max_price_cents) || ' or less. Tap to offer it to them.',
      '/declutter?tab=wanted&answer=' || w.id::text || '&item=' || i.id::text);
    IF v_n > 0 THEN
      UPDATE public.declutter_wanted_matches SET seller_notified_at = now()
       WHERE wanted_id = w.id AND item_id = i.id;
      v_sent := v_sent + 1;
    END IF;
  END IF;

  -- The poster: told when the item's price today is at or under theirs.
  IF p_tell_poster IS TRUE AND i.current_price_cents <= w.max_price_cents
     -- DEC-418: this listing already answered the post, and the poster was told then.
     AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.item_id = i.id)
     AND public.declutter_wanted_alert_block(w.user_id) IS NULL
     AND (SELECT count(*) FROM public.declutter_wanted_matches m
            JOIN public.declutter_wanted mw ON mw.id = m.wanted_id
           WHERE mw.user_id = w.user_id AND m.poster_notified_at > now() - interval '1 day') < 10 THEN
    v_n := public.declutter_wanted_notify(w.user_id,
      'A match for what you want',
      -- DEC-417: a free listing says free, never "$0".
      CASE WHEN i.current_price_cents = 0 THEN '"' || i.title || '" is free near you.'
           ELSE '"' || i.title || '" was just listed near you for ' || public.declutter_money_words(i.current_price_cents) || '.' END,
      '/declutter/item/' || i.id::text);
    IF v_n > 0 THEN
      UPDATE public.declutter_wanted_matches SET poster_notified_at = now()
       WHERE wanted_id = w.id AND item_id = i.id;
      v_sent := v_sent + 1;
    END IF;
  END IF;
  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_wanted_record_match(uuid, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_record_match(uuid, uuid, boolean, boolean) TO service_role;


-- 3. A live listing is queued again when its price goes down or its words change.
DROP TRIGGER IF EXISTS declutter_wanted_on_item_repriced ON public.declutter_items;
CREATE TRIGGER declutter_wanted_on_item_repriced
  AFTER UPDATE OF current_price_cents ON public.declutter_items
  FOR EACH ROW
  WHEN (NEW.status = 'live' AND OLD.status = 'live' AND NEW.current_price_cents < OLD.current_price_cents)
  EXECUTE FUNCTION public.declutter_wanted_on_item_live();
DROP TRIGGER IF EXISTS declutter_wanted_on_item_edited ON public.declutter_items;
CREATE TRIGGER declutter_wanted_on_item_edited
  AFTER UPDATE OF title, description, category ON public.declutter_items
  FOR EACH ROW
  WHEN (NEW.status = 'live' AND OLD.status = 'live'
        AND (NEW.title IS DISTINCT FROM OLD.title OR NEW.description IS DISTINCT FROM OLD.description
             OR NEW.category IS DISTINCT FROM OLD.category))
  EXECUTE FUNCTION public.declutter_wanted_on_item_live();
