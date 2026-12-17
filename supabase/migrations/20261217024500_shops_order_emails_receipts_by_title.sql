-- SHO-493 (Shops deep audit 12-03, lane sho-07 12-16): the owner's email rule (L85) is receipts, refunds and accepted
-- orders. trg_email_shop_order_notice (RESTATED from 20261206171832_shops_download_receipt_email.sql, the newest CREATE
-- TRIGGER) missed two of them and mailed one it should not:
--   * 'Order paid in full' (shop_balance_paid: the buyer's card was charged the rest of a custom order) is a card-charge
--     receipt: now mailed under /shops/orders.
--   * 'New preorder' (shop_mark_order_held: a preorder is accepted at once, a sale for the shop) is mailed like
--     'New order' under /shops/dashboard.
--   * The refund-words branch also mailed the buyer's no-show strike notices ('Missed pickup', 'Missed delivery',
--     'Missed appointment', shops_report_no_show), whose words say "nothing is refunded". They are a strike, not a
--     receipt: now left out by title. Every other title the branch mails today is unchanged.
-- The mail goes through email_shop_order_notice -> send_notice_email (the member's Orders email switch, the master
-- switch, the suppression list, the test/seed recipient refusal).
-- MONEY: none (a notice email only). AUTHZ: none new. REPLAY-SAFE: DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- Proof: src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs (applies this file after 20261206171832).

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
     OR (NEW.link LIKE '/shops/orders%'
         AND NEW.title NOT IN ('Missed pickup', 'Missed delivery', 'Missed appointment')
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
