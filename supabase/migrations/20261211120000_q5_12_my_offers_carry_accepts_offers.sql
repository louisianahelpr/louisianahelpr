-- Q5-12 (DEC-101): declutter_my_offers also returns accepts_offers (the item's offers switch), so a buyer's card can hide
-- "Answer with a price" when the seller turned offers off (declutter_respond_offer would only refuse it with offers_off
-- after the buyer typed a price). Restates the newest definition (20261210233000_q4_94) with ONE new last column.
-- The return type changes, so the function is dropped first; the grants are restated below.

DROP FUNCTION IF EXISTS public.declutter_my_offers();

CREATE FUNCTION public.declutter_my_offers()
RETURNS TABLE (offer_id uuid, item_id uuid, item_title text, my_side text, amount_cents integer,
               awaiting text, status text, respond_by timestamptz, counter_count integer,
               current_price_cents integer, floor_price_cents integer, updated_at timestamptz,
               from_wanted boolean, open_wanted_id uuid, buyer_display text, close_reason text, accepts_offers boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT o.id, o.item_id, i.title,
         CASE WHEN o.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         o.amount_cents, o.awaiting, o.status, o.respond_by, o.counter_count,
         i.current_price_cents,
         CASE WHEN o.seller_id = v_uid THEN p.floor_price_cents END,
         o.updated_at,
         (o.wanted_id IS NOT NULL),
         w.id,
         -- CHANGED 20261112010100: no name once either side blocked the other or either is banned (the card drops "From ...").
         CASE WHEN o.seller_id = v_uid AND o.buyer_id IS DISTINCT FROM v_uid AND o.wanted_id IS NULL AND bp.user_id IS NOT NULL
               AND NOT public.declutter_names_hidden(o.seller_id, o.buyer_id)
              THEN public.member_display_name(bp.full_name) END,
         -- CHANGED 20261209210000 (DEC-085): why a voided offer closed; a hold whose item then sold reads as sold.
         CASE WHEN o.status <> 'voided' THEN NULL
              -- CHANGED (DEC-088): closed by the offer's own buyer's hold (Buy now, a bundle or a trade): never "went to
              -- someone else" or "on hold for another buyer".
              WHEN o.close_reason = 'hold' AND EXISTS (SELECT 1 FROM public.declutter_cart_items c
                                                        WHERE c.id = o.voided_by_line AND c.buyer_id = o.buyer_id) THEN 'own_hold'
              WHEN o.close_reason = 'hold' AND i.status IN ('sold', 'completed', 'sold_elsewhere') THEN 'sold'
              ELSE o.close_reason END,
         -- CHANGED 20261211120000 (DEC-101): the item's offers switch, so the buyer's card never offers a counter it will refuse.
         i.accepts_offers
    FROM public.declutter_offers o
    JOIN public.declutter_items i ON i.id = o.item_id
    LEFT JOIN public.declutter_item_private p ON p.item_id = o.item_id
    LEFT JOIN public.declutter_wanted w
           ON w.id = o.wanted_id AND w.user_id = v_uid AND o.buyer_id = v_uid AND w.status = 'open'
    LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
   WHERE (o.buyer_id = v_uid OR o.seller_id = v_uid)
     AND (o.status = 'open' OR o.updated_at > now() - interval '30 days')
     -- A test item stays out of a non-test viewer's list (the items read policy's rule; its seller still sees it).
     AND (NOT i.is_seed OR i.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   ORDER BY (o.status = 'open') DESC, o.updated_at DESC
   LIMIT 200;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_my_offers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_offers() TO authenticated, service_role;
