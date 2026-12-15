-- Declutter deep audit 12-03, DEC-430 (owner pick Q25b, 12-15: "yes, a free listing can answer a Wanted").
--
-- What was broken: a neighbor wants a crib for up to $30 and a seller is giving one away free, but the seller can't
-- tell them. "I have this" only sends offers (declutter_wanted_reply takes at least 100 cents, and an offer row's
-- amount is CHECKed >= 100), so the sheet said "Free listings can't answer a Wanted".
--
-- The fix:
--   1. declutter_wanted_matches.seller_pointed_at: when the listing's seller told this post about it by hand. The pair
--      row is the record (the same (post, listing) row the automatic match writes; ON CONFLICT keeps an existing one).
--   2. NEW declutter_wanted_point_free(p_wanted_id, p_item_id): the seller's "Tell them it's free". The same gates as
--      declutter_wanted_reply (switches, banned, member, seller out, the post open/public/not blocked/not hidden, seed
--      rules, inside the post's distance), minus the amount: the listing must be the caller's own, live and free
--      (current_price_cents = 0). Once per (post, listing) ('already_replied'); at most 10 a day per seller
--      ('reply_rate_limited') and 5 a day per post ('wanted_busy'), as answers. The poster is told under the Wanted
--      matches switch (declutter_wanted_notify, which also emails it): '<First L.> is giving away "<title>" near you.
--      Ask for it on the listing.', linking to the listing. Nothing about money: a free listing is asked for on its
--      own page as every free item is (no ID, no fee, owner 11-20).
--   3. declutter_my_wanted (verbatim from 20261211200000_q4_113_my_wanted_deal_and_photo_state.sql, one CHANGED block):
--      the post's "For sale now" list also carries a free listing a seller told it about, so the poster's card shows
--      "<title> · Free" linking to the listing ("Ask for it"), even when its words did not match the post.
--
-- MONEY: none. No offer, order or fee is made; the poster asks for the free item on its own page.
-- AUTHZ: the new function is SECURITY DEFINER, EXECUTE for authenticated + service_role only (never PUBLIC or anon);
-- declutter_wanted_matches stays without member grants (only definer functions write or read it).
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE; grants idempotent.
-- Proof: src/test/pglite/dec430WantedPointFree.pglite.mjs (3x replay; NEW_MIGRATION=skip red).
-- Guard: src/test/dec430WantedPointFree.test.tsx.

ALTER TABLE public.declutter_wanted_matches ADD COLUMN IF NOT EXISTS seller_pointed_at timestamptz;
CREATE INDEX IF NOT EXISTS declutter_wanted_matches_pointed_idx ON public.declutter_wanted_matches (seller_pointed_at)
  WHERE seller_pointed_at IS NOT NULL;

-- 2. The seller tells a Wanted post about a free listing.
CREATE OR REPLACE FUNCTION public.declutter_wanted_point_free(p_wanted_id uuid, p_item_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  w public.declutter_wanted;
  i record;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF public.declutter_seller_out(v_uid) THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Item first, then the post (the same lock order as declutter_wanted_reply).
  SELECT it.id, it.seller_id, it.status, it.current_price_cents, it.title, it.is_seed, it.area_lat, it.area_lng INTO i
    FROM public.declutter_items it WHERE it.id = p_item_id AND it.seller_id = v_uid FOR UPDATE;
  IF i.id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO w FROM public.declutter_wanted WHERE id = p_wanted_id FOR UPDATE;
  -- One answer for every post you may not tell: no oracle for private, blocked or hidden posts.
  IF w.id IS NULL OR NOT w.public OR w.status <> 'open' OR w.expires_at <= now() OR w.user_id = v_uid
     OR public.are_users_blocked(v_uid, w.user_id)
     OR public.declutter_member_out(w.user_id)
     OR public.member_under_18(w.user_id)
     OR public.declutter_seller_hidden(w.user_id)
     OR (w.is_seed IS TRUE AND (SELECT public.seed_hidden_from_caller())) THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF i.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing that is up now can answer.';
  END IF;
  IF i.is_seed IS TRUE AND public.seed_hidden_for(w.user_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF (public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles) IS NOT TRUE THEN
    RAISE EXCEPTION 'listing_too_far' USING ERRCODE = '22023',
      HINT = 'This listing is farther away than the buyer will travel.';
  END IF;
  -- A priced listing answers with an offer (declutter_wanted_reply); only a free one is told here.
  IF i.current_price_cents <> 0 THEN
    RAISE EXCEPTION 'item_not_free' USING ERRCODE = '22023', HINT = 'Only a free listing can be told about this way.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_wanted_matches m
              WHERE m.wanted_id = w.id AND m.item_id = i.id AND m.seller_pointed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_replied' USING ERRCODE = '23505', HINT = 'You already told them about this listing.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('declutter_wanted_reply:' || v_uid::text));
  IF (SELECT count(*) FROM public.declutter_wanted_matches m JOIN public.declutter_items mi ON mi.id = m.item_id
       WHERE mi.seller_id = v_uid AND m.seller_pointed_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'reply_rate_limited' USING ERRCODE = '54000', HINT = 'You can answer 10 Wanted posts a day.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('declutter_wanted_post_answers:' || w.id::text));
  IF (SELECT count(*) FROM public.declutter_wanted_matches m
       WHERE m.wanted_id = w.id AND m.seller_pointed_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'wanted_busy' USING ERRCODE = '54000', HINT = 'This post has enough answers for today. Try tomorrow.';
  END IF;
  INSERT INTO public.declutter_wanted_matches AS m (wanted_id, item_id, seller_pointed_at)
  VALUES (w.id, i.id, now())
  ON CONFLICT (wanted_id, item_id) DO UPDATE SET seller_pointed_at = now();
  -- The poster hears it under the Wanted matches switch (an FYI with nothing to answer), once per listing; a poster
  -- already told about this listing by the automatic match is not told twice.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_wanted_matches m
                  WHERE m.wanted_id = w.id AND m.item_id = i.id AND m.poster_notified_at IS NOT NULL) THEN
    IF public.declutter_wanted_notify(w.user_id, 'A free one near you',
         format('%s is giving away "%s" near you. Ask for it on the listing.',
                public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = v_uid), 'A neighbor'),
                i.title),
         '/declutter/item/' || i.id::text) > 0 THEN
      UPDATE public.declutter_wanted_matches SET poster_notified_at = now() WHERE wanted_id = w.id AND item_id = i.id;
    END IF;
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_point_free(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_point_free(uuid, uuid) TO authenticated, service_role;

-- 3. declutter_my_wanted: from 20261211200000_q4_113_my_wanted_deal_and_photo_state.sql
CREATE OR REPLACE FUNCTION public.declutter_my_wanted()
 RETURNS TABLE(id uuid, what text, category text, max_price_cents integer, radius_miles integer, status text, expires_at timestamp with time zone, created_at timestamp with time zone, matches jsonb, public boolean, photo_paths text[], replies jsonb, photos_held text[], photos_cleared text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT w.id, w.what, w.category, w.max_price_cents, w.radius_miles::integer,
           CASE WHEN w.status = 'open' AND w.expires_at <= now() THEN 'expired' ELSE w.status END,
           w.expires_at, w.created_at,
           CASE WHEN w.status = 'open' AND w.expires_at > now() THEN
             COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'price_cents', i.current_price_cents)
                                        ORDER BY i.current_price_cents, i.id)
                         -- CHANGED (DEC-430): plus a free listing a seller told this post about ("Free · Ask for it"),
                         -- while it is still free and for sale and nobody is blocked or out.
                         FROM (SELECT p0.item_id FROM public.declutter_wanted_pairs(NULL, w.id, true) p0
                               UNION
                               SELECT fm.item_id FROM public.declutter_wanted_matches fm
                                 JOIN public.declutter_items fi ON fi.id = fm.item_id
                                WHERE fm.wanted_id = w.id AND fm.seller_pointed_at IS NOT NULL
                                  AND fi.status = 'live' AND fi.current_price_cents = 0
                                  AND NOT public.are_users_blocked(v_uid, fi.seller_id)
                                  AND NOT public.declutter_member_out(fi.seller_id)) p
                         JOIN public.declutter_items i ON i.id = p.item_id
                        WHERE i.current_price_cents <= w.max_price_cents
                          AND NOT public.declutter_seller_hidden(i.seller_id)), '[]'::jsonb)
           ELSE '[]'::jsonb END,
           w.public,
           w.photo_paths,
           -- The replies to THIS post (a reply is an offer to the poster, tagged wanted_id): which seller (First L.,
           -- never an id), which listing, what price, and where the offer stands. Blocked either way: left out.
           COALESCE((SELECT jsonb_agg(jsonb_build_object(
                               'offer_id', o.id, 'item_id', o.item_id, 'item_title', i.title,
                               -- CHANGED 20261112052501: no name across a ban on either side (a block already drops the
                               -- reply): the words the other Declutter cards use instead.
                               'seller_name', CASE WHEN public.declutter_names_hidden(v_uid, o.seller_id) THEN 'A neighbor'
                                                   ELSE public.member_display_name(sp.full_name) END,
                               'amount_cents', o.amount_cents, 'status', o.status, 'awaiting', o.awaiting,
                               'created_at', o.created_at,
                               -- A3-77 / A3-62: when the seller's offer closes, and once accepted, the cart line's
                               -- pay-by and whether it is paid (Close this post waits until then).
                               'respond_by', o.respond_by,
                               'checkout_by', (SELECT c.checkout_by FROM public.declutter_cart_items c
                                                WHERE c.offer_id = o.id AND c.buyer_id = v_uid AND c.status = 'in_cart'
                                                ORDER BY c.created_at DESC LIMIT 1),
                               'paid', EXISTS (SELECT 1 FROM public.declutter_cart_items c
                                                WHERE c.offer_id = o.id AND c.buyer_id = v_uid AND c.status = 'paid'),
                               -- ADDED 20261211200000 (DEC-416): where the deal stands, from the newest cart line of this
                               -- offer and buyer ('in_cart' | 'paid' | 'missed' | 'cancelled_by_seller' | 'removed'),
                               -- null while there is no cart line. An accepted offer stays 'accepted' after the line goes.
                               'deal', (SELECT c.status FROM public.declutter_cart_items c
                                         WHERE c.offer_id = o.id AND c.buyer_id = v_uid
                                         ORDER BY c.created_at DESC LIMIT 1),
                               'photo_path', (SELECT ph.storage_path FROM public.declutter_item_photos ph
                                               WHERE ph.item_id = o.item_id ORDER BY ph.position LIMIT 1))
                             ORDER BY o.created_at DESC, o.id)
                       FROM public.declutter_offers o
                       JOIN public.declutter_items i ON i.id = o.item_id
                       LEFT JOIN public.profiles sp ON sp.user_id = o.seller_id
                      WHERE o.wanted_id = w.id
                        AND o.buyer_id = v_uid
                        AND NOT public.are_users_blocked(v_uid, o.seller_id)), '[]'::jsonb),
           -- ADDED 20261211200000 (DEC-423): which photo paths sellers still cannot see (held for a look) and which show.
           w.photos_held,
           w.photos_cleared
      FROM public.declutter_wanted w
     WHERE w.user_id = v_uid
       AND w.removed_at IS NULL
     ORDER BY (w.status = 'open' AND w.expires_at > now()) DESC, w.created_at DESC
     LIMIT 50;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_my_wanted() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_wanted() TO authenticated, service_role;
