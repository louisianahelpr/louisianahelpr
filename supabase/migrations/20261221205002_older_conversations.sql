-- FTU-0475: the inbox read only the newest 200 messages, so a thread whose last message was older than that was in no
-- list and no search. This returns the NEWEST shown message of each thread (job + other person; one Team thread per
-- member), for threads whose last shown message is at or before p_before, newest first. The inbox asks for it with the
-- oldest message it already holds.
-- SECURITY INVOKER: messages row security decides what the caller can read; the hide rules are the inbox's own
-- (src/lib/unreadConversations.ts inboxShowsRow: no system rows, no hidden rows except the sender's own).
CREATE INDEX IF NOT EXISTS idx_messages_sender_created ON public.messages (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_receiver_created ON public.messages (receiver_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.get_older_conversations(p_before timestamptz, p_limit integer DEFAULT 50)
RETURNS SETOF public.messages
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $function$
  WITH mine AS (
    SELECT m.id, m.created_at,
           CASE WHEN m.team_thread_user_id IS NOT NULL THEN 'team:' || m.team_thread_user_id::text
                ELSE coalesce(m.job_id::text, '') || '_' || coalesce(
                  (CASE WHEN m.sender_id = (SELECT auth.uid()) THEN m.receiver_id ELSE m.sender_id END)::text, 'deleted-account')
           END AS thread
      FROM public.messages m
     WHERE (m.sender_id = (SELECT auth.uid()) OR m.receiver_id = (SELECT auth.uid()))
       AND m.is_system IS NOT TRUE
       AND (m.flagged_hidden IS NOT TRUE OR m.sender_id = (SELECT auth.uid()))
  ), newest AS (
    SELECT DISTINCT ON (thread) id, created_at FROM mine ORDER BY thread, created_at DESC, id DESC
  )
  SELECT m.*
    FROM newest n
    JOIN public.messages m ON m.id = n.id
   WHERE n.created_at <= p_before
   ORDER BY n.created_at DESC, n.id DESC
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 1000);
$function$;

REVOKE ALL ON FUNCTION public.get_older_conversations(timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_older_conversations(timestamptz, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
