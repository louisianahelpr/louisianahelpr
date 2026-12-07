-- SHO-475 (fix queue 12-03, packet Q1-27): a paid download's receipt email was never sent.
-- trg_email_shop_download_ready (20261108185110) fires only WHEN NEW.type = 'payment'. shop_order_captured (newest
-- 20261204084657) writes "Your download is ready" through declutter_notify with link '/shops/orders', and
-- declutter_notice_type (20261108201153, newest 20261206124327) files every /shops link as 'shops_orders' before the
-- row is stored, so the saved type is never 'payment' and the trigger never fired. trg_email_shop_order_notice did not
-- catch it either: the title was not in its list and the message has no refund words.
-- Now: the dead trigger is dropped, and trg_email_shop_order_notice (RESTATED from 20261112073633_shops_audit_highs.sql,
-- the newest CREATE TRIGGER) lists 'Your download is ready' with the other buyer notices under /shops/orders. Only that
-- title is new. The mail goes through email_shop_order_notice -> send_notice_email (the member's Orders email switch,
-- the master switch, the suppression list, and the test/seed recipient refusal in send-notification-email).
-- MONEY: none (a notice email only). AUTHZ: none new. REPLAY-SAFE: DROP TRIGGER IF EXISTS before each CREATE TRIGGER.
-- Proof: src/test/pglite/shopsDownloadReceiptEmail.pglite.mjs (real declutter_notify -> declutter_notice_type chain,
-- applied 3x; NEW_MIGRATION=skip is red). Guard: src/test/fixQueue1203/q1-27.test.ts.

DROP TRIGGER IF EXISTS trg_email_shop_download_ready ON public.notifications;

DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready')
         AND NEW.link LIKE '/shops/orders%')
     OR (NEW.link LIKE '/shops/orders%'
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
