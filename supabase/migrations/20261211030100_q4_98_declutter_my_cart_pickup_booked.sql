-- Fix queue 12-03, packet Q4-98, DEC-475: a paid pickup order with no time booked showed the wrong to-do on both sides.
-- Home said "Pick up <item> · paid, waiting for the pickup" to a buyer who still had to choose a time (by book_by), and
-- told the seller "Hand over <item>" when they could do nothing until the buyer booked. declutter_my_cart carried no
-- booking state, so the to-do could not tell the cases apart.
--
-- declutter_my_cart gains three columns, for a paid pickup_home / porch / meetup order only (NULL otherwise):
--   pickup_booked  a declutter_bookings row with a slot_start exists
--   book_by        declutter_orders.book_by (the time the buyer must book by)
--   pickup_at      the booked slot_start
-- Restated VERBATIM from 20261203181503_declutter_pay_window_and_buyer_price_notices.sql (the newest CREATE), plus only
-- the lines marked "CHANGED (Q4-98 DEC-475)". The return type changes, so the function is dropped and created again;
-- my_badge_reads reads it with to_jsonb(c), so the badge read carries the new fields with no change of its own.
-- Same caller rule (auth.uid(), the line's own two sides), same grants. MONEY: none. REPLAY-SAFE: DROP IF EXISTS + CREATE.
-- Proof: src/test/pglite/fixQueueQ498MyCart.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

DROP FUNCTION IF EXISTS public.declutter_my_cart();
CREATE FUNCTION public.declutter_my_cart()
 RETURNS TABLE(line_id uuid, item_id uuid, item_title text, my_side text, seller_id uuid, price_cents integer, status text, checkout_by timestamp with time zone, order_id uuid, order_status text, handover text, premium_cents integer, total_cents integer, porch_ok boolean, delivery_cents integer, delivery_task_id uuid, handovers text[], closed_at timestamp with time zone, source text, photo_path text, pay_until timestamp with time zone, pickup_booked boolean, book_by timestamp with time zone, pickup_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.item_id,
         -- DC-18: the title kept on the line once the listing is gone; "former member" only when the seller's account is.
         COALESCE(i.title, c.item_title,
                  CASE WHEN c.seller_id IS NULL THEN 'An item from a former member' ELSE 'A listing that was taken down' END),
         CASE WHEN c.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         -- Q2427: a line still in the cart shows its original price (a bundle discount is applied at checkout).
         c.seller_id, CASE WHEN c.status = 'in_cart' THEN COALESCE(c.list_price_cents, c.price_cents) ELSE c.price_cents END,
         c.status, c.checkout_by, c.order_id,
         o.status, o.handover, o.premium_cents, o.total_cents,
         COALESCE(i.porch_ok, false), o.delivery_cents, od.task_id, i.handovers,
         c.closed_at,  -- DC-18: when an ended line ended
         CASE WHEN c.swap_id IS NOT NULL THEN 'swap' ELSE c.source END,  -- DB-5; CHANGED (trades #2): 'swap' = a trade line
         -- CHANGED 20261112054500 (F372): the item's first photo (storage path, the public job-photos bucket),
         -- for the line's own two sides only (the WHERE below); NULL once the listing or its photos are gone.
         (SELECT ph.storage_path FROM public.declutter_item_photos ph
           WHERE ph.item_id = c.item_id ORDER BY ph.position LIMIT 1),
         -- CHANGED 20261203181503 (DEC-122): until when Pay works for a line still in the cart. On an open order with a
         -- page: the hold (declutter_start_checkout hands that page back). Otherwise no new page starts after the
         -- line's own hold plus 10 minutes, so that, or the hold if it ends first. NULL once the line left the cart.
         CASE WHEN c.status <> 'in_cart' THEN NULL
              WHEN o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL THEN c.checkout_by
              ELSE LEAST(c.checkout_by,
                         c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') END,
         -- CHANGED (Q4-98 DEC-475): whether a paid pickup, porch or meetup order has its time booked, the time the buyer
         -- must book by, and the booked time. NULL for any other handover (Helpr delivery, seller delivery, shipping)
         -- and for a line with no paid order, so the to-dos can tell "choose a time" from "pick it up".
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start IS NOT NULL END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN o.book_by END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start END
    FROM public.declutter_cart_items c
    LEFT JOIN public.declutter_items i ON i.id = c.item_id
    LEFT JOIN public.declutter_orders o ON o.id = c.order_id
    LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
    LEFT JOIN public.declutter_bookings bk ON bk.order_id = o.id  -- CHANGED (Q4-98 DEC-475)
   WHERE (c.buyer_id = v_uid OR c.seller_id = v_uid)
     AND (c.status = 'in_cart' OR c.created_at > now() - interval '30 days')
     -- A test item stays out of a non-test viewer's cart (the items read policy's rule; its seller still sees it).
     AND (i.id IS NULL OR NOT i.is_seed OR c.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   ORDER BY (c.status = 'in_cart') DESC, c.checkout_by
   LIMIT 200;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_my_cart() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_cart() TO authenticated, service_role;
