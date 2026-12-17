-- JOB-561 (audit 1216): the 30-messages-an-hour cap counted a sender's messages across EVERY chat and raised a
-- 'message_flooding' fraud flag at 29. A poster who messaged 10 applicants three times each was blocked for up to an
-- hour and landed in admin fraud flags. Now:
--   * 30 an hour in one conversation (sender, receiver, job), 120 an hour overall;
--   * 'message_flooding' is raised only at the overall cap.
-- BOTH copies change together (the trigger and the messages INSERT policy's receiver gate), or RLS would refuse at 30:
--   1. enforce_message_rate restated from 20261004001242 plus the lines marked CHANGED 20261217110750. The refusal text
--      is unchanged, so the client's RATE_LIMIT_RAISE (src/lib/messageSendRefusal.ts) still classifies it.
--   2. can_send_message_to_in_job restated from 20261209235001 verbatim except the rate clause (CHANGED 20261217110750).
-- MONEY: none. AUTHZ: the receiver gate's party rules are unchanged; only the rate clause moves (grants restated as
-- live). REPLAY-SAFE: CREATE OR REPLACE of the same signatures.
-- Proof: src/test/pglite/messageRatePerConversation.pglite.mjs (RED without, GREEN with).

CREATE OR REPLACE FUNCTION public.enforce_message_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  msg_count   integer;
  conv_count  integer;
  -- CHANGED 20261217110750 (JOB-561): a cap per conversation and a higher overall cap; the fraud flag reads the latter.
  v_conv_cap  constant integer := 30;
  v_cap       constant integer := 120;
BEGIN
  -- Q1169: a platform notice is not its sender's message. Its only writer is
  -- insert_job_status_system_message, an AFTER UPDATE OF status trigger on
  -- jobs, so it always reaches here from inside another trigger. A client
  -- cannot write is_system (no column grant), and a person's own insert, direct
  -- or through an RPC, arrives at depth 1: both halves are required.
  IF NEW.is_system AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE receiver_id IS NOT DISTINCT FROM NEW.receiver_id AND job_id IS NOT DISTINCT FROM NEW.job_id)
    INTO msg_count, conv_count
  FROM public.messages
  WHERE sender_id = NEW.sender_id
    AND NOT is_system
    AND created_at > now() - interval '1 hour';

  IF msg_count >= v_cap OR conv_count >= v_conv_cap THEN
    RAISE EXCEPTION 'You are sending messages too quickly. Please slow down.';
  END IF;

  IF msg_count + 1 >= v_cap THEN
    BEGIN
      INSERT INTO public.fraud_flags (user_id, flag_type, details)
      SELECT NEW.sender_id, 'message_flooding',
             format('User sent %s messages in 1 hour, reaching the flood threshold.', v_cap)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.fraud_flags f
        WHERE f.user_id = NEW.sender_id
          AND f.flag_type = 'message_flooding'
          AND f.resolved = false
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'enforce_message_rate: fraud flag failed for %: %',
        NEW.sender_id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_message_rate() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_send_message_to_in_job(_job_id uuid, _receiver uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- The caller is auth.uid(), never a parameter. Only a caller who may post in
  -- this job, is not blocked with _receiver and is under the send rate cap
  -- learns anything about its parties; everyone else gets false.
  SELECT auth.uid() IS NOT NULL
     AND NOT public.is_caller_banned()
     AND public.can_message_in_job(_job_id, auth.uid())
     -- Owner decision 2026-09-25 (Q407 addendum 14): once someone is off the
     -- job (rejected applicant, removed crew member, declined or expired
     -- offeree) nobody may start a new message TO them on it either.
     AND NOT public.is_off_job(_job_id, _receiver)
     -- trg_enforce_block_on_message_insert: the same function, either direction.
     AND NOT public.are_users_blocked(auth.uid(), _receiver)
     -- enforce_message_rate: the same source, window and caps, counting only the caller's OWN messages (a platform
     -- notice sent in their name is not theirs, Q1169). CHANGED 20261217110750 (JOB-561): 30 an hour IN THIS
     -- CONVERSATION (caller, receiver, job) and 120 an hour overall; it was 30 across every chat.
     AND (SELECT count(*) FROM public.messages m
           WHERE m.sender_id = auth.uid()
             AND m.receiver_id IS NOT DISTINCT FROM _receiver
             AND m.job_id IS NOT DISTINCT FROM _job_id
             AND NOT m.is_system
             AND m.created_at > now() - interval '1 hour') < 30
     AND (SELECT count(*) FROM public.messages m
           WHERE m.sender_id = auth.uid()
             AND NOT m.is_system
             AND m.created_at > now() - interval '1 hour') < 120
     AND (
       -- The poster: reachable by anyone who may post in the job, including an
       -- applicant the poster messaged or the offered Helpr (NULL-safe for an
       -- ownerless job).
       EXISTS (
         SELECT 1 FROM public.jobs j
         WHERE j.id = _job_id AND j.customer_id = _receiver
       )
       -- The HIRED Helpr or a roster member: reachable only by a caller who is
       -- itself the poster, the hired Helpr or on the roster. Never by a caller
       -- who is merely a messaged applicant or the offered Helpr.
       OR (
         (
           EXISTS (
             SELECT 1 FROM public.jobs j
             WHERE j.id = _job_id AND j.helper_id = _receiver
           )
           OR EXISTS (
             SELECT 1 FROM public.group_job_helpers g
             WHERE g.job_id = _job_id AND g.helper_id = _receiver
           )
         )
         AND (
           EXISTS (
             SELECT 1 FROM public.jobs j
             WHERE j.id = _job_id
               AND (j.customer_id = auth.uid() OR j.helper_id = auth.uid())
           )
           OR EXISTS (
             SELECT 1 FROM public.group_job_helpers g
             WHERE g.job_id = _job_id AND g.helper_id = auth.uid()
           )
         )
       )
       -- The OFFERED Helpr or an applicant, and ONLY when the caller is the
       -- job's poster (owner decisions 2026-09-14). An ownerless job
       -- (customer_id NULL) matches nobody here.
       OR (
         EXISTS (
           SELECT 1 FROM public.jobs j
           WHERE j.id = _job_id AND j.customer_id = auth.uid()
         )
         AND (
           EXISTS (
             SELECT 1 FROM public.jobs j
             WHERE j.id = _job_id AND j.offered_to_helper_id = _receiver
           )
           OR EXISTS (
             SELECT 1 FROM public.applications a
             WHERE a.job_id = _job_id AND a.helper_id = _receiver
           )
         )
       )
       -- CHANGED 20261209235001 (owner 12-09, job visits): the Helpr whose visit the poster accepted, while the
       -- job is open (the sender side's branch 5), and again ONLY when the caller is the job's poster.
       OR (
         EXISTS (
           SELECT 1 FROM public.jobs j
           WHERE j.id = _job_id AND j.customer_id = auth.uid()
         )
         AND EXISTS (
           SELECT 1
           FROM public.job_visits v
           JOIN public.jobs j ON j.id = v.job_id
           WHERE v.job_id = _job_id
               AND v.helper_id = _receiver
               AND v.status = 'accepted'
               AND j.status = 'open'
         )
       )
     );
$function$;

REVOKE ALL ON FUNCTION public.can_send_message_to_in_job(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_send_message_to_in_job(uuid, uuid) TO authenticated, service_role;
