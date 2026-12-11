-- Fix queue 1203, packet Q4-48 review follow-up (DEC-470): "Your sale is waiting for a check" (declutter_listings,
-- 20261209210000_q4_53_declutter_offers_bundles_recheck.sql) tells a seller their paid sale is being checked before
-- they are paid, and it was not among the listing titles that are emailed, so that seller still heard nothing in their
-- inbox. The Listings row says emails come when a listing needs a check. trg_email_declutter_notice is restated from
-- its newest CREATE (20261210150000_notice_switches_match_what_they_send.sql) with that one title added to the
-- declutter_listings list. Every other line of its WHEN is unchanged. email_declutter_notice() is not changed.
--
-- MONEY: none. AUTHZ: no new function, no grant change. REPLAY-SAFE: DROP TRIGGER IF EXISTS + CREATE TRIGGER.
-- Proof: src/test/pglite/noticeSwitchesMatch.pglite.mjs (applied 3x). Guard: src/test/fixQueue1203/q4-48.test.tsx.

-- trg_email_declutter_notice (20261210150000 restated): 'Your sale is waiting for a check' added to the listing titles.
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
          'Listing updated', 'Listing changed')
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
           AND NEW.title IN ('Your listing is waiting for a check', 'Your listing needs a change',
                             'Your listing came down', 'Your listing was taken down',
                             'Your sale is waiting for a check')))
  EXECUTE FUNCTION public.email_declutter_notice();
