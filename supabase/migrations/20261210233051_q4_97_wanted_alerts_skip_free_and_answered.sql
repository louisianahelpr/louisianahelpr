-- Fix queue 12-03, packet Q4-97 (Declutter Wanted posts): DEC-417 and DEC-418.
--
-- DEC-417: declutter_wanted_record_match told a seller about a Wanted post when their listing's floor was at or under
-- the post's price. A free listing has floor 0, so every free listing near a post set off "Someone near you wants an
-- item like your ...". The link opens I have this, which leaves free listings out ("Free listings can't answer a
-- Wanted"), a dead end that pushes a duplicate listing. Now the seller is told only when the listing has a price
-- ($1 or more). The poster is still told about a free listing, in words that say free: '"X" is free near you.' (it
-- read "for $0").
--
-- DEC-418: a quick-list reply answers the post at once (declutter_reply_to_wanted tells the poster) but writes no
-- declutter_wanted_matches row, so the next sweep paired the new listing with the post as new: the SAME seller got
-- "Someone near you wants ..." (tapping it says "You already answered this post") and the poster got a second notice
-- about the listing they already have an offer on. An edit of the post (re-match) did the same to any seller who had
-- replied. Now the seller is skipped when they already have an offer on this post, and the poster is skipped when this
-- listing already answered it. The pair is still recorded, so it stays silent from then on.
--
-- Restates the newest definition (20261030221255_declutter_wanted_match_and_manage.sql) with only the lines marked
-- DEC-417 / DEC-418 changed. CREATE OR REPLACE with the same signature: replay-safe, grants restated.
-- PGlite proof: src/test/pglite/q497WantedAlerts.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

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
  INSERT INTO public.declutter_wanted_matches (wanted_id, item_id) VALUES (w.id, i.id)
  ON CONFLICT (wanted_id, item_id) DO NOTHING;
  IF NOT FOUND THEN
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
      'Someone near you wants one',
      'Someone near you wants an item like your "' || i.title || '" for '
        || public.declutter_money_words(w.max_price_cents) || ' or less.',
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
