-- DEC-129 (fix queue 1203, packet Q4-10): "Remove" on a cart line was refused for up to 35 minutes after the buyer
-- backed out of the Stripe page, though the hold line says "Not ready? Remove it anytime, no strike."
--
-- declutter_remove_cart_item refused (checkout_open) while the order had a page and the ORDER was under 35 minutes
-- old. Nothing closed the page when the buyer left it (Stripe keeps it open 31 minutes), and the test read the
-- order's age, not the page's: a page attached later to an older order could still be open while Remove went through.
--
--   1. declutter_orders.checkout_page_open_until: set to now() + 35 minutes each time a NEW page is attached (a
--      trigger on stripe_checkout_session_id, so declutter_attach_checkout_session is unchanged). A page lives 31
--      minutes (PAGE_LIFETIME_S in declutter-checkout), so 35 covers it with the same margin as before.
--   2. declutter_checkout_page_closed(order, session), service only: the declutter-checkout action remove_line calls it
--      after Stripe closed (or had already closed) the page, so the open window ends now.
--   3. declutter_remove_cart_item RESTATED from 20261108195151 (its newest definition) with one change: the
--      checkout_open test reads the page's own window. An order attached before this migration has no window yet and
--      keeps the old rule (order age under 35 minutes).

ALTER TABLE public.declutter_orders ADD COLUMN IF NOT EXISTS checkout_page_open_until timestamptz;

CREATE OR REPLACE FUNCTION public.declutter_orders_page_open_until()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.stripe_checkout_session_id IS NOT NULL
     AND NEW.stripe_checkout_session_id IS DISTINCT FROM OLD.stripe_checkout_session_id THEN
    NEW.checkout_page_open_until := now() + interval '35 minutes';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_orders_page_open_until() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_orders_page_open_until ON public.declutter_orders;
CREATE TRIGGER trg_declutter_orders_page_open_until
  BEFORE UPDATE OF stripe_checkout_session_id ON public.declutter_orders
  FOR EACH ROW EXECUTE FUNCTION public.declutter_orders_page_open_until();

CREATE OR REPLACE FUNCTION public.declutter_checkout_page_closed(p_order_id uuid, p_session_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  UPDATE public.declutter_orders SET checkout_page_open_until = now()
   WHERE id = p_order_id AND status = 'awaiting_payment' AND stripe_checkout_session_id = p_session_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_checkout_page_closed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_checkout_page_closed(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_remove_cart_item(p_line_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item uuid;
  v_swap uuid;
  l record;
  o public.declutter_orders;  -- a row type, so o.id reads NULL when the line has no order
  v_status text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT c.item_id, c.swap_id INTO v_item, v_swap FROM public.declutter_cart_items c WHERE c.id = p_line_id AND c.buyer_id = v_uid;
  IF v_item IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Lock order: items (id order; a trade line takes both of the trade's items, end_swap's order) -> orders -> lines.
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id = v_item
      OR i.id IN (SELECT f.item_id FROM public.declutter_swap_offers f WHERE f.id = v_swap
                  UNION ALL SELECT f.offered_item_id FROM public.declutter_swap_offers f WHERE f.id = v_swap)
   ORDER BY i.id FOR UPDATE;
  SELECT c.*, i.title INTO l
    FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
   WHERE c.id = p_line_id AND c.buyer_id = v_uid;
  IF l.order_id IS NOT NULL THEN
    SELECT x.* INTO o FROM public.declutter_orders x WHERE x.id = l.order_id FOR UPDATE;
  END IF;
  PERFORM 1 FROM public.declutter_cart_items c WHERE c.id = p_line_id FOR UPDATE;
  SELECT c.status INTO v_status FROM public.declutter_cart_items c WHERE c.id = p_line_id;
  IF v_status = 'removed' THEN
    RETURN 'already';
  END IF;
  IF v_status <> 'in_cart' THEN
    RAISE EXCEPTION 'not_in_cart' USING ERRCODE = '55000', HINT = 'This item is not in your cart any more.';
  END IF;
  -- CHANGED (DEC-129): the page's own window, ended early once declutter-checkout closed the page on Stripe. An order
  -- attached before 20261209140000 has no window and keeps the old order-age rule.
  IF o.id IS NOT NULL AND o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL
     AND COALESCE(o.checkout_page_open_until, o.created_at + interval '35 minutes') > now() THEN
    RAISE EXCEPTION 'checkout_open' USING ERRCODE = '55000',
      HINT = 'You opened checkout for this. Close the payment page, then try again in a few minutes.';
  END IF;

  UPDATE public.declutter_cart_items SET status = 'removed', closed_at = now()
   WHERE id = p_line_id AND status = 'in_cart';
  IF o.id IS NOT NULL AND o.status = 'awaiting_payment' THEN
    UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
     WHERE id = o.id AND status = 'awaiting_payment';
    UPDATE public.declutter_cart_items SET order_id = NULL
     WHERE order_id = o.id AND status = 'in_cart';
  END IF;
  IF public.declutter_seller_out(l.seller_id) THEN
    UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = l.item_id AND status = 'reserved';
  ELSE
    UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = l.item_id AND status = 'reserved';
    IF l.swap_id IS NULL THEN
      PERFORM public.declutter_notify(l.seller_id, 'new_offers', 'Back on sale',
        format('The buyer let "%s" go before checking out. It''s back on sale.', l.title),
        '/declutter?tab=selling', v_uid);
    END IF;
  END IF;
  -- CHANGED (trades, lead 11-08): removing a trade line backs out of the whole trade now: the other side's line is
  -- released, money offers the holds voided reopen on both items, and both sides get one "Trade cancelled" notice.
  IF l.swap_id IS NOT NULL THEN
    PERFORM public.declutter_end_swap(l.swap_id, v_uid);
  END IF;
  RETURN 'removed';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_remove_cart_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_remove_cart_item(uuid) TO authenticated, service_role;
