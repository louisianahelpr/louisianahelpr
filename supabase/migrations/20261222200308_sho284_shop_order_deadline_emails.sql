-- SHO-284 (owner, 2026-12-22, docs/OWNER-DECISIONS.md): "shop buyers get order emails". The notices that start a clock
-- on somebody's money went to the app only, so a buyer who does not open it could lose the time to say something is
-- wrong. They are emailed now, to both sides, and "the shop says you have your order" names the day and time to answer by.
-- The mail still goes through email_shop_order_notice -> send_notice_email (the member's Orders email switch, the
-- master switch, the suppression list, the test/seed recipient refusal). Titles are matched to what the sender writes.
-- Replay-safe. Guard: src/test/shopOrderDeadlineEmails.test.ts; proof: src/test/pglite/shopsMoneyRules.pglite.mjs.

-- Restated from 20261222200302_sho263_300_364_problem_windows.sql.
CREATE OR REPLACE FUNCTION public.shops_mark_handed_over(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  v_by text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet, so this order cannot be handed over.';
  END IF;
  -- S015 (Shops audit 11-12): on a Helpr-delivered order the Helpr's drop-off is the handover (the buyer's or the
  -- task's confirm completes it), so the shop's own "Handed over" tap would start the 48-hour auto-pay even if the
  -- Helpr never delivered. Refused, unless no Helpr took it and it became a pickup (helpr_unfilled_at).
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivers_handover' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order. It finishes when the buyer has it, so there is nothing to mark.';
  END IF;
  IF o.handover_mode = 'porch' THEN
    RAISE EXCEPTION 'porch_uses_photo' USING ERRCODE = '22023',
      HINT = 'This order is left out for pickup. Take the ready photo instead; it tells the buyer.';
  END IF;
  -- SHO-376 reverted in the landing train: an early handover starts the payout clock early, a money-timing change
  -- for the owner to decide. Every order (preorders too) still waits for its ready date, as on origin/main.
  IF public.shop_local_today() < o.ready_date THEN
    RAISE EXCEPTION 'not_ready_date_yet' USING ERRCODE = '55000',
      HINT = 'You can mark it handed over from the ready date on.';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id;
  IF h.problem_at IS NOT NULL THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  IF h.shop_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_marked', 'order_id', o.id);
  END IF;
  INSERT INTO public.shop_handovers (order_id, shop_confirmed_at) VALUES (o.id, now())
  ON CONFLICT (order_id) DO UPDATE SET shop_confirmed_at = now(), no_show_at = NULL  -- SHO-300: the shop takes its no-show report back
   WHERE public.shop_handovers.shop_confirmed_at IS NULL AND public.shop_handovers.confirmed_at IS NULL;
  -- CHANGED (SHO-284): the notice (and its email) names the moment, the same 48 hours shop_handover_sweep waits.
  v_by := to_char((now() + interval '48 hours') AT TIME ZONE 'America/Chicago', 'FMDay, FMMonth FMDD at FMHH12:MI AM');
  -- S017 (Shops audit 11-12): a service is "done" ("It's done" / "Something's wrong"), a shop delivery "delivered".
  PERFORM public.declutter_notify(o.buyer_id, 'payment',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says the work is done' ELSE 'The shop says you have your order' END,
    CASE
      WHEN public.shop_order_is_service(o.id) THEN
        format('The shop marked your order for %s as done. If it is, tap "It''s done". If something''s wrong, tap "Something''s wrong" by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
      WHEN o.fulfillment = 'shop_delivers' THEN
        format('The shop marked your order for %s as delivered. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
      ELSE
        format('The shop marked your order for %s as handed over. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" by %s; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'), v_by)
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'marked', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_handed_over(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_handed_over(uuid) TO authenticated, service_role;

-- Restated from 20261217024500_shops_order_emails_receipts_by_title.sql, with two title lists added.
DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'New preorder', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready', 'Order paid in full')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 (fix/audit-ml-1215-sho-06): the buyer hears by email that the order ended and the hold came off.
     OR (NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 + CHANGED (SHO-306): the shop hears by email that an order it may be making ended or was refunded.
     OR (NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled', 'Order cancelled late', 'No-show recorded',
                       'Order refunded', 'Preorder cancelled')
         AND NEW.link LIKE '/shops/dashboard%')
     -- NEW (SHO-284, owner 2026-12-22 "shop buyers get order emails"): a notice with a deadline on the buyer's money.
     OR (NEW.title IN ('The shop says you have your order', 'The shop says the work is done', 'Did you get your order?',
                       'The shop says you missed your pickup', 'The shop says you missed your delivery',
                       'The shop says you missed your appointment', 'Part of your order refunded')
         AND NEW.link LIKE '/shops/orders%')
     -- NEW (SHO-284): the shop's side of the same things, which hold or change its pay, and the January home-kitchen
     -- pause (SHO-070).
     OR (NEW.title IN ('Pickup problem reported', 'Delivery problem reported', 'Problem reported', 'No-show reported',
                       'Did the buyer get this order?', 'Part of an order refunded', 'An order was refunded',
                       'Confirm your home-kitchen sales')
         AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.link LIKE '/shops/orders%'
         AND NEW.title NOT IN ('Missed pickup', 'Missed delivery', 'Missed appointment')
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
