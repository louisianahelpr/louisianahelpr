-- DEC-125 (Declutter deep audit 12-03, fix queue Q4-45): a gift card set aside on an order that never got a card page
-- made the next Pay charge the buyer in full and then refund it.
--
-- redeem_gift_card_for_declutter_order (20261105030604) sets the gift aside and writes declutter_orders.gift_cents /
-- gift_card_id BEFORE declutter-checkout asks Stripe for the remainder page. When anything after the redeem fails
-- (the wallet customer, sessions.create, the amount_total check, attach), the order stays awaiting_payment with the
-- gift held and no page. The buyer's gift pick is local screen state, so the next Pay (after a reload or Back) sends no
-- gift: declutter-checkout charges total + setup with no gift_cents in the metadata, and declutter_mark_order_paid sees
-- amount + gift_cents != total and records an amount_mismatch refund. Charged, refunded, order still unpaid.
-- declutter_retire_order cannot help: it matches stripe_checkout_session_id = p_session_id, and NULL matches nothing.
--
-- declutter_release_order_gift gives that gift back ('sent', the same put-back the redeem and the status trigger use;
-- the gift was lowered to what it paid and its leftover is already the buyer's child gift, so 'sent' at its amount
-- conserves value) and zeroes the order's gift_cents / gift_card_id. It acts ONLY on the buyer's own awaiting_payment
-- order with a gift held and NO page attached; any other row (a page open, paid, closed, another buyer's) is left alone
-- and answers false. declutter-checkout calls it on a Pay that sends no gift, before it makes the full-price page.
-- Service role only, like the redeem.
CREATE OR REPLACE FUNCTION public.declutter_release_order_gift(p_order_id uuid, p_buyer uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_gift uuid;
BEGIN
  IF p_order_id IS NULL OR p_buyer IS NULL THEN
    RETURN false;
  END IF;
  SELECT gift_card_id INTO v_gift
    FROM public.declutter_orders
   WHERE id = p_order_id AND buyer_id = p_buyer AND status = 'awaiting_payment'
     AND stripe_checkout_session_id IS NULL AND gift_cents > 0
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.gift_cards SET status = 'sent', declutter_order_id = NULL
   WHERE id = v_gift AND status = 'reserved' AND declutter_order_id = p_order_id;
  UPDATE public.declutter_orders SET gift_cents = 0, gift_card_id = NULL WHERE id = p_order_id;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_release_order_gift(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_release_order_gift(uuid, uuid) TO service_role;
