-- JOB VISITS OPEN MESSAGING (owner 2026-12-09: "When accepted ... messaging between the two opens for that job").
--
-- A Helpr whose visit to see a job the poster ACCEPTED (20261209235000_job_visits.sql) may message the poster about
-- that job, and the poster may message them, while the job is open. Before this the gates admitted the poster, the
-- hired or pending-offer Helpr, the crew, and an applicant the poster messaged first; a visiting Helpr is none of
-- those (they may not have applied), so neither could write.
--
--   1. can_message_in_job (the SENDER gate) restated from its newest text (20260925230845), verbatim except branch 5,
--      marked CHANGED 20261209235001: the Helpr with an accepted visit on the open job.
--   2. can_send_message_to_in_job (the RECEIVER gate) restated from its newest text (20261004001242), verbatim except
--      the line marked CHANGED 20261209235001: the poster may write to that Helpr. A Helpr writing to the poster
--      already passes through "the poster: reachable by anyone who may post in the job".
--   3. job_visit_chat_open(job): the client's read (src/lib/jobVisitChat.ts), so a visiting Helpr's composer is not
--      held behind the poster-first lock (ChatView). It answers only for the caller.
--
-- Unchanged: the 24-hour lockout after completion, is_off_job, blocks, the ban gate, the send rate cap. A visit that
-- is cancelled, declined or closed (the job hired, cancelled, expired) closes the door again.
-- AUTHZ change: needs the lh-authz-rls review (see the lane report). REPLAY-SAFE: skipped (NOTICE) when any object the
-- bodies read is absent; CREATE OR REPLACE; grants restated as live. Proof: src/test/jobVisits1209/jobVisits.pglite.mjs.

DO $jobvisitmsg$
BEGIN
  IF to_regclass('public.jobs') IS NULL
     OR to_regclass('public.messages') IS NULL
     OR to_regclass('public.group_job_helpers') IS NULL
     OR to_regclass('public.applications') IS NULL
     OR to_regclass('public.job_visits') IS NULL
     OR to_regprocedure('public.job_messaging_closes_at(uuid)') IS NULL
     OR to_regprocedure('public.is_off_job(uuid,uuid)') IS NULL
     OR to_regprocedure('public.is_caller_banned()') IS NULL
     OR to_regprocedure('public.are_users_blocked(uuid,uuid)') IS NULL THEN
    RAISE NOTICE 'job_visits_open_messaging: messaging gate prerequisites missing, gates left as is';
    RETURN;
  END IF;

  EXECUTE $fn$
CREATE OR REPLACE FUNCTION public.can_message_in_job(_job_id uuid, _sender uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    -- 0. Lockout: 24h after completion nobody on the job may post a new
    --    message. COALESCE(..., true): a job that is not completed has no
    --    closing time and stays open.
    COALESCE(public.job_messaging_closes_at(_job_id) > now(), true)
    AND (
      -- 1. The poster of the job.
      EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = _job_id AND j.customer_id = _sender
      )
      -- 2. The helper this job is assigned to, or offered to while the offer
      --    is still PENDING. A declined or expired offer does not clear
      --    offered_to_helper_id, and an accepted one whose Helpr later
      --    cancelled keeps it with status 'accepted' but helper_id NULL, so
      --    the column alone admitted former offerees for good (Q420(a)).
      --    NULL-safe: `= _sender` is never true when the column is NULL.
      OR EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = _job_id
          AND (j.helper_id = _sender
               OR (j.offered_to_helper_id = _sender AND j.direct_offer_status = 'pending'))
      )
      -- 3. A member of this job's group roster (the whole crew: a group job's
      --    helper_id is NULL). Removal deletes the row.
      OR EXISTS (
        SELECT 1 FROM public.group_job_helpers g
        WHERE g.job_id = _job_id AND g.helper_id = _sender
      )
      -- 4. The poster messaged THIS sender first, AND the sender still holds a
      --    live application on the job (Q705). A rejected applicant, or a crew
      --    member removed from the roster (application -> rejected), no longer
      --    passes.
      OR (
        EXISTS (
          SELECT 1
          FROM public.messages m
          JOIN public.jobs j ON j.id = m.job_id
          WHERE m.job_id = _job_id
            AND m.sender_id = j.customer_id
            AND m.receiver_id = _sender
        )
        AND EXISTS (
          SELECT 1 FROM public.applications a
          WHERE a.job_id = _job_id
            AND a.helper_id = _sender
            AND a.status IN ('pending', 'accepted')
        )
      )
      -- 5. CHANGED 20261209235001 (owner 12-09, job visits): the Helpr whose visit to see the job the poster
      --    ACCEPTED, while the job is open. A requested, suggested, declined, cancelled or closed visit never counts.
      OR EXISTS (
        SELECT 1
        FROM public.job_visits v
        JOIN public.jobs j ON j.id = v.job_id
        WHERE v.job_id = _job_id
          AND v.helper_id = _sender
          AND v.status = 'accepted'
          AND j.status = 'open'
      )
    );
$function$
$fn$;

  REVOKE ALL ON FUNCTION public.can_message_in_job(uuid, uuid) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.can_message_in_job(uuid, uuid) TO service_role;

  EXECUTE $fn$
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
     -- enforce_message_rate: the same source, window and cap (count >= 30 in
     -- the last hour refuses the next send), counting only the caller's OWN
     -- messages: a platform notice sent in their name is not theirs (Q1169).
     AND (SELECT count(*) FROM public.messages m
           WHERE m.sender_id = auth.uid()
             AND NOT m.is_system
             AND m.created_at > now() - interval '1 hour') < 30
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
$function$
$fn$;

  REVOKE ALL ON FUNCTION public.can_send_message_to_in_job(uuid, uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION public.can_send_message_to_in_job(uuid, uuid) TO authenticated, service_role;
END
$jobvisitmsg$;

-- The client's read: the caller has an accepted visit on this open job (so the Helpr may write first).
CREATE OR REPLACE FUNCTION public.job_visit_chat_open(p_job_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.job_visits v
    JOIN public.jobs j ON j.id = v.job_id
    WHERE v.job_id = p_job_id
      AND v.helper_id = auth.uid()
      AND v.status = 'accepted'
      AND j.status = 'open'
  )
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_chat_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_visit_chat_open(uuid) TO authenticated, service_role;
