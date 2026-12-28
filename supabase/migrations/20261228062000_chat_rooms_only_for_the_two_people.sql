-- SEQ-11 (security audit 12-27): the "online" and "typing" rooms of a chat were public Realtime channels. Anyone with the
-- site's public key and the room's name (the job and the two member ids) could watch who was there and fake "typing".
-- useChatPresence now opens them as PRIVATE channels, which Realtime checks against these policies: SELECT to join and
-- read, INSERT to announce and send. Nobody signed out passes (the policies are for authenticated only).
--
-- Rooms (src/pages/messages/chatRoomName.ts):
--   presence-chat-<job>-<member>-<member>   the two ids in order; only those two members
--   presence-chat-team:<member>             that member's thread with the Louisiana Helpr team; the member and admins
DROP POLICY IF EXISTS "Chat rooms: the two people read" ON realtime.messages;
CREATE POLICY "Chat rooms: the two people read" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.messages.extension IN ('presence', 'broadcast')
    AND CASE
      WHEN realtime.topic() ~ '^presence-chat-[0-9a-f-]{36}-[0-9a-f-]{36}-[0-9a-f-]{36}$' THEN
        substr(realtime.topic(), 52, 36) COLLATE "C" < substr(realtime.topic(), 89, 36) COLLATE "C"
        AND (SELECT auth.uid())::text IN (substr(realtime.topic(), 52, 36), substr(realtime.topic(), 89, 36))
      WHEN realtime.topic() ~ '^presence-chat-team:[0-9a-f-]{36}$' THEN
        (SELECT auth.uid())::text = substr(realtime.topic(), 20, 36)
        OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
      ELSE false
    END
  );

DROP POLICY IF EXISTS "Chat rooms: the two people send" ON realtime.messages;
CREATE POLICY "Chat rooms: the two people send" ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    realtime.messages.extension IN ('presence', 'broadcast')
    AND CASE
      WHEN realtime.topic() ~ '^presence-chat-[0-9a-f-]{36}-[0-9a-f-]{36}-[0-9a-f-]{36}$' THEN
        substr(realtime.topic(), 52, 36) COLLATE "C" < substr(realtime.topic(), 89, 36) COLLATE "C"
        AND (SELECT auth.uid())::text IN (substr(realtime.topic(), 52, 36), substr(realtime.topic(), 89, 36))
      WHEN realtime.topic() ~ '^presence-chat-team:[0-9a-f-]{36}$' THEN
        (SELECT auth.uid())::text = substr(realtime.topic(), 20, 36)
        OR public.has_role((SELECT auth.uid()), 'admin'::public.app_role)
      ELSE false
    END
  );

-- The older policy let an admin join any topic at all. Unchanged for every other room; not for two members' chat.
ALTER POLICY "Users can subscribe to own channels" ON realtime.messages
USING (
  (realtime.topic() ~ ('^(notifications|messages):'::text || ((SELECT auth.uid()))::text))
  OR (public.has_role((SELECT auth.uid()), 'admin'::public.app_role) AND realtime.topic() !~ '^presence-chat-')
  OR EXISTS (
    SELECT 1 FROM public.jobs
     WHERE ((realtime.topic() ~ ('^jobs:'::text || (jobs.id)::text))
         OR (realtime.topic() ~ ('^job_tracking:'::text || (jobs.id)::text))
         OR (realtime.topic() ~ ('^job_checkins:'::text || (jobs.id)::text)))
       AND ((jobs.customer_id = (SELECT auth.uid())) OR (jobs.helper_id = (SELECT auth.uid())))
  )
);
