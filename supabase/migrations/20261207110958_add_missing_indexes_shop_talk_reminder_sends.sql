-- Daily perf advisor 2026-12-07: shop_talk_reminder_sends has two FKs without covering indexes.
-- FK on message_id: used by ON DELETE CASCADE from shop_talk_messages; no leading-column index exists.
-- FK on talk_id: used by ON DELETE CASCADE from shop_talks; existing day_idx (user_id, talk_id, sent_at)
-- does not cover a leading-talk_id scan.
-- REPLAY-SAFE: CREATE INDEX IF NOT EXISTS.

CREATE INDEX IF NOT EXISTS shop_talk_reminder_sends_message_id_idx
  ON public.shop_talk_reminder_sends (message_id);

CREATE INDEX IF NOT EXISTS shop_talk_reminder_sends_talk_id_idx
  ON public.shop_talk_reminder_sends (talk_id);
