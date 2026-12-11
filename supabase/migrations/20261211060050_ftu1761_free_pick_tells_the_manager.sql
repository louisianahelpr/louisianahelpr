-- FTU-1761 follow-up: a free pick that books a time tells the seller's manager.
--
-- declutter_pick_free_request (20261209210000_q4_53) now INSERTs the free order already 'paid' (so it never meets
-- declutter_orders_one_awaiting beside a pending checkout) and later UPDATEs only paid_at. The manager trigger of
-- 20261209235900 fired only AFTER UPDATE OF status when the status turned 'paid', so a manager handling the seller's
-- pickups was never told about that order, while a free order made through declutter_checkout_free (status flips)
-- still told them.
--
-- Here the trigger also watches paid_at: it fires once when the order is 'paid' and either the status has just turned
-- 'paid' or paid_at has just gone from NULL to set. A normal checkout that sets both in one UPDATE is one event, so one
-- notice. A free order (paid_with 'free') gets its own words instead of "new paid order".
-- Restated from 20261209235900 (the trigger and its function; nothing else changes). Replay-safe.

CREATE OR REPLACE FUNCTION public.declutter_order_paid_tells_manager()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller text;
BEGIN
  BEGIN
    v_seller := public.declutter_manager_first_name(NEW.seller_id);
    -- CHANGED (FTU-1761 review): an accepted trade is also paid_with 'free'; its lines are linked to the order before it
    -- turns paid. A trade pickup says trade, never "free item" (trades #2).
    IF NEW.paid_with IS NOT DISTINCT FROM 'free' AND EXISTS (
         SELECT 1 FROM public.declutter_cart_items c WHERE c.order_id = NEW.id AND c.swap_id IS NOT NULL) THEN
      PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
        'Trade pickup for ' || v_seller,
        v_seller || ' has a trade to hand over. You''re handling ' || v_seller
          || '''s pickups, so check the pickup time and get it handed over.',
        '/declutter?tab=selling', NEW.buyer_id);
    ELSIF NEW.paid_with IS NOT DISTINCT FROM 'free' THEN
      PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
        'Free item claimed for ' || v_seller,
        'Someone is picking up a free item of ' || v_seller || '''s. You''re handling ' || v_seller
          || '''s pickups, so check the pickup time and get it handed over.',
        '/declutter?tab=selling', NEW.buyer_id);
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

DROP TRIGGER IF EXISTS trg_declutter_order_paid_tells_manager ON public.declutter_orders;
CREATE TRIGGER trg_declutter_order_paid_tells_manager
  AFTER UPDATE OF status, paid_at ON public.declutter_orders
  FOR EACH ROW
  WHEN (NEW.status = 'paid' AND NOT NEW.is_seed
        AND (OLD.status IS DISTINCT FROM 'paid' OR (OLD.paid_at IS NULL AND NEW.paid_at IS NOT NULL)))
  EXECUTE FUNCTION public.declutter_order_paid_tells_manager();
