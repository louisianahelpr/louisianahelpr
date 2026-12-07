-- SHO-253 (Shops audit 12-03, fix queue Q1-25): a "left out" (porch) shop's delivery and Helpr-delivery orders ran the
-- left-out photo rules.
--
-- Before: an order copied its shop's handover_mode at insert, and only a service, rental or at-home line moved it to
-- in person (20261108200421). A porch shop that also delivers (shop_set_order_delivery) or offers Helpr delivery
-- (shop_set_order_helpr_delivery) got handover_mode = 'porch' on those orders too. So the shop was told "Take photo
-- and mark ready" and had no "Delivered" tap (shops_mark_handed_over refuses porch: porch_uses_photo), the buyer was
-- told the order was "left out for you", shop_handover_sweep paid the shop 48 hours after the photo whether or not the
-- order arrived (on a Helpr order, even if no Helpr ever picked it up), and with no photo shop_refund_sweep refunded
-- the buyer and gave the shop a strike 3 days after the ready day, even after a real delivery.
--
-- Now: an order whose fulfillment is not 'pickup' always hands over in person, the same way services do.
--   1. shop_orders_handover_mode_frozen: an order written as a delivery is in person at insert, and an unpaid
--      (awaiting_hold) porch order the buyer switches to shop_delivers or helpr_delivers moves to in person in the same
--      UPDATE. Every other change is still refused (handover_mode_frozen), so a paid order never moves.
--   2. trg_shop_orders_handover_mode now also fires on UPDATE OF fulfillment, so the two delivery setters (which only
--      set fulfillment) reach rule 1 without being restated.
--   3. Backfill: open delivery orders (awaiting_hold, held, accepted) still on porch with no ready photo move to in
--      person. The frozen trigger allows that move only before the hold, so the backfill runs with that one trigger
--      disabled and enables it again in the same migration. An order whose porch photo is already in keeps its clock.
-- Every porch branch of shop_refund_sweep, shop_handover_sweep and shops_mark_ready reads o.handover_mode = 'porch', so
-- none of them reaches a delivery order any more and none is restated. A Helpr order that fell back to pickup stays in
-- person, which is right for an in-person pickup.
--
-- Restated from its NEWEST CREATE: shop_orders_handover_mode_frozen (20261108200421_shops_services_in_person.sql);
-- only the lines marked "SHO-253" change.
-- MONEY: yes (which orders the porch photo pays out, refunds and strikes; lh-money-escrow). AUTHZ: trigger function
--   only, EXECUTE revoked from PUBLIC, anon, authenticated.
-- REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS before CREATE TRIGGER; the backfill touches nothing on a
--   second run.
-- Proof: src/test/pglite/shopsDeliveryOrdersInPerson.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.shop_orders_handover_mode_frozen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.handover_mode := COALESCE((SELECT s.handover_mode FROM public.shops s WHERE s.id = NEW.shop_id), 'in_person');
    -- SHO-253: an order written as a delivery hands over in person.
    IF NEW.fulfillment IS DISTINCT FROM 'pickup' THEN
      NEW.handover_mode := 'in_person';
    END IF;
  ELSIF OLD.handover_mode = 'porch' AND OLD.status = 'awaiting_hold'
    AND NEW.fulfillment IS DISTINCT FROM OLD.fulfillment AND NEW.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN
    -- SHO-253: the buyer chose delivery before paying (shop_set_order_delivery / shop_set_order_helpr_delivery).
    NEW.handover_mode := 'in_person';
  ELSIF NEW.handover_mode IS DISTINCT FROM OLD.handover_mode
    -- audit 11-08 #3: the one allowed move, porch -> in person, on an unpaid order that holds a service, rental or
    -- at-home line (written by shop_order_lines_service_in_person).
    AND NOT (OLD.handover_mode = 'porch' AND NEW.handover_mode = 'in_person' AND OLD.status = 'awaiting_hold'
             AND EXISTS (SELECT 1 FROM public.shop_order_lines l
                          WHERE l.order_id = OLD.id AND (l.kind IN ('service', 'rental') OR l.at_buyer))) THEN
    RAISE EXCEPTION 'handover_mode_frozen' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_handover_mode_frozen() FROM PUBLIC, anon, authenticated;

-- SHO-253: also on a fulfillment change, so the delivery setters reach the move above.
DROP TRIGGER IF EXISTS trg_shop_orders_handover_mode ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_handover_mode BEFORE INSERT OR UPDATE OF handover_mode, fulfillment ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_handover_mode_frozen();

-- SHO-253 backfill: open delivery orders still on porch with no ready photo. The frozen trigger refuses this move after
-- the hold, so it is off for this one statement only.
ALTER TABLE public.shop_orders DISABLE TRIGGER trg_shop_orders_handover_mode;
UPDATE public.shop_orders o SET handover_mode = 'in_person'
 WHERE o.handover_mode = 'porch'
   AND o.fulfillment IN ('shop_delivers', 'helpr_delivers')
   AND o.status IN ('awaiting_hold', 'held', 'accepted')
   AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_photo_path IS NOT NULL);
ALTER TABLE public.shop_orders ENABLE TRIGGER trg_shop_orders_handover_mode;
