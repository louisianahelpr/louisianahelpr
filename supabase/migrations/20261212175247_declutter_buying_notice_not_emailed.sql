-- DEC-480 (Declutter deep audit 12-03): Buy now emailed the seller "Someone's buying your item" the moment it was
-- tapped, before any payment. If the buyer paid a minute later the seller had a "buying" email plus "You sold"; if not,
-- a third email ("Buyer did not check out") followed. That notice still goes to the bell and push, but is no longer
-- emailed: the seller's sale email comes when the buyer pays ("Buyer paid", declutter_sold). The buyer's own
-- "Reserved: check out ..." emails are kept.
-- trg_email_declutter_notice is restated from 20261212050000 (its newest definition); the only change is the one title
-- added to the first NOT IN list. email_declutter_notice() is not changed. REPLAY-SAFE: DROP IF EXISTS + CREATE.
-- Proof: src/test/pglite/declutterBuyingNoticeNotEmailed.pglite.mjs (3 replays; MUTANT=noSkip fails).

DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;
CREATE TRIGGER trg_email_declutter_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN ((NEW.type IN ('declutter_offers', 'declutter_sales', 'declutter_pickups', 'declutter_refunds', 'declutter_questions')
        AND NEW.title NOT IN (
          -- their own email already goes (header)
          'Payment received', 'Buyer paid', 'Refund on its way',
          'Delivery pay raised', 'Your raise is coming back', 'Shipping refund on its way',
          -- the payment page said it first (M4)
          'Card saved',
          -- each chat line: the delayed "Unread message" reminder is emailed instead
          'New message about your order', 'New message about a handover', 'New message about a delivery',
          -- an edit to an item someone offered on
          'Listing updated', 'Listing changed',
          -- DEC-480: Buy now was tapped but nothing is paid yet; "Buyer paid" emails the sale (the bell and push stay)
          'Someone''s buying your item')
        AND NEW.title NOT LIKE 'Your payout for %'
        -- trade notices: trg_email_declutter_trade_notice (20261108195151) emails the ones that go, once
        AND NEW.title NOT IN (
          'New trade offer', 'Trade offer declined', 'Trade offer expired', 'Trade offer closed',
          'Trade offer: about 12 hours left', 'Trade accepted: choose a pickup within 48 hours',
          'Trade accepted: pick a pickup time',
          'Trade cancelled', 'Trade ended, no strike',
          'Trade offer withdrawn', 'Trade set: choose a pickup within 48 hours', 'Trade set: pick a pickup time',
          'You cancelled the trade'))
       -- DEC-470: a listing that is held, needs a change or came down, or a paid sale held for a check, is emailed too; no other listing notice is.
       OR (NEW.type = 'declutter_listings'
           AND NEW.title IN ('Your listing is waiting for a check', 'Your listing needs a change', 'Your listing wasn''t approved',
                             'Your listing came down', 'Your listing was taken down',
                             'Your sale is waiting for a check')))
  EXECUTE FUNCTION public.email_declutter_notice();
