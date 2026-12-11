-- Fix queue 1203 Q4-113.
--   DEC-416  declutter_my_wanted: each reply carries 'deal', the newest cart line's status for that offer and buyer, so
--            the poster can be told an accepted reply was not paid in time, was cancelled by the seller or was removed.
--   DEC-423  declutter_my_wanted: photos_held and photos_cleared come back, so the poster can see which photos sellers
--            cannot see yet. (Members see a photo only once it is in photos_cleared.)
-- Body restated VERBATIM from 20261112052501_names_hidden_wanted_listed_shop_talk.sql, with the additions marked
-- "ADDED 20261211200000". The result columns change, so the function is dropped first (a replace cannot change them).
-- Replay-safe (DROP IF EXISTS, then create; grants by role name). Proof: src/test/pglite/q4113WantedDealAndPhotos.pglite.mjs.
-- Read-only function: no row is added or changed.

DROP FUNCTION IF EXISTS public.declutter_my_wanted();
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
                         FROM public.declutter_wanted_pairs(NULL, w.id, true) p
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
