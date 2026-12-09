-- Fix queue 12-03 Q3-48 / FTU-1152 (same problem: FTU-0828): a porch buyer's "Payment received" notice read
-- "You paid $37.45 for Lamp. Pickup Sun 11/2, 3–5 PM · porch." A first-time buyer could drive over at 3 PM before the
-- seller put the item out. The porch line now says to wait: "Porch pickup Sun 11/2, 3–5 PM. We'll tell you when it's
-- out. Don't go before then." (the card's own line already says "Wait for the porch photo before you go").
-- This restates the newest declutter_paid_next_step (20261102031000_declutter_seller_delivery_book_by.sql) word for
-- word, with only the porch branch's words changed. Nothing about when anything happens changes.
-- Spanish shape: supabase/functions/_shared/noticeEs.ts. Proof: src/test/pglite/q348PorchPaidWaitForOut.pglite.mjs.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a function 20261102031000 already created (same signature, same return type);
-- the grants are restated as they were.

CREATE OR REPLACE FUNCTION public.declutter_paid_next_step(p_order_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN o.handover = 'delivery' THEN
      'Next: we''re finding a Helpr to bring it to your door. We''ll tell you when one takes it.'
    WHEN o.handover = 'ship' THEN
      'Next: the seller ships it. We''ll tell you when it''s on the way.'
    WHEN o.handover = 'seller_delivery' THEN
      CASE WHEN EXISTS (SELECT 1 FROM public.declutter_seller_deliveries d
                         WHERE d.order_id = o.id AND d.status = 'booked' AND d.slot_start IS NOT NULL)
           THEN 'Next: the seller delivers at the time you chose.'
           -- CHANGED (A3-72): no time yet says by when, as a pickup does.
           ELSE 'Next: pick a new delivery time in Buying'
             || COALESCE(', by ' || to_char(o.book_by AT TIME ZONE 'America/Chicago', 'Dy FMMM/FMDD, FMHH12:MI AM'), '') || '.' END
    WHEN EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
      CASE WHEN o.pickup_slot_start IS NOT NULL
                AND EXISTS (SELECT 1 FROM public.declutter_bookings b
                             WHERE b.order_id = o.id AND b.slot_start = o.pickup_slot_start) THEN
             CASE o.handover
               -- CHANGED (Q3-48 FTU-1152): the buyer waits for the "it's out" notice before going.
               WHEN 'porch' THEN 'Porch pickup ' || public.declutter_pickup_when(o.id) || '. We''ll tell you when it''s out. Don''t go before then.'
               WHEN 'meetup' THEN 'Meet ' || public.declutter_pickup_when(o.id)
                 || COALESCE(' at ' || (SELECT m.spot_name FROM public.declutter_order_meetups m WHERE m.order_id = o.id), '') || '.'
               ELSE 'Pickup ' || public.declutter_pickup_when(o.id) || ' · at the door.' END
           ELSE 'Next: pick up your items at the time you chose.' END
    ELSE 'Next: choose your pickup time in Buying'
      || COALESCE(', by ' || to_char(o.book_by AT TIME ZONE 'America/Chicago', 'Dy FMMM/FMDD, FMHH12:MI AM'), '') || '.'
  END
  FROM public.declutter_orders o
  WHERE o.id = p_order_id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_paid_next_step(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_paid_next_step(uuid) TO service_role;
