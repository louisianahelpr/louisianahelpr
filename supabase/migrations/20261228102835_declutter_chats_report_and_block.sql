-- MNO-16 (messages audit 12-27): nobody could report a message or block anyone from a Declutter chat, while the job and
-- shop chats have both. A member pestered before a pickup had to find the other person's profile. Apple asks for report
-- and block wherever members can write to each other (guideline 1.2).
--
-- Three chats, one way in: the order chat, the chat that settles how an item is handed over, and the delivery chat.
--   1. declutter_talk_message(message): the writer, the chat's sides and the words of ONE message. Internal: service_role
--      only. declutter_admin_reported_talk_messages(ids) reads the writer of reported ones for an admin.
--   2. reports.reported_type 'declutter_talk_message' (reported_id = that message). Only a side of the chat reports it,
--      never their own. The report keeps a copy with the chat, which side wrote it and the words, never a name.
--      A trigger of its own, after trg_report_message_party_and_copy, which lets a type it does not know through.
--   3. declutter_block_talk_writer(message): blocks the person who wrote it. It never returns an id. It goes through
--      block_user_and_settle like declutter_block_wanted_poster: when the two share a job it refuses and nothing changes.
--      The order itself goes on; only the chat closes (the chats already refuse a blocked pair).
--   4. The two notices about a report call it "a message".
--
-- A message the seller's manager wrote counts as the seller's: the order chat's sides are accounts, as its view reads them.
-- MONEY: indirectly (block_user_and_settle's job settlement, unchanged). AUTHZ: SECURITY DEFINER; the block is for
-- authenticated and service_role, the rest for service_role only. REPLAY-SAFE: IF EXISTS / OR REPLACE; the two notice
-- functions are patched in place and a second run finds its own text.
-- Proof: src/test/pglite/declutterChatsReportAndBlock.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_talk_message(p_message_id uuid)
RETURNS TABLE (writer uuid, sides uuid[], chat text, writer_side text, body text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN m.sender_side = 'seller' THEN o.seller_id ELSE o.buyer_id END,
         ARRAY[o.buyer_id, o.seller_id], 'order chat'::text, m.sender_side,
         concat_ws(E'\n', NULLIF(m.body, ''), CASE WHEN m.photo_path IS NOT NULL THEN '(with a photo)' END)
    FROM public.declutter_order_talk_messages m
    JOIN public.declutter_order_talks t ON t.id = m.talk_id
    JOIN public.declutter_orders o ON o.id = t.order_id
   WHERE m.id = p_message_id
  UNION ALL
  SELECT m.sender_id, ARRAY[t.buyer_id, t.seller_id], 'pickup chat',
         CASE WHEN m.sender_id = t.seller_id THEN 'seller' ELSE 'buyer' END, m.body
    FROM public.declutter_handover_talk_messages m
    JOIN public.declutter_handover_talks t ON t.id = m.talk_id
   WHERE m.id = p_message_id
  UNION ALL
  SELECT m.sender_id, ARRAY[t.customer_id, t.pickup_contact_id, t.helpr_id], 'delivery chat', m.sender_side, m.body
    FROM public.helpr_task_talk_messages m
    JOIN public.helpr_tasks t ON t.id = m.task_id
   WHERE m.id = p_message_id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_talk_message(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_talk_message(uuid) TO service_role;

-- The reports queue's read: who wrote each reported message. The report's own copy never says, as its reporter reads it.
CREATE OR REPLACE FUNCTION public.declutter_admin_reported_talk_messages(p_ids uuid[])
RETURNS TABLE (reported_id uuid, writer uuid, chat text, writer_side text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- has_role(NULL, ...) is false, so a signed-out caller lands here too.
  IF NOT COALESCE(public.has_role((SELECT auth.uid()), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT i.id, m.writer, m.chat, m.writer_side
      FROM (SELECT DISTINCT unnest(COALESCE(p_ids, ARRAY[]::uuid[])) AS id LIMIT 500) i
      CROSS JOIN LATERAL public.declutter_talk_message(i.id) m;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_reported_talk_messages(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_reported_talk_messages(uuid[]) TO authenticated, service_role;

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_reported_type_check;
ALTER TABLE public.reports ADD CONSTRAINT reports_reported_type_check
  CHECK (reported_type = ANY (ARRAY['job'::text, 'message'::text, 'user'::text, 'support'::text, 'review'::text, 'application'::text, 'declutter_item'::text, 'declutter_wanted'::text, 'declutter_question'::text, 'declutter_answer'::text, 'declutter_review'::text, 'declutter_talk_message'::text, 'shop'::text, 'shop_item'::text, 'shop_talk_message'::text, 'home_listing'::text, 'home_talk_message'::text, 'shop_review'::text, 'shop_custom_request'::text]));

CREATE OR REPLACE FUNCTION public.report_declutter_talk_message_copy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  m record;
BEGIN
  SELECT * INTO m FROM public.declutter_talk_message(NEW.reported_id);
  -- Someone outside the chat (or no reporter at all) reads as not found, a server write included.
  IF NOT FOUND OR NEW.reporter_id IS NULL OR NEW.reporter_id = ANY (m.sides) IS NOT TRUE THEN
    RAISE EXCEPTION 'report_target_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF m.writer IS NOT DISTINCT FROM NEW.reporter_id THEN
    RAISE EXCEPTION 'report_own_content' USING ERRCODE = '42501';
  END IF;
  NEW.reported_content := left('Declutter ' || m.chat || E'\nFrom the ' || m.writer_side || ': ' || COALESCE(m.body, ''), 4000);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.report_declutter_talk_message_copy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_declutter_talk_message_copy() TO service_role;

DROP TRIGGER IF EXISTS trg_reports_declutter_talk_message ON public.reports;
CREATE TRIGGER trg_reports_declutter_talk_message
  BEFORE INSERT ON public.reports
  FOR EACH ROW WHEN (NEW.reported_type = 'declutter_talk_message')
  EXECUTE FUNCTION public.report_declutter_talk_message_copy();

CREATE OR REPLACE FUNCTION public.declutter_block_talk_writer(p_message_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  m record;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- A banned member may still block (block_user_and_settle keeps the block and settles nothing).
  SELECT * INTO m FROM public.declutter_talk_message(p_message_id);
  IF NOT FOUND OR v_uid = ANY (m.sides) IS NOT TRUE OR m.writer IS NULL OR m.writer = v_uid THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_result := public.block_user_and_settle(m.writer, 'Blocked from a Declutter chat');
  IF jsonb_array_length(COALESCE(v_result -> 'settled', '[]'::jsonb)) > 0 THEN
    -- The exception undoes the block and the settlement: the job's own Block shows any fee first.
    RAISE EXCEPTION 'wanted_block_shared_job' USING ERRCODE = 'P0001';
  END IF;
  RETURN 'blocked';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_block_talk_writer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_block_talk_writer(uuid) TO authenticated, service_role;

-- The delivery chat's read says when a block shut the reader out, so its box goes (helpr_task_send_message refuses a pair
-- blocked either way, whoever the message is for). It never says who blocked whom: a refused send already tells as much.
DO $view$
DECLARE
  v_oid oid := to_regprocedure('public.helpr_task_talk_view(uuid)');
  v_def text;
  v_old CONSTANT text := '''side'', v_side,';
BEGIN
  IF v_oid IS NULL THEN
    RAISE WARNING 'declutter chat block: public.helpr_task_talk_view does not exist, skipped';
    RETURN;
  END IF;
  v_def := pg_get_functiondef(v_oid);
  IF position('''blocked'', EXISTS' in v_def) > 0 THEN
    RETURN; -- a replay
  END IF;
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'declutter chat block: the text to change is not in public.helpr_task_talk_view';
  END IF;
  EXECUTE replace(v_def, v_old, v_old || '
    ''blocked'', EXISTS (SELECT 1 FROM unnest(ARRAY[t.helpr_id, t.customer_id, t.pickup_contact_id]) AS other(id)
                        WHERE other.id IS NOT NULL AND other.id <> v_uid AND public.are_users_blocked(v_uid, other.id)),');
END
$view$;

DO $migrate$
DECLARE
  v_fn text;
  v_oid oid;
  v_def text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY['admin_activity_on_report', 'notify_reporter_report_outcome'] LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF v_oid IS NULL THEN
      RAISE WARNING 'declutter chat reports: public.% does not exist, skipped', v_fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(v_oid);
    CONTINUE WHEN position('''declutter_talk_message''' in v_def) > 0; -- a replay
    IF position('WHEN ''shop_talk_message'' THEN ''a message''' in v_def) = 0 THEN
      RAISE EXCEPTION 'declutter chat reports: the words to add to are not in public.%', v_fn;
    END IF;
    EXECUTE replace(v_def, 'WHEN ''shop_talk_message'' THEN ''a message''',
      'WHEN ''shop_talk_message'' THEN ''a message'' WHEN ''declutter_talk_message'' THEN ''a message''');
  END LOOP;
END
$migrate$;
