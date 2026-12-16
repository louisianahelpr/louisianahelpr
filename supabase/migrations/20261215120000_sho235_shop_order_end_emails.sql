-- SHO-235 (Shops deep audit 12-03, Medium): an order that ended without a charge was never emailed.
-- trg_email_shop_order_notice (newest CREATE TRIGGER: 20261206171832_shops_download_receipt_email.sql) emails the
-- listed titles plus any /shops/orders notice with refund words. 'Order declined' ("the hold on your card is
-- released"), 'Order not answered' and 'Order could not go through' carry no refund words, so a web buyer with no push
-- who got the 'Order sent' email and a hold on their card never learned the order ended. On the shop's side,
-- 'Order dropped', 'Order withdrawn' and 'Order cancelled' (/shops/dashboard) were bell and push only.
-- Now (RESTATED from 20261206171832; only the two CHANGED lists are new): those titles are emailed on their own side's
-- link. The mail goes through email_shop_order_notice -> send_notice_email, which keeps the member's Orders email
-- switch (email_shops_orders), the master switch, the suppression list and the test/seed recipient refusal.
-- MONEY: none (a notice email only). AUTHZ: none new. REPLAY-SAFE: DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- Proof: src/test/pglite/sho235ShopOrderEndEmails.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready')
         AND NEW.link LIKE '/shops/orders%')
     -- CHANGED (SHO-235): the buyer hears by email that the order ended and the hold came off.
     OR (NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')
         AND NEW.link LIKE '/shops/orders%')
     -- CHANGED (SHO-235): the shop hears by email that an order it may be making ended.
     OR (NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled')
         AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.link LIKE '/shops/orders%'
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
