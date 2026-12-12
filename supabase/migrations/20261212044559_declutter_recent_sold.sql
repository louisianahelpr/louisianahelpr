-- VD-3 (owner 12-11, Vinted vs Declutter item 3): under the sell form's price, up to 3 recent Declutter sales of the
-- same category and condition near the seller, each with its sold price. The fair-price range
-- (declutter_price_hint) stays as it is; this is the few examples beside it.
--
-- Public sold data only: the item's title and the price it sold for. Never a buyer or seller id or name, never a
-- photo, address, date or item id. The same sales the range counts: paid and handed over in the last 365 days, a real
-- price (not a $0 free handover), no seed rows or seed members, no member who has left or been removed, within 25
-- miles of the point rounded to 1 decimal, one sale per pair of members, never a removed or hidden listing or a
-- blocked member, and only once the area has sales from 3+ sellers and 3+ buyers. Signed in only, behind the price
-- hint's own switch (on for everyone). Reviewed by lh-authz-rls (12-11).
CREATE OR REPLACE FUNCTION public.declutter_recent_sold(p_category text, p_condition_stars integer, p_lat numeric, p_lng numeric)
RETURNS TABLE(title text, price_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_blocked uuid[];
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_price_hint');
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_category IS NULL OR p_condition_stars IS NULL OR p_lat IS NULL OR p_lng IS NULL
     OR p_condition_stars NOT BETWEEN 1 AND 5 THEN
    RETURN;
  END IF;
  v_blocked := coalesce(public.declutter_my_block_partners(), '{}'::uuid[]);
  RETURN QUERY
    WITH sold AS (
      SELECT i.title, c.price_cents, c.seller_id, c.buyer_id, o.handed_over_at
        FROM public.declutter_cart_items c
        JOIN public.declutter_orders o ON o.id = c.order_id
        JOIN public.declutter_items i ON i.id = c.item_id
       WHERE c.status = 'paid'
         AND c.price_cents > 0
         AND o.status = 'handed_over'
         AND o.handed_over_at > now() - interval '365 days'
         AND NOT c.is_seed AND NOT o.is_seed AND NOT i.is_seed
         AND NOT EXISTS (SELECT 1 FROM public.profiles p
                          WHERE p.user_id IN (c.seller_id, c.buyer_id) AND COALESCE(p.is_seed, false))
         -- Never a listing an admin took down or the seller hid, and never anyone who blocked the caller (or was blocked).
         AND i.status NOT IN ('removed', 'rejected')
         AND NOT COALESCE(i.seller_hidden, false)
         AND NOT (c.seller_id = ANY (v_blocked)) AND NOT (c.buyer_id = ANY (v_blocked))
         AND i.category = p_category
         AND i.condition_stars = p_condition_stars
         AND public.declutter_miles(round(p_lat, 1), round(p_lng, 1), i.area_lat, i.area_lng) <= 25
         AND NOT public.declutter_member_out(c.seller_id)
         AND NOT public.declutter_member_out(c.buyer_id)
    ), one_per_pair AS (
      -- The latest sale between each pair of members, whichever way it went (as the range counts them).
      SELECT DISTINCT ON (least(s.seller_id, s.buyer_id), greatest(s.seller_id, s.buyer_id))
             s.title, s.price_cents, s.seller_id, s.buyer_id, s.handed_over_at
        FROM sold s
       ORDER BY least(s.seller_id, s.buyer_id), greatest(s.seller_id, s.buyer_id), s.handed_over_at DESC
    )
    -- Privacy floor (lh-authz-rls review): examples show only once the area has sales from at least 3 sellers and 3
    -- buyers, so one person's deal is never singled out by asking from their street.
    SELECT left(x.title, 80)::text, x.price_cents::integer
      FROM one_per_pair x
     WHERE (SELECT count(DISTINCT y.seller_id) FROM one_per_pair y) >= 3
       AND (SELECT count(DISTINCT y.buyer_id) FROM one_per_pair y) >= 3
     ORDER BY x.handed_over_at DESC
     LIMIT 3;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_recent_sold(text, integer, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_recent_sold(text, integer, numeric, numeric) TO authenticated, service_role;
