-- A SELLER'S WANTED ALERT OPENS THE POST IT MATCHED (fix queue 12-03, Q1-26: DEC-414), AND "I HAVE THIS" KNOWS EACH
-- LISTING'S LOWEST PRICE (DEC-413 part 3).
--
-- What was broken (DEC-414): matching and replies measure EXACT miles from the listing to the post
-- (declutter_wanted_pairs, declutter_wanted_reply: declutter_miles(w.area, i.area) <= w.radius_miles). The alert link
-- re-read the post through declutter_wanted_browse from the listing's point, and browse filters on
-- declutter_wanted_snap_miles, which rounds the POST's point to 0.1 degrees. Measured on prod 12-03: a 5-mile post at
-- (30.24,-92.04) and a listing at (30.29,-92.08) are 4.2 mi apart (matched, alerted, a reply is accepted), but the
-- snapped distance is 8, so browse dropped the post and the seller was told "That post has closed".
--
-- What was broken (DEC-413 part 3): "I have this" prefilled the offer at the lower of the Wanted price and the
-- listing's price with no word when that is under the listing's own lowest price. The sheet can warn only if it knows
-- the lowest price; declutter_my_reply_listings did not return it.
--
-- The fix:
--   1. NEW declutter_wanted_for_answer(p_wanted_id, p_item_id): the post an alert points at, for the seller who owns
--      p_item_id. The same gates as declutter_my_reply_listings (switches, banned, member, post public + open + not
--      expired + not the caller's, not blocked, poster not out / under 18 / hidden, seed rules), the caller owns the
--      item, and the EXACT distance the match and the reply use. It returns declutter_wanted_browse's columns; miles is
--      for display only: the snapped distance from the listing, never more than the post's own reach (the match
--      already says the listing is inside it), so it tells no more than browse does. Zero rows when any rule fails:
--      one answer for closed, private, blocked and too far (no oracle).
--   2. declutter_my_reply_listings (newest 20261103061500) verbatim, plus one column: floor_price_cents, the caller's
--      own listing's lowest price (declutter_item_private) when its price drops (drop_pct > 0; with drops off the saved
--      floor is the price itself, so there is no separate lowest price to warn about). A new column changes the return type, so the function is dropped and made again
--      in this one transaction, with its grants restated.
--
-- Replay-safe: DROP FUNCTION IF EXISTS then CREATE; CREATE OR REPLACE for the new function. Grants: authenticated and
-- service_role, never PUBLIC or anon.

CREATE OR REPLACE FUNCTION public.declutter_wanted_for_answer(p_wanted_id uuid, p_item_id uuid)
 RETURNS TABLE(id uuid, what text, category text, max_price_cents integer, poster_name text, miles integer, expires_at timestamp with time zone, replied boolean, photo_path text, photo_paths text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_wanted_id IS NULL OR p_item_id IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.id, w.what, w.category, w.max_price_cents, public.member_display_name(pr.full_name),
           LEAST(public.declutter_wanted_snap_miles(round(i.area_lat, 2), round(i.area_lng, 2), w.area_lat, w.area_lng), w.radius_miles::integer),
           w.expires_at,
           EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.wanted_id = w.id AND o.seller_id = v_uid),
           cleared.paths[1],
           cleared.paths
      FROM public.declutter_wanted w
      JOIN public.declutter_items i ON i.id = p_item_id AND i.seller_id = v_uid
      LEFT JOIN public.profiles pr ON pr.user_id = w.user_id
      CROSS JOIN LATERAL (
        SELECT COALESCE(array_agg(p.path ORDER BY p.ord), ARRAY[]::text[]) AS paths
          FROM unnest(w.photo_paths) WITH ORDINALITY AS p(path, ord)
         WHERE p.path = ANY (w.photos_cleared)) cleared
     WHERE w.id = p_wanted_id
       AND w.public
       AND w.status = 'open'
       AND w.expires_at > now()
       AND w.user_id <> v_uid
       AND pr.anonymized_at IS NULL
       AND NOT public.are_users_blocked(v_uid, w.user_id)
       AND NOT public.declutter_member_out(w.user_id)
       AND NOT public.member_under_18(w.user_id)
       AND NOT public.declutter_seller_hidden(w.user_id)
       AND (w.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
       AND NOT (i.is_seed IS TRUE AND public.seed_hidden_for(w.user_id))
       -- The match's and the reply's own measure: exact miles, listing to post. NULL refuses.
       AND (public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles) IS TRUE;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_wanted_for_answer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_wanted_for_answer(uuid, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.declutter_my_reply_listings(uuid);
CREATE FUNCTION public.declutter_my_reply_listings(p_wanted_id uuid)
 RETURNS TABLE(id uuid, title text, current_price_cents integer, refuses text, floor_price_cents integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
  w public.declutter_wanted%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_wanted');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := (SELECT auth.uid());
  v_uid := public.declutter_assert_member(true);
  SELECT * INTO w FROM public.declutter_wanted d WHERE d.id = p_wanted_id;
  IF w.id IS NULL OR NOT w.public OR w.status <> 'open' OR w.expires_at <= now() OR w.user_id = v_uid
     OR public.are_users_blocked(v_uid, w.user_id)
     OR public.declutter_member_out(w.user_id)
     OR public.member_under_18(w.user_id)
     OR public.declutter_seller_hidden(w.user_id)
     OR (w.is_seed IS TRUE AND (SELECT public.seed_hidden_from_caller())) THEN
    RAISE EXCEPTION 'wanted_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN QUERY
    SELECT i.id, i.title, i.current_price_cents,
           CASE
             WHEN (public.declutter_miles(w.area_lat, w.area_lng, i.area_lat, i.area_lng) <= w.radius_miles) IS NOT TRUE THEN 'too_far'
             WHEN EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = i.id AND o.status = 'open') THEN 'open_offer'
           END,
           -- CHANGED (DEC-413): the caller's own listing's lowest price, so "I have this" warns under it.
           CASE WHEN i.drop_pct > 0 THEN pv.floor_price_cents END
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private pv ON pv.item_id = i.id AND pv.seller_id = v_uid
     WHERE i.seller_id = v_uid
       AND i.status = 'live'
       AND NOT (i.is_seed IS TRUE AND public.seed_hidden_for(w.user_id))
     ORDER BY i.created_at DESC, i.id
     LIMIT 100;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_my_reply_listings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_reply_listings(uuid) TO authenticated, service_role;
