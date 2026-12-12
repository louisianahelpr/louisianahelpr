-- DEC-533 follow-up (fix queue 12-03, Q4-49). Replaces the two triggers that tell a seller's manager (they stay on the
-- functions from 20261209235900_declutter_manager_told_of_offers_questions.sql; that file is not edited).
--   1. A manager was told "New offer" a second time for an offer they already knew about. The old trigger fired on ANY
--      update of an open offer waiting on the seller, and the listing re-check moves only respond_by/updated_at. It is
--      now two deferred constraint triggers: one on INSERT, one on an UPDATE that changes status, awaiting, the amount
--      or the counter round. A respond_by/updated_at-only update tells nobody.
--   2. A free item booked through the seller's pick is inserted as 'paid' and never UPDATEd to it, so the paid-order
--      notice never fired. It now fires on INSERT as well, and says nothing when the manager made the booking
--      themselves (auth.uid() is the seller's active manager).
-- MONEY: none. AUTHZ: functions keep SECURITY DEFINER with EXECUTE revoked. REPLAY-SAFE: CREATE OR REPLACE and DROP
-- TRIGGER IF EXISTS. Proof: src/test/pglite/declutterManagerToldQ449.pglite.mjs. Guard: src/test/fixQueue1203/q4-49.test.tsx.

DROP TRIGGER IF EXISTS trg_declutter_offer_tells_manager ON public.declutter_offers;
DROP TRIGGER IF EXISTS trg_declutter_offer_tells_manager_insert ON public.declutter_offers;
DROP TRIGGER IF EXISTS trg_declutter_offer_tells_manager_update ON public.declutter_offers;

CREATE CONSTRAINT TRIGGER trg_declutter_offer_tells_manager_insert
  AFTER INSERT ON public.declutter_offers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.status = 'open' AND NEW.awaiting = 'seller')
  EXECUTE FUNCTION public.declutter_offer_tells_manager();

CREATE CONSTRAINT TRIGGER trg_declutter_offer_tells_manager_update
  AFTER UPDATE ON public.declutter_offers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.status = 'open' AND NEW.awaiting = 'seller'
    AND (OLD.status IS DISTINCT FROM NEW.status OR OLD.awaiting IS DISTINCT FROM NEW.awaiting
      OR OLD.amount_cents IS DISTINCT FROM NEW.amount_cents OR OLD.counter_count IS DISTINCT FROM NEW.counter_count))
  EXECUTE FUNCTION public.declutter_offer_tells_manager();

CREATE OR REPLACE FUNCTION public.declutter_order_paid_tells_manager()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller text;
  v_trade boolean := false;
BEGIN
  BEGIN
    -- The manager booked it themselves: they already know.
    IF auth.uid() IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.declutter_manager_grants g
       WHERE g.seller_id = NEW.seller_id AND g.manager_id = auth.uid() AND g.status = 'active') THEN
      RETURN NULL;
    END IF;
    v_seller := public.declutter_manager_first_name(NEW.seller_id);
    -- A free item or a $0 trade is not a sale: nothing was paid, so the words say pickup, not sale.
    IF NEW.paid_with IS NOT DISTINCT FROM 'free' THEN
      v_trade := EXISTS (SELECT 1 FROM public.declutter_cart_items c WHERE c.order_id = NEW.id AND c.swap_id IS NOT NULL);
      IF v_trade THEN
        PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
          'Trade pickup for ' || v_seller,
          v_seller || ' agreed to a trade. You''re handling ' || v_seller
            || '''s pickups, so check the pickup time and get it handed over.',
          '/declutter?tab=selling', NEW.buyer_id);
      ELSE
        PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
          'Free item pickup for ' || v_seller,
          v_seller || ' is giving away a free item. You''re handling ' || v_seller
            || '''s pickups, so check the pickup time and get it handed over.',
          '/declutter?tab=selling', NEW.buyer_id);
      END IF;
    ELSE
      PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
        'New sale for ' || v_seller,
        v_seller || ' has a new paid order. You''re handling ' || v_seller
          || '''s pickups, so check the pickup time and get it handed over.',
        '/declutter?tab=selling', NEW.buyer_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_order_paid_tells_manager: order %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_order_paid_tells_manager', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_paid_tells_manager() FROM PUBLIC, anon, authenticated;

-- Named trg_declutter_orders_paid_* so it sorts AFTER trg_declutter_orders_a_notice_about (same-event row triggers fire
-- in name order; declutterNoticesNameTheItem.test.ts). The older trg_declutter_order_paid_* names are dropped.
DROP TRIGGER IF EXISTS trg_declutter_order_paid_tells_manager ON public.declutter_orders;
DROP TRIGGER IF EXISTS trg_declutter_orders_paid_tells_manager ON public.declutter_orders;
CREATE TRIGGER trg_declutter_orders_paid_tells_manager
  AFTER UPDATE OF status ON public.declutter_orders
  FOR EACH ROW
  WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NOT NEW.is_seed)
  EXECUTE FUNCTION public.declutter_order_paid_tells_manager();

DROP TRIGGER IF EXISTS trg_declutter_order_paid_tells_manager_insert ON public.declutter_orders;
DROP TRIGGER IF EXISTS trg_declutter_orders_paid_tells_manager_insert ON public.declutter_orders;
CREATE TRIGGER trg_declutter_orders_paid_tells_manager_insert
  AFTER INSERT ON public.declutter_orders
  FOR EACH ROW
  WHEN (NEW.status = 'paid' AND NOT NEW.is_seed)
  EXECUTE FUNCTION public.declutter_order_paid_tells_manager();
