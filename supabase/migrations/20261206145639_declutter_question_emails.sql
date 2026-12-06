-- FTU-0561 (fix queue 1203, Q1-10): Declutter questions and the seller's answers were never emailed.
--
-- trg_email_declutter_notice emailed only declutter_offers / _sales / _pickups / _refunds notices, and
-- declutter_question_notice (20261030170443) writes 'New question' (to the seller) and 'The seller answered' (to the
-- asker) as declutter_questions, which no email path reads. A seller who listed on the web with no push never learned a
-- buyer asked something, and the buyer never heard the answer. The Notifications screen showed a dash for the
-- Questions row's Email column, saying so.
--
-- Now:
--   1. trg_email_declutter_notice (restated from its newest CREATE, 20261110205345_push_titles_fit_lock_screen.sql)
--      also fires for declutter_questions. Every other line of its WHEN is unchanged.
--   2. email_declutter_notice() (restated from 20261108202546) words a question email WITHOUT the asker's or the
--      seller's own text, which stays in the app: "{First L.} asked a question about "X"" to the seller and "The
--      seller answered your question about "X"" to the asker. One email per item page per person every 15 minutes: a
--      second question notice on the same item for the same person inside 15 minutes of the last is not emailed (it
--      is still in the bell and pushed). Any other declutter_questions title is not emailed, so a future notice can
--      never carry a member's words into an email by accident. Every other kind is emailed exactly as before.
--   send-notification-email already reads email_declutter_questions for this type (_shared/notificationTypes.ts,
--   DEFAULT true since 20261030170443, copied from email_declutter_offers for anyone who had turned that off) and the
--   Email master, and refuses a test or seed recipient. The order-chat lines ('New message about ...') stay excluded:
--   the 15-minute 'Unread message' reminder emails them.
--
-- MONEY: none. AUTHZ: no new member-callable function; email_declutter_notice() stays a trigger function with EXECUTE
-- revoked from PUBLIC, anon, authenticated. REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/declutterQuestionEmails.pglite.mjs (applied 3x). Guard: src/test/fixQueue1203/q1-10.test.tsx.

CREATE OR REPLACE FUNCTION public.email_declutter_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item_id uuid;
  v_title text;
  v_name text;
  v_message text;
BEGIN
  -- A test account is never emailed (send-notification-email refuses it too; this saves the call).
  IF NEW.user_id IS NULL OR public.is_test_member(NEW.user_id) THEN
    RETURN NULL;
  END IF;
  -- FTU-0561: a question or an answer. The email names the item, never the words asked or answered.
  IF NEW.type = 'declutter_questions' THEN
    IF NEW.title NOT IN ('New question', 'The seller answered') THEN
      RETURN NULL;
    END IF;
    -- At most one question email per item page per person every 15 minutes.
    IF EXISTS (SELECT 1 FROM public.notifications n
                WHERE n.user_id = NEW.user_id AND n.type = 'declutter_questions'
                  AND n.link IS NOT DISTINCT FROM NEW.link AND n.id <> NEW.id
                  AND n.created_at > NEW.created_at - interval '15 minutes') THEN
      RETURN NULL;
    END IF;
    v_item_id := (substring(COALESCE(NEW.link, '') FROM
      '^/declutter/item/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'))::uuid;
    SELECT left(COALESCE(NULLIF(btrim(i.title), ''), 'your item'), 80) INTO v_title
      FROM public.declutter_items i WHERE i.id = v_item_id;
    v_title := COALESCE(v_title, 'your item');
    IF NEW.title = 'New question' THEN
      -- The asker: the question written in this same transaction (declutter_question_notice runs on its insert).
      SELECT public.member_display_name(p.full_name, 'Someone') INTO v_name
        FROM public.declutter_questions q
        LEFT JOIN public.profiles p ON p.user_id = q.asker_id
       WHERE q.item_id = v_item_id AND q.created_at = now()
       ORDER BY q.id LIMIT 1;
      v_message := format('%s asked a question about "%s"', COALESCE(v_name, 'Someone'), v_title);
    ELSE
      v_message := format('The seller answered your question about "%s"', v_title);
    END IF;
    PERFORM public.send_notice_email(NEW.user_id, NEW.title, v_message, NEW.type, NEW.link, NULL);
    RETURN NULL;
  END IF;
  PERFORM public.send_notice_email(NEW.user_id, NEW.title, NEW.message, NEW.type, NEW.link, NULL);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.email_declutter_notice() FROM PUBLIC, anon, authenticated;

-- trg_email_declutter_notice (20261110205345 restated): declutter_questions added to the kinds. Nothing else changed.
DROP TRIGGER IF EXISTS trg_email_declutter_notice ON public.notifications;
CREATE TRIGGER trg_email_declutter_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type IN ('declutter_offers', 'declutter_sales', 'declutter_pickups', 'declutter_refunds', 'declutter_questions')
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
  EXECUTE FUNCTION public.email_declutter_notice();
