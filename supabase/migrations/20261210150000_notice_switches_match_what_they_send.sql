-- Fix queue 1203, packet Q4-48: two notice switches did not match what they send.
--
-- 1. DEC-470 (Declutter deep audit 12-03): "Your listing is waiting for a check", "Your listing needs a change",
--    "Your listing came down" and "Your listing was taken down" (declutter_listings) reached a seller only through the
--    bell or a push, and push_tokens had 0 rows on prod (Q2843), so a seller with a held listing never heard. The
--    email_declutter_listings column already exists (DEFAULT true) and send-notification-email already reads it for
--    this type (_shared/notificationTypes.ts). trg_email_declutter_notice (restated from its newest CREATE,
--    20261206145639_declutter_question_emails.sql) now also fires for those four declutter_listings titles, and only
--    those: the other listing notices (live, renews, price tips, haul-away) stay in the app. Every other line of its
--    WHEN is unchanged. email_declutter_notice() is not changed: a listing notice is emailed with its own words, which
--    are about the seller's own listing (its title and the check's reason). The Questions half of DEC-470 already
--    shipped in 20261206145639.
--
-- 2. FTU-0488 (first-time user audit 12-03): notification_type_pref_map routed 'info' and 'success' to work_status
--    ("Helpr's progress"). Those rows on prod are "Helpr support replied", application results and "Payout account
--    verified", none of them about a Helpr's work, so a poster who turned off "Helpr's progress" lost support replies.
--    They now follow system_alerts ("Account and safety alerts"), as 'warning' already does. Email follows the same
--    route (_shared/notificationTypes.ts: info/success -> email_system_alerts). Written as an upsert so the registry
--    guard (src/test/notificationTypeRegistries.test.ts, last seed row wins) reads the new column.
--
-- MONEY: none. AUTHZ: no new function, no grant change. REPLAY-SAFE: DROP TRIGGER IF EXISTS + CREATE TRIGGER; the
-- upsert sets the same values on every run.
-- Proof: src/test/pglite/noticeSwitchesMatch.pglite.mjs (applied 3x). Guard: src/test/fixQueue1203/q4-48.test.tsx.

INSERT INTO public.notification_type_pref_map (type, pref_column, description) VALUES
  ('info',    'system_alerts', 'Severity label (legacy): support replies, application results, account notices. Matches send-notification-email TYPE_MAP (FTU-0488).'),
  ('success', 'system_alerts', 'Severity label (legacy): payout account verified, ID results, account notices. Matches send-notification-email TYPE_MAP (FTU-0488).')
ON CONFLICT (type) DO UPDATE SET pref_column = EXCLUDED.pref_column, description = EXCLUDED.description;

-- trg_email_declutter_notice (20261206145639 restated): the four held / needs-a-change / came-down listing titles added.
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
       -- DEC-470: a listing that is held, needs a change or came down is emailed too; no other listing notice is.
       OR (NEW.type = 'declutter_listings'
           AND NEW.title IN ('Your listing is waiting for a check', 'Your listing needs a change',
                             'Your listing came down', 'Your listing was taken down')))
  EXECUTE FUNCTION public.email_declutter_notice();
