-- SELL-01: a Declutter seller's To do said "Hand over 1 item" (and the Selling badge turned red) for every paid sale,
-- even while the buyer had not picked a time yet, or the item was already out or delivered and only the buyer could act.
-- The buyer's side got its facts in FTU-1150 (buyer_state). declutter_my_cart now returns seller_state on the seller's
-- own paid lines, so the to-do, the "To hand over" chip, the badge and Home count only the sales waiting on the seller.
-- my_badge_reads takes the cart with to_jsonb(c), so it carries it unchanged.
--
-- Restated from 20261221204001_ftu1150_my_cart_buyer_state.sql, the newest definition.
-- The return type changes, so DROP + CREATE. No table, policy or money changes. Safe to apply again.
-- PGlite: node src/test/pglite/sell01SellerState.pglite.mjs
DROP FUNCTION IF EXISTS public.declutter_my_cart();
CREATE FUNCTION public.declutter_my_cart()
 RETURNS TABLE(line_id uuid, item_id uuid, item_title text, my_side text, seller_id uuid, price_cents integer, status text, checkout_by timestamp with time zone, order_id uuid, order_status text, handover text, premium_cents integer, total_cents integer, porch_ok boolean, delivery_cents integer, delivery_task_id uuid, handovers text[], closed_at timestamp with time zone, source text, photo_path text, pay_until timestamp with time zone, pickup_booked boolean, book_by timestamp with time zone, pickup_at timestamp with time zone, seller_name text, buyer_state jsonb, seller_state jsonb)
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
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start END,
         -- CHANGED (FTUD-13): the seller as "Ann S." on the BUYER's own lines, so each checkout card says who it pays.
         -- NULL on the seller's side, for a deleted seller, and across a block or a ban (declutter_names_hidden).
         CASE WHEN c.seller_id IS NOT NULL AND c.seller_id <> v_uid AND NOT public.declutter_names_hidden(v_uid, c.seller_id)
              THEN (SELECT public.member_display_name(sp.full_name, NULL) FROM public.profiles sp WHERE sp.user_id = c.seller_id) END,
         -- CHANGED (FTU-1150): the facts that decide whether a paid order waits on its BUYER (the rule on their order card,
         -- orderWaitsOnYou): the porch photo, both sides' handover taps, and the seller's own drop-off. Dates and one
         -- yes/no only, all of which the buyer already reads from declutter_my_handover and
         -- declutter_seller_delivery_booking. NULL on the seller's side and for a line with no paid order.
         CASE WHEN o.status = 'paid' AND c.buyer_id = v_uid THEN jsonb_build_object(
           'set_out_at', h.set_out_at, 'picked_up_at', h.picked_up_at, 'confirmed_at', h.confirmed_at,
           'seller_confirmed_at', h.seller_confirmed_at, 'no_show_reported_at', h.no_show_reported_at,
           'buyer_no_show_answer_by', CASE WHEN h.buyer_no_show_reported_at IS NOT NULL THEN h.buyer_no_show_answer_by END,
           'needs_time', COALESCE(sd.status = 'needs_time', false),
           'move_asked', COALESCE(sd.proposed_start IS NOT NULL AND sd.proposed_by = 'seller', false),
           'delivered_at', sd.delivered_at,
           'late_from', CASE WHEN sd.status = 'booked' AND sd.delivered_at IS NULL THEN sd.slot_end
             + make_interval(mins => (public.declutter_seller_delivery_rules() ->> 'not_delivered_after_minutes')::integer) END) END,
         -- CHANGED (SELL-01): the facts that decide whether a paid sale waits on its SELLER: the porch photo, both sides'
         -- handover taps, the seller's own drop-off, the carrier's first scan and an open problem (then it is on hold).
         -- The seller already reads all of them on their order card. NULL on the buyer's side and for a line with no
         -- paid order.
         CASE WHEN o.status = 'paid' AND c.seller_id = v_uid THEN jsonb_build_object(
           'set_out_at', h.set_out_at, 'picked_up_at', h.picked_up_at, 'confirmed_at', h.confirmed_at,
           'seller_confirmed_at', h.seller_confirmed_at,
           'no_show_reported_at', h.no_show_reported_at, 'no_show_answer_by', h.no_show_answer_by,
           'buyer_no_show_reported_at', h.buyer_no_show_reported_at,
           'needs_time', COALESCE(sd.status = 'needs_time', false),
           'move_asked', COALESCE(sd.proposed_start IS NOT NULL AND sd.proposed_by = 'buyer', false),
           'delivered_at', sd.delivered_at,
           'shipped_at', (SELECT max(sh.accepted_at) FROM public.shipments sh WHERE sh.declutter_order_id = o.id),
           'problem_open', EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')) END
    FROM public.declutter_cart_items c
    LEFT JOIN public.declutter_items i ON i.id = c.item_id
    LEFT JOIN public.declutter_orders o ON o.id = c.order_id
    LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
    LEFT JOIN public.declutter_bookings bk ON bk.order_id = o.id  -- CHANGED (Q4-98 DEC-475)
    LEFT JOIN public.declutter_handovers h ON h.order_id = o.id  -- CHANGED (FTU-1150)
    LEFT JOIN public.declutter_seller_deliveries sd ON sd.order_id = o.id  -- CHANGED (FTU-1150)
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
