-- SHO-080 (Shops deep audit 12-03): "Marking it ready ends the refund time" (ends_at_tap) and "counts from the day
-- before" (from_day_before) differ only for a ready tap earlier than the day before the ready date
-- (shop_order_free_cancel_until, 20261019015018: from_day_before = least(ready, greatest(tap, day-before 00:00))).
-- The app never offers that tap (ShopHandoverActions S032: "You can mark it ready from {date}, the day before it's
-- due"), but shops_mark_ready (newest 20261112081213) had no such check, so a direct API call could still end a
-- buyer's free cancel days early on an ends_at_tap shop. The settings picker now offers only the two choices that
-- differ (ends_at_tap reads as from_day_before), and this makes that true on the server.
--
-- The fix: a trigger on the one table every ready tap writes (shop_handovers.ready_at, written only by
-- shops_mark_ready), the same shape as the preorder guard (shop_handovers_preorder_ready_guard, 20261108184654 step
-- 7), so no later restatement of shops_mark_ready can skip it. A non-preorder order's first ready time is refused
-- before the day before its ready date (Louisiana date) with 'ready_too_early'. A preorder keeps its own 14-day
-- window; a retake of an order already marked ready is left alone (the first ready time never moves); a service
-- never taps before its ready date, so it is never refused here.
-- AUTHZ: none (trigger function, no grants to callers). MONEY: the free-cancel moment can no longer be moved earlier
-- than the day before (lh-money-escrow review). REPLAY-SAFE: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/shopsReadyTapFromDayBefore.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shop_handovers_ready_day_before_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ready date;
BEGIN
  IF NEW.ready_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.ready_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.shop_handovers h
                                   WHERE h.order_id = NEW.order_id AND h.ready_at IS NOT NULL) THEN
    RETURN NEW;  -- shops_mark_ready's retake: ON CONFLICT keeps the first ready time
  END IF;
  SELECT o.ready_date INTO v_ready FROM public.shop_orders o
   WHERE o.id = NEW.order_id AND o.preorder_item_id IS NULL;
  IF v_ready IS NOT NULL AND public.shop_local_today() < v_ready - 1 THEN
    RAISE EXCEPTION 'ready_too_early' USING ERRCODE = '55000',
      HINT = format('You can mark this order ready from %s, the day before it''s due.', to_char(v_ready - 1, 'FMMonth FMDD'));
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_handovers_ready_day_before_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_handovers_ready_day_before_guard ON public.shop_handovers;
CREATE TRIGGER trg_shop_handovers_ready_day_before_guard
  BEFORE INSERT OR UPDATE OF ready_at ON public.shop_handovers
  FOR EACH ROW EXECUTE FUNCTION public.shop_handovers_ready_day_before_guard();
