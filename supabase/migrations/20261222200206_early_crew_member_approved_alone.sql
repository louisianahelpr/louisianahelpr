-- JOB-508 (owner 2026-12-22, docs/OWNER-DECISIONS.md): "A crew member who finishes early is approved on their own after
-- the normal approval time."
--
-- Before: a member who marked their part done waited for the poster's "Confirm work" tap. When the tap never came, their
-- pay waited for the last Helpr on the crew, however long that took.
--
-- Now: 24 hours after a member's own Done (APPROVAL_WINDOW_HOURS in supabase/functions/_shared/escrowTiming.ts), a part
-- the poster neither confirmed nor reported a problem on is approved. The stamp is the one rpc_poster_approve_member
-- writes (group_job_helpers.poster_confirmed_completion_at), so crew_members_due_early_payout pays them on the same day a
-- tap would have, with the same holds. This function moves no money.
--
-- Left alone: a job under a dispute or a revision request, a payment that is not held, a job with a refund on it, a share
-- that was never frozen, and the Helpr whose Done finished the crew (the whole job's own approval covers them).

CREATE OR REPLACE FUNCTION public.crew_member_approval_window()
RETURNS interval
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT interval '24 hours' $function$;

REVOKE ALL ON FUNCTION public.crew_member_approval_window() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crew_member_approval_window() TO authenticated, service_role;

-- The rule's start date. Without one, its first run would also have approved parts on crew jobs posted under the earlier
-- Terms, where only the poster's approval released the pay. It is in this file, before the schedule at the end, so the
-- sweep can never run without it.
--
-- It covers only crew jobs posted at or after the moment this migration was applied. jobs.created_at is the
-- server's own (enforce_jobs_insert_column_lock stamps it, enforce_poster_jobs_money_lock holds it), so a poster cannot
-- move a job across the line. An older crew job keeps what it had: the poster confirms each part, and the whole job's
-- own approval and its 24-hour support step (auto-release-payment) are untouched.

-- The moment, written into the function body once. A replay finds the function and leaves it alone, so the line never
-- moves. To change it on purpose, replace the function by name in a new migration.
DO $do$
BEGIN
  IF to_regprocedure('public.crew_auto_approval_since()') IS NULL THEN
    EXECUTE format($create$
CREATE FUNCTION public.crew_auto_approval_since()
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$ SELECT %L::timestamptz $fn$
$create$, now()::text);
  END IF;
END
$do$;

REVOKE ALL ON FUNCTION public.crew_auto_approval_since() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crew_auto_approval_since() TO authenticated, service_role;

-- The job's posting date is checked in the list AND in the read under the lock.
CREATE OR REPLACE FUNCTION public.approve_early_crew_members()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  rec        record;
  v_job      record;
  v_slot     record;
  v_name     text;
  v_pay_day  text;
  v_approved integer := 0;
BEGIN
  FOR rec IN
    SELECT g.id AS slot_id, g.job_id
      FROM public.group_job_helpers g
      JOIN public.jobs j ON j.id = g.job_id
     WHERE j.is_group_job IS TRUE
       AND j.created_at >= public.crew_auto_approval_since()
       AND j.status = 'in_progress'::job_status
       AND j.payment_status = 'escrow'
       AND g.helper_id IS NOT NULL
       AND g.status = 'accepted'
       AND g.poster_confirmed_completion_at IS NULL
       AND g.helper_completed_at <= now() - public.crew_member_approval_window()
       AND (j.helper_completed_at IS NULL OR g.helper_completed_at < j.helper_completed_at)
       AND g.share_cents IS NOT NULL
       AND g.slot_no IS NOT NULL
     ORDER BY g.helper_completed_at
     LIMIT 500
  LOOP
    BEGIN
      -- Lock order jobs -> roster slot, as rpc_poster_approve_member. Everything is read again under the locks: a problem
      -- reported (or a tap made) since the list was read wins.
      SELECT j.id, j.customer_id, j.title INTO v_job
        FROM public.jobs j
       WHERE j.id = rec.job_id
         AND j.created_at >= public.crew_auto_approval_since()
         AND j.status = 'in_progress'::job_status
         AND j.payment_status = 'escrow'
         AND j.disputed_at IS NULL
         FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM public.disputes d
         WHERE d.job_id = rec.job_id
           AND (d.status = 'open' OR (d.status = 'decided' AND d.execution_status IS DISTINCT FROM 'executed')));
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.payment_refunds r WHERE r.job_id = rec.job_id);

      UPDATE public.group_job_helpers g
         SET poster_confirmed_completion_at = now()
       WHERE g.id = rec.slot_id
         AND g.helper_id IS NOT NULL
         AND g.poster_confirmed_completion_at IS NULL
         AND g.helper_completed_at <= now() - public.crew_member_approval_window()
      RETURNING g.helper_id INTO v_slot;
      CONTINUE WHEN NOT FOUND;
      v_approved := v_approved + 1;

      v_pay_day := to_char((now() + public.crew_member_payout_delay()) AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD');
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (v_slot.helper_id,
              'Your work was approved',
              'Your part of "' || COALESCE(v_job.title, 'the job') || '" was approved on its own after 24 hours. You''ll be paid on '
                || v_pay_day || '.',
              'financial_alerts',
              '/jobs?job=' || rec.job_id::text,
              rec.job_id);

      IF v_job.customer_id IS NOT NULL THEN
        SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
          FROM public.profiles p WHERE p.user_id = v_slot.helper_id;
        v_name := COALESCE(v_name, 'A crew member');
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (v_job.customer_id,
                v_name || '''s part was approved',
                v_name || '''s part of "' || COALESCE(v_job.title, 'your job') || '" was approved on its own after 24 hours. They''re paid on '
                  || v_pay_day || '.',
                'work_status',
                '/posts?job=' || rec.job_id::text,
                rec.job_id);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'approve_early_crew_members', rec.slot_id::text, SQLERRM,
        jsonb_build_object('job_id', rec.job_id));
    END;
  END LOOP;
  RETURN v_approved;
END;
$function$;

REVOKE ALL ON FUNCTION public.approve_early_crew_members() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_early_crew_members() TO service_role;

-- Restated from 20261206175918. The only change: the poster's notice names the approve-by time when the rule covers the
-- job.
CREATE OR REPLACE FUNCTION public.rpc_group_member_mark_done(_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_now timestamptz := now();
  v_remaining int;
  v_filled int;
  v_needed int;
  v_job_complete boolean := false;
  v_title text;
  v_gone uuid[];
  v_left int;
  v_job record;
  v_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_slot := public.group_member_slot(_job_id, v_uid);
  IF v_slot IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.group_job_helpers WHERE id = v_slot FOR UPDATE;

  IF v_row.helper_completed_at IS NOT NULL THEN
    RETURN jsonb_build_object('already_done', true, 'helper_completed_at', v_row.helper_completed_at);
  END IF;

  -- The §3 trigger is AUTHORITATIVE and fires on the UPDATE below. This write
  -- is plain: no pre-flight copy of the gates to drift out of step with it.
  UPDATE public.group_job_helpers
     SET helper_completed_at = v_now
   WHERE id = v_slot
     AND helper_completed_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'part_not_completable' USING ERRCODE = '42501';
  END IF;

  -- THE ROLL-UP. Lock the job row so two members finishing at once cannot both
  -- decide they were last.
  PERFORM 1 FROM public.jobs WHERE id = _job_id FOR UPDATE;

  -- Q1378 money review (2026-10-05): only members who CONFIRMED their spot
  -- count. A member who never confirmed cannot set out, arrive or finish
  -- (rpc_group_member_on_the_way / _mark_arrival refuse them), so counting
  -- them held the crew's completion, and its escrow, until a sweep that never
  -- looked at a started crew removed them.
  SELECT count(*) FILTER (WHERE g.helper_completed_at IS NULL AND g.helper_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE g.helper_confirmed_at IS NOT NULL OR g.helper_completed_at IS NOT NULL)
    INTO v_remaining, v_filled
  FROM public.group_job_helpers g
  WHERE g.job_id = _job_id;

  SELECT COALESCE(j.helpers_needed, 1) INTO v_needed FROM public.jobs j WHERE j.id = _job_id;

  -- Every slot the poster paid for must be BOTH filled and finished. An
  -- under-filled roster does not complete the job on its own: that is a human
  -- decision about the unallocated share, which process-scheduled-payouts
  -- already pages on, and silently completing here would hand it that decision
  -- by default.
  -- CHANGED 2026-09-25 (money review MEDIUM-4, owner being asked): under the
  -- crew_completes_when_hired_done rule an under-filled crew completes once
  -- every HIRED member is done; the unfilled slots' shares are refunded to the
  -- poster by process-scheduled-payouts. With the rule off, every slot the
  -- poster paid for must be filled and finished, as before.
  IF v_remaining = 0
     AND (v_filled >= v_needed
          OR (public.crew_completes_when_hired_done() AND v_filled >= 1)) THEN
    -- Q1378 money review (2026-10-05): the work is done, so a spot still
    -- unconfirmed closes now, exactly as an unanswered spot expires (owner:
    -- no fee), with no strike (their answer-by had not run out). Taking the
    -- row off the roster is what keeps process-scheduled-payouts from paying
    -- it: the payout pays the roster and refunds the rest of the budget.
    --
    -- RACE (lh-money-escrow review of bc9ea3a47): the count above used this
    -- statement's snapshot, and rpc_group_member_confirm locks only the
    -- member's own slot. A member confirming at this instant is invisible to
    -- the count. So the order is: DELETE first (it waits on that member's row
    -- lock and, once their confirm commits, re-checks the row and skips it),
    -- close and tell ONLY the rows it actually removed, then count again with
    -- a fresh snapshot. If anyone is still not done (the member who just
    -- confirmed), nothing here happens: the subtransaction rolls back the
    -- closing and the crew does not complete. The caller's own Done stands.
    BEGIN
      SELECT j.title INTO v_title FROM public.jobs j WHERE j.id = _job_id;
      WITH gone AS (
        DELETE FROM public.group_job_helpers
         WHERE job_id = _job_id
           AND helper_confirmed_at IS NULL
           AND helper_completed_at IS NULL
        RETURNING helper_id
      )
      SELECT array_agg(helper_id) INTO v_gone FROM gone;

      -- trg_sync_job_after_roster_departure already set each removed member's
      -- accepted application to rejected; say why.
      UPDATE public.applications a
         SET status = 'rejected', closed_reason = 'offer_expired'
       WHERE a.job_id = _job_id
         AND a.helper_id = ANY (COALESCE(v_gone, '{}'::uuid[]))
         AND a.status IN ('accepted', 'rejected')
         AND a.closed_reason IS NULL;
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      SELECT m,
             'Your offer closed',
             'The rest of the crew finished "' || COALESCE(v_title, 'the job')
               || '" before you confirmed your spot, so the offer closed. No strike.',
             'expired',
             '/jobs?job=' || _job_id::text,
             _job_id
        FROM unnest(COALESCE(v_gone, '{}'::uuid[])) AS m
       WHERE m IS NOT NULL;

      SELECT count(*) INTO v_left
        FROM public.group_job_helpers g
       WHERE g.job_id = _job_id
         AND g.helper_completed_at IS NULL;
      IF v_left > 0 THEN
        RAISE EXCEPTION 'crew_changed_under_completion' USING ERRCODE = 'LHC01';
      END IF;

      -- An under-filled crew is still 'open' (only the last slot books it):
      -- close its staffing first, so the job reads as booked by the crew that
      -- did the work and the poster's approval sees a live job.
      IF v_filled < v_needed THEN
        UPDATE public.jobs
           SET status = 'accepted'
         WHERE id = _job_id
           AND status = 'open';
      END IF;
      -- The transaction-local flag enforce_helper_completion_gates reads; it
      -- admits THIS write on a group job only and is dropped right after.
      PERFORM set_config('app.group_rollup_rpc', '1', true);
      UPDATE public.jobs
         SET helper_completed_at = v_now
       WHERE id = _job_id
         AND helper_completed_at IS NULL
         AND status IN ('accepted', 'in_progress', 'revision_requested');
      PERFORM set_config('app.group_rollup_rpc', '0', true);
      v_job_complete := true;
    EXCEPTION WHEN SQLSTATE 'LHC01' THEN
      -- Someone confirmed while the roll-up ran: they now count, and the crew
      -- completes on their Done. Nothing above this block is undone.
      PERFORM set_config('app.group_rollup_rpc', '0', true);
      v_job_complete := false;
    END;
  END IF;

  -- CHANGED 20261206175918 (JOB-497): the poster hears it, by name. The part that finishes the crew sends ONE notice
  -- that says so, with the approve-by time the single job's notice gives (helper_completed_at + 24 hours, Louisiana
  -- time). A job that still carries a lead in jobs.helper_id already hears the roll-up from
  -- notify_poster_on_status_change, so it gets the member notice only.
  SELECT j.title, j.customer_id, j.helper_id, j.helper_completed_at, j.created_at INTO v_job FROM public.jobs j WHERE j.id = _job_id;
  IF v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'A crew member');
    IF v_job_complete AND v_job.helper_id IS NULL AND v_job.helper_completed_at IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        'Your crew finished',
        'Your crew finished "' || COALESCE(v_job.title, 'your job') || '". Next: check the work and approve by '
          || to_char((v_job.helper_completed_at + interval '24 hours') AT TIME ZONE 'America/Chicago',
                     'Dy, Mon FMDD "at" FMHH12:MI AM')
          || '. If you don''t, our team reviews it and tells you what happens next.',
        'work_status',
        '/posts?job=' || _job_id::text,
        _job_id
      );
    ELSE
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        v_name || ' finished their part',
        -- JOB-508: the approve-by time, when this part is approved on its own after it. CHANGED 20261222200206: only on a
        -- crew job posted since that rule began; an older one waits for the poster's own tap, so no time is promised.
        v_name || ' finished their part of "' || COALESCE(v_job.title, 'your job') || '". Next: confirm their work'
          || CASE WHEN v_row.share_cents IS NOT NULL AND v_row.slot_no IS NOT NULL
                    AND v_job.created_at >= public.crew_auto_approval_since() THEN
               ' by ' || to_char((v_now + public.crew_member_approval_window()) AT TIME ZONE 'America/Chicago',
                                 'Dy, Mon FMDD "at" FMHH12:MI AM')
                 || '. If you don''t, it''s approved on its own. If something is wrong, report a problem before then.'
             ELSE '.' END,
        'work_status',
        '/posts?job=' || _job_id::text,
        _job_id
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'already_done', false,
    'helper_completed_at', v_now,
    'crew_remaining', v_remaining,
    'job_complete', v_job_complete
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_group_member_mark_done(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_group_member_mark_done(uuid) TO authenticated, service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('approve-early-crew-members', interval '45 minutes',
            'JOB-508: every 15 minutes, approves a crew member who finished early once 24 hours pass with no tap and no problem reported.',
            'exempt',
            'Most runs approve nobody (no part is past its 24 hours): a run that changes nothing is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('approve-early-crew-members', '10-59/15 * * * *',
                          $c$SELECT public.cron_record_work('approve-early-crew-members', to_jsonb(public.approve_early_crew_members()));$c$);
  END IF;
END
$do$;
