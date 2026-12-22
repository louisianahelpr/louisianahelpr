-- JOB-414 (Jobs deep audit 12-03): the block sheet promised "Blocking Dana also cancels 1 job. You will pay about $45"
-- for a job whose work had started, which block_user_and_settle leaves alone for an admin; it never mentioned a crew
-- spot at all; and blocking a Helpr who had only been picked (never accepted) cancelled the poster's whole job.
--
-- 1. block_user_and_settle, restated from 20261221202008 (JOB-415, a Helpr's block before the start reopens the job): a picked Helpr who never accepted has the offer closed and the
--    job reopened (action 'offer_closed'), with no fee and no strike. Every settled entry now says its action
--    ('cancelled', 'reopened', 'offer_closed', 'admin_review', 'member_left'), whether the caller is the poster, and whether it is
--    a strike. No amount, percent or strike rule changed.
-- 2. block_quote(p_blocked): what the block WOULD do, from the settle itself. It runs block_user_and_settle in a
--    subtransaction and rolls every write of it back, so the sheet can never quote a rule the settle does not follow.
-- Replay-safe: CREATE OR REPLACE and grants only.

CREATE OR REPLACE FUNCTION public.block_user_and_settle(p_blocked uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_job record;
  v_hours numeric;
  v_percent int;
  v_fee numeric;
  v_committed boolean;
  v_updated int;
  v_settled jsonb := '[]'::jsonb;
  v_ladder_present boolean;
  v_closed_apps int;
  v_closed_offers int;
  v_crew record;
  v_starts timestamptz;
  v_basis bigint;
  v_member_fee numeric;
  v_remaining int;
  v_prior int;
  v_new_block boolean;
  v_hire_ix int;
  v_helpr_blocks boolean;
  v_id_outstanding boolean;
  v_payee_frozen boolean;
  v_crew_strike boolean;
  v_released date[];
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_blocked IS NULL OR p_blocked = v_user THEN
    RAISE EXCEPTION 'invalid_target';
  END IF;

  -- The block itself first: whatever happens to the jobs below, the person
  -- asking to be left alone is left alone.
  INSERT INTO public.user_blocks (blocker_id, blocked_id, reason)
  VALUES (v_user, p_blocked, NULLIF(btrim(COALESCE(p_reason, '')), ''))
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
  -- A repeat call (the block already existed) must not re-alert admins below.
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  v_new_block := v_updated > 0;

  -- ADDED 2026-09-23 (Q301): a banned caller keeps the block and settles
  -- nothing. The settle step's jobs UPDATE is refused by enforce_ban_gate,
  -- and because this is one transaction that refusal used to roll the block
  -- back too, so a banned user could not block someone they shared a live
  -- job with. Blocking while banned is allowed (Q281); cancelling a job and
  -- pricing its fee is not.
  IF public.is_caller_banned() THEN
    RETURN jsonb_build_object('blocked', p_blocked, 'settled', '[]'::jsonb, 'settle_skipped', 'account_restricted');
  END IF;

  v_ladder_present :=
    to_regprocedure('public.apply_cancellation_violation_consequence(uuid)') IS NOT NULL;

  -- ADDED 20261221202008 (JOB-415): a booked visit's series row before the visit's own, the lock order
  -- helper_cancel_booking takes (the reopen below releases that date on the series).
  PERFORM 1 FROM public.jobs pj
   WHERE pj.id IN (SELECT c.parent_job_id FROM public.jobs c
                    WHERE c.helper_id = v_user AND c.customer_id = p_blocked AND c.parent_job_id IS NOT NULL
                      AND c.status = 'accepted')
   ORDER BY pj.id
   FOR UPDATE;

  FOR v_job IN
    SELECT j.id, j.title, j.budget, j.date_needed, j.start_time, j.customer_id, j.helper_id,
           j.helper_confirmed_at, j.status, j.helper_on_the_way_at, j.helper_arrived_at, j.parent_job_id
      FROM public.jobs j
     WHERE j.status IN ('accepted', 'in_progress', 'revision_requested')
       -- ADDED 2026-09-14: finished work is not cancelled by a block.
       AND j.helper_completed_at IS NULL
       AND (
            (j.customer_id = v_user     AND j.helper_id = p_blocked)
         OR (j.customer_id = p_blocked  AND j.helper_id = v_user)
       )
     FOR UPDATE
  LOOP
    -- CHANGED 2026-09-23: committed, not merely assigned — the same predicate
    -- poster_cancel_job and _shared/cancellationFee.ts helperIsCommitted use.
    -- A Helpr who was chosen but never accepted lost no committed time.
    -- CHANGED 20261102131745 (Q2692, lead 11-02): the blocker is the hired HELPR. That is the Helpr walking away,
    -- treated exactly like helper_cancel_booking: no late fee for the poster, and the Helpr's strike only inside
    -- 24 hours of the start (apply_job_denial_consequence, is_late_cancellation; owner Q407 (6)/(11)).
    v_helpr_blocks := v_job.helper_id = v_user;
    -- CHANGED 20261209162206 (JOB-413): the poster's block uses poster_cancel_job's exact predicates. A hired Helpr
    -- whose ID check is still outstanding (owner 10-30: that cancel is free, no strike) or who is banned / under an
    -- open ban review (Q1415 e) is owed no fee, and the poster takes no strike; the waiver row below is what the
    -- money paths settle that 0 from.
    v_id_outstanding := NOT v_helpr_blocks AND v_job.helper_id IS NOT NULL AND v_job.helper_on_the_way_at IS NULL
      AND v_job.helper_arrived_at IS NULL AND public.payout_waits_on_identity(v_job.helper_id);
    v_payee_frozen := NOT v_helpr_blocks AND v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NOT NULL
      AND NOT v_id_outstanding AND public.cancel_fee_payee_frozen(v_job.helper_id);
    v_committed := v_job.helper_id IS NOT NULL AND v_job.helper_confirmed_at IS NOT NULL AND NOT v_id_outstanding
      AND NOT v_payee_frozen;

    -- ADDED 2026-11-08 (Jobs audit 11-08 #1, lead review): a block does not settle a job the Helpr did work on. It was
    -- cancelled on the start-time ladder, so a poster who blocked the Helpr mid-job got 50-100% back. The block stands
    -- (above); the job is left as it is and the admins decide its money, as for a started crew job below. Only on a
    -- NEW block, so calling again cannot flood every admin.
    IF public.job_work_started(v_job.id) THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      SELECT r.user_id,
             'Block on a started job',
             format('"%s": the person who posted it and the Helpr blocked each other after work started. Nothing on the job was changed; decide what happens to its payment.',
                    COALESCE(v_job.title, 'A job')),
             'admin_alert',
             '/admin?view=jobs&job=' || v_job.id::text,
             v_job.id
        FROM public.user_roles r
       WHERE r.role = 'admin'
         AND v_new_block;
      v_settled := v_settled || jsonb_build_object('job_id', v_job.id, 'title', v_job.title, 'action', 'admin_review',
                                                   'poster', NOT v_helpr_blocks, 'strike', false);
      CONTINUE;
    END IF;

    -- CHANGED 2026-09-05: anchored on start_time, matching poster_cancel_job.
    -- Both settle paths must price a cancellation identically or the fee a
    -- poster is quoted depends on which exit they happened to take.
    v_hours := public.job_hours_until_start(v_job.date_needed, v_job.start_time, now());
    v_percent := public.cancellation_fee_percent(v_committed, v_hours);

    -- ADDED 20261221202008 (JOB-415): a hired Helpr who blocks the poster before the start has walked away, so their
    -- block does what helper_cancel_booking does (owner Q2692: the two are treated the same). The job reopens with its
    -- payment still held; it was cancelled outright, so the poster had to post and pay again and was never told their
    -- Helpr wasn't coming. record_backout_notice reads the reopen and files the poster's notice, email and reminders.
    -- Nothing here says who blocked whom.
    IF v_helpr_blocks AND v_job.status = 'accepted' AND COALESCE(v_hours, 1) > 0 THEN
      IF v_job.helper_confirmed_at IS NOT NULL AND public.is_late_cancellation(true, v_hours) THEN
        PERFORM public.apply_job_denial_consequence(
          v_user, v_job.id,
          'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
      END IF;

      UPDATE public.applications
         SET status = 'rejected', closed_reason = 'party_blocked'
       WHERE job_id = v_job.id AND helper_id = v_user AND status = 'accepted';

      PERFORM set_config('app.helper_cancel_rpc', '1', true);
      UPDATE public.jobs
         SET status = 'open',
             helper_id = NULL,
             response_deadline = NULL,
             helper_confirmed_at = NULL,
             helper_dayof_confirmed_at = NULL,
             dayof_confirm_reminder_sent_at = NULL,
             dayof_unanswered_poster_alert_sent_at = NULL,
             start_reminder_sent_at = NULL
       WHERE id = v_job.id
         AND status = 'accepted';
      PERFORM set_config('app.helper_cancel_rpc', '0', true);

      IF v_job.parent_job_id IS NOT NULL THEN
        v_released := public.series_release_dates(v_job.parent_job_id, v_user, ARRAY[v_job.date_needed], 'visit_cancelled',
                                                  v_job.title, v_job.customer_id);
      END IF;
      IF v_job.parent_job_id IS NULL OR COALESCE(cardinality(v_released), 0) = 0 THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (
          p_blocked,
          CASE WHEN v_job.helper_confirmed_at IS NULL THEN 'Offer declined' ELSE 'Your Helpr cancelled' END,
          CASE
            WHEN v_job.helper_confirmed_at IS NULL THEN
              'The Helpr you picked can''t take "' || COALESCE(v_job.title, 'your job')
                || '". It''s open to everyone again, and your payment stays protected for whoever you pick next.'
            WHEN v_job.parent_job_id IS NOT NULL THEN
              format('Your Helpr can''t make "%s" on %s. The visit stays paid for: offer the date to someone new from the series card. If nobody takes it, most of what you paid comes back to your card.',
                     COALESCE(v_job.title, 'your series'), to_char(v_job.date_needed, 'FMDy FMMon FMDD'))
            ELSE
              'Your Helpr can''t make "' || COALESCE(v_job.title, 'your job')
                || '". It''s open to everyone again, and your payment stays protected for whoever you pick next.'
          END,
          'warning',
          '/posts?job=' || COALESCE(v_job.parent_job_id, v_job.id)::text,
          COALESCE(v_job.parent_job_id, v_job.id)
        );
      END IF;

      -- An offer they never accepted is the same 'offer_closed' the branch below answers; the strike is the predicate
      -- of the ladder call above.
      v_settled := v_settled || jsonb_build_object('job_id', v_job.id, 'title', v_job.title,
        'action', CASE WHEN v_job.helper_confirmed_at IS NULL THEN 'offer_closed' ELSE 'reopened' END,
        'poster', false, 'cancellation_fee', 0, 'fee_percent', 0,
        'strike', v_job.helper_confirmed_at IS NOT NULL AND public.is_late_cancellation(true, v_hours));
      CONTINUE;
    END IF;

    -- ADDED 20261221203030 (JOB-414): a Helpr who was picked but never accepted has booked nothing, so the block closes
    -- the offer and the job opens to everyone again, as decline_job_offer leaves it. It used to be cancelled. The
    -- Helpr's own block before the start is already settled above.
    IF v_job.status = 'accepted' AND v_job.helper_confirmed_at IS NULL THEN
      PERFORM set_config('app.trusted_ladder_write', 'on', true);
      UPDATE public.applications
         SET status = 'rejected', closed_reason = 'party_blocked'
       WHERE job_id = v_job.id AND helper_id = v_job.helper_id AND status IN ('pending', 'accepted');
      UPDATE public.jobs
         SET status = 'open', helper_id = NULL, response_deadline = NULL
       WHERE id = v_job.id AND status = 'accepted' AND helper_confirmed_at IS NULL;
      GET DIAGNOSTICS v_updated = ROW_COUNT;
      PERFORM set_config('app.trusted_ladder_write', 'off', true);
      IF v_updated = 0 THEN
        CONTINUE;
      END IF;
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        p_blocked,
        CASE WHEN v_helpr_blocks THEN 'Offer declined, job reopened' ELSE 'Offer closed' END,
        CASE WHEN v_helpr_blocks THEN
          format('Your Helpr turned down "%s". It''s open to everyone again, so you can pick somebody else.', COALESCE(v_job.title, 'your job'))
        ELSE
          format('The offer for "%s" closed before you accepted it. Nothing is owed and it isn''t a strike.', COALESCE(v_job.title, 'a job'))
        END,
        CASE WHEN v_helpr_blocks THEN 'job_updates' ELSE 'warning' END,
        CASE WHEN v_helpr_blocks THEN '/posts?job=' ELSE '/jobs?job=' END || v_job.id::text,
        v_job.id
      );
      v_settled := v_settled || jsonb_build_object('job_id', v_job.id, 'title', v_job.title, 'action', 'offer_closed',
                                                   'poster', NOT v_helpr_blocks, 'strike', false);
      CONTINUE;
    END IF;

    v_fee := CASE
      WHEN v_helpr_blocks THEN 0
      WHEN COALESCE(v_job.budget, 0) > 0 AND v_percent > 0
        THEN round(v_job.budget * v_percent) / 100.0
      ELSE 0
    END;

    -- The pinned columns (cancellation_*, late_cancellation) are legitimate
    -- server writes here, and the blocker may be the HELPER seat, which the
    -- helper column whitelist would otherwise reject. `app.sanctioned_cancel`
    -- additionally satisfies trg_cancellation_requires_rpc: this IS one of the
    -- sanctioned exits. Both hatches are transaction-local and switched off
    -- again immediately after the statement.
    PERFORM set_config('app.trusted_ladder_write', 'on', true);
    PERFORM set_config('app.sanctioned_cancel', 'on', true);

    UPDATE public.jobs
       SET status = 'cancelled',
           cancelled_by = v_user,
           cancelled_at = now(),
           cancellation_reason = 'Cancelled because one party blocked the other.',
           late_cancellation = public.is_late_cancellation(v_committed, v_hours),
           cancellation_fee = v_fee,
           cancellation_fee_status = CASE WHEN v_fee > 0 THEN 'pending' ELSE NULL END
     WHERE id = v_job.id
       AND status IN ('accepted', 'in_progress', 'revision_requested')
       AND helper_completed_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;

    PERFORM set_config('app.trusted_ladder_write', 'off', true);
    PERFORM set_config('app.sanctioned_cancel', 'off', true);

    IF v_updated = 0 THEN
      CONTINUE;
    END IF;

    -- ADDED 20261206163412 (JOB-406): the $0 above is only a recorded number. void-cancelled-payments (Part A) and
    -- money-reconciliation re-price every cancelled job with a committed Helpr on the start-time ladder and skip only a
    -- job_cancel_id_waivers row, so a Helpr who blocked the poster inside 24 h was paid up to 50% of the poster's
    -- payment. This row, in the same transaction, is what makes the $0 the money that moves.
    IF v_helpr_blocks THEN
      INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES (v_job.id, 'helpr_blocked')
      ON CONFLICT (job_id) DO NOTHING;
    -- ADDED 20261209162206 (JOB-413): the same two waivers poster_cancel_job writes.
    ELSIF v_id_outstanding THEN
      INSERT INTO public.job_cancel_id_waivers (job_id) VALUES (v_job.id) ON CONFLICT (job_id) DO NOTHING;
    ELSIF v_payee_frozen THEN
      INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES (v_job.id, 'payee_frozen') ON CONFLICT (job_id) DO NOTHING;
    END IF;

    -- CHANGED 20261221202008 (JOB-415): with its job_id, so the notice groups with the job's others.
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      p_blocked,
      'Job cancelled',
      CASE
        WHEN v_fee > 0 AND v_job.helper_id = p_blocked THEN
          format('"%s" was cancelled. Because it was cancelled late, you''ll be paid for your time; it settles within the hour, and the amount shows in your Earnings.',
                 COALESCE(v_job.title, 'A job'), to_char(v_fee, 'FM999999990.00'))
        WHEN v_fee > 0 THEN
          format('"%s" was cancelled late, so $%s of it is for the Helpr''s time.',
                 COALESCE(v_job.title, 'A job'), to_char(v_fee, 'FM999999990.00'))
        ELSE
          format('"%s" was cancelled. Nothing is owed for it.', COALESCE(v_job.title, 'A job'))
      END,
      CASE WHEN v_fee > 0 THEN 'payment' ELSE 'warning' END,
      CASE WHEN v_job.helper_id = p_blocked THEN '/jobs?job=' ELSE '/posts?job=' END || v_job.id::text,
      v_job.id
    );

    -- The reliability strike, through the SAME ladder the normal cancel path
    -- uses. It authorises off auth.uid() = customer_id internally, so it is a
    -- no-op (raises 'not_authorized') for the helper-blocks-poster direction —
    -- only call it in the seat it is written for.
    -- CHANGED 2026-09-23: gated on v_committed, as poster_cancel_job is.
    -- CHANGED 20261102131745 (Q2675, lead 11-02): the poster's strike only inside 24 hours of the start, the rule
    -- poster_cancel_job already follows (JOBS-14, owner 10-30). It was filed at any distance.
    IF v_ladder_present AND v_job.customer_id = v_user AND v_committed AND public.is_late_cancellation(v_committed, v_hours) THEN
      PERFORM public.apply_cancellation_violation_consequence(v_job.id);
    END IF;
    -- CHANGED 20261102131745 (Q2692): the Helpr who blocked takes helper_cancel_booking's strike, inside 24 hours only,
    -- and only once they had accepted (the same accept stamp v_committed reads).
    IF v_helpr_blocks AND v_job.helper_confirmed_at IS NOT NULL AND public.is_late_cancellation(true, v_hours) THEN
      PERFORM public.apply_job_denial_consequence(
        v_user, v_job.id,
        'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
    END IF;

    v_settled := v_settled || jsonb_build_object(
      'job_id', v_job.id,
      'title', v_job.title,
      'action', 'cancelled',
      'poster', NOT v_helpr_blocks,
      'cancellation_fee', v_fee,
      'fee_percent', CASE WHEN v_helpr_blocks THEN 0 ELSE v_percent END,
      -- ADDED 20261221203030 (JOB-414): the same predicates as the two strike branches above.
      'strike', CASE WHEN v_helpr_blocks THEN v_job.helper_confirmed_at IS NOT NULL AND public.is_late_cancellation(true, v_hours)
                     ELSE v_committed AND public.is_late_cancellation(v_committed, v_hours) END
    );
  END LOOP;

  -- ADDED 2026-10-05 (Q729/Q1282, owner): a crew has no lead (Q407), so the
  -- loop above never sees one. A block between the poster and ONE crew member
  -- takes only that member off the crew; their spot reopens.
  FOR v_crew IN
    SELECT j.id, j.title, j.budget, j.date_needed, j.start_time, j.customer_id,
           j.status::text AS status, j.helpers_needed,
           g.id AS slot_id, g.helper_id AS member, g.helper_confirmed_at AS member_confirmed_at,
           g.share_cents, g.slot_no, g.joined_at AS member_joined_at,
           g.helper_on_the_way_at AS member_on_the_way_at, g.helper_arrived_at AS member_arrived_at
      FROM public.jobs j
      JOIN public.group_job_helpers g ON g.job_id = j.id
     WHERE j.is_group_job IS TRUE
       AND j.status IN ('open', 'accepted', 'in_progress', 'revision_requested')
       AND g.helper_completed_at IS NULL
       AND (
            (j.customer_id = v_user    AND g.helper_id = p_blocked)
         OR (j.customer_id = p_blocked AND g.helper_id = v_user)
       )
     ORDER BY j.id
       FOR UPDATE OF j, g
  LOOP
    v_starts := ((v_crew.date_needed + COALESCE(v_crew.start_time, '00:00'::time))
                   AT TIME ZONE 'America/Chicago');

    IF v_crew.status NOT IN ('open', 'accepted')
       OR (v_starts IS NOT NULL AND now() >= v_starts) THEN
      -- Work may be under way: nothing moves automatically (a crew member
      -- cannot leave a started job either); a person decides. Only on a NEW
      -- block, so calling again cannot flood every admin (review #2).
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      SELECT r.user_id,
             'Block on a started crew job',
             format('"%s": the person who posted it and one crew member blocked each other after the job started. Nothing on the job was changed; decide what happens to that member''s part.',
                    COALESCE(v_crew.title, 'A job')),
             'admin_alert',
             '/admin?view=jobs&job=' || v_crew.id::text,
             v_crew.id
        FROM public.user_roles r
       WHERE r.role = 'admin'
         AND v_new_block;
      v_settled := v_settled || jsonb_build_object('job_id', v_crew.id, 'title', v_crew.title,
                                                   'crew', true, 'action', 'admin_review',
                                                   'poster', v_crew.customer_id = v_user, 'strike', false);
      CONTINUE;
    END IF;

    v_hours := public.job_hours_until_start(v_crew.date_needed, v_crew.start_time, now());
    v_member_fee := 0;
    v_percent := 0;
    v_crew_strike := false;

    IF v_crew.customer_id = v_user THEN
      -- The POSTER blocked the member: priced as poster_cancel_job's crew
      -- branch prices this member's share.
      -- CHANGED 20261209162206 (JOB-413): poster_cancel_job's crew predicate, member by member: a member whose ID
      -- check is outstanding (and who has not set out) or who is banned / under ban review is owed no fee.
      v_committed := (public.crew_fee_pays_unconfirmed() OR v_crew.member_confirmed_at IS NOT NULL)
        AND NOT (v_crew.member_on_the_way_at IS NULL AND v_crew.member_arrived_at IS NULL
                 AND public.payout_waits_on_identity(v_crew.member))
        AND NOT public.cancel_fee_payee_frozen(v_crew.member);
      v_percent := public.cancellation_fee_percent(v_committed, v_hours);
      -- Q1380: a roster row from before the slots existed has no slot_no;
      -- price it by hire order (joined_at NULLS LAST, id), the same fallback
      -- poster_cancel_job's crew branch uses, never as slot NULL ($0).
      v_hire_ix := v_crew.slot_no;
      IF v_hire_ix IS NULL THEN
        SELECT count(*)::int INTO v_hire_ix
          FROM public.group_job_helpers x
         WHERE x.job_id = v_crew.id
           AND x.helper_id IS NOT NULL
           AND x.id <> v_crew.slot_id
           AND CASE WHEN v_crew.member_joined_at IS NULL
                    THEN x.joined_at IS NOT NULL OR x.id < v_crew.slot_id
                    ELSE x.joined_at < v_crew.member_joined_at
                         OR (x.joined_at = v_crew.member_joined_at AND x.id < v_crew.slot_id) END;
      END IF;
      v_basis := COALESCE(v_crew.share_cents,
                          public.crew_slot_share_cents(round(COALESCE(v_crew.budget, 0) * 100)::bigint,
                                                       COALESCE(v_crew.helpers_needed, 1), v_hire_ix));
      v_member_fee := round(COALESCE(v_basis, 0) * v_percent / 100.0) / 100.0;

      -- The cancel-with-Helpr strike, on the same ladder and violation type
      -- apply_cancellation_violation_consequence uses (it needs a cancelled
      -- job, and this one carries on), once per job.
      -- CHANGED 20261209162206 (JOB-413): only inside 24 hours of the start, as the single-job branch (Q2675).
      IF v_committed AND public.is_late_cancellation(v_committed, v_hours) AND to_regprocedure('public.apply_consequence_ladder(uuid,text,text,uuid,integer,text[],text[],jsonb,boolean,integer,boolean,text,text)') IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.user_violations uv
                          WHERE uv.user_id = v_user AND uv.violation_type = 'cancel_with_helper' AND uv.job_id = v_crew.id) THEN
        v_crew_strike := true;
        SELECT count(*) INTO v_prior
          FROM public.user_violations
         WHERE user_id = v_user AND violation_type = 'cancel_with_helper';
        PERFORM public.apply_consequence_ladder(
          p_user                      => v_user,
          p_violation_type            => 'cancel_with_helper',
          p_description               => 'Removed a committed Helpr from a crew by blocking them: "' || COALESCE(v_crew.title, 'Unknown') || '"',
          p_job_id                    => v_crew.id,
          p_prior_count               => v_prior,
          p_rungs                     => ARRAY['warning', 'final_warning', 'pending_ban_review'],
          p_effects                   => ARRAY['notify', 'final_warning', 'permanent'],
          p_copy                      => jsonb_build_array(
            jsonb_build_object(
              'title', 'Cancellation warning (1 of 2)',
              'message', 'A Helpr who had committed to your job was taken off it. This is a warning; a second one is a final warning.'),
            jsonb_build_object(
              'title', 'Final warning',
              'message', 'That is your second cancellation after a Helpr committed. One more and your account is restricted for 7 days while an admin reviews it.'),
            jsonb_build_object(
              'title', 'Account restricted for 7 days',
              'message', 'Third cancellation after a Helpr committed — your account is restricted for 7 days and an admin is reviewing it. If you think this is wrong, email admin@louisianahelpr.com.')
          ),
          p_permanent_requires_review => true,
          p_suspension_days           => 7,
          p_clamp_to_worse_status     => true,
          p_admin_message_format      => '%s has cancelled %s jobs with a Helpr committed and is restricted for 7 days pending your decision.',
          p_ban_reason                => null
        );
      END IF;

      IF v_member_fee > 0 AND v_crew.slot_no IS NOT NULL THEN
        -- Q1390 (owner 2026-10-07, (a)): the fee is paid from THIS job's
        -- escrow when it settles, out of this spot's share, and the spot stays
        -- closed (crew_spots_open, open_jobs_browse and accept_group_application
        -- count it as taken). _shared/crewBlockFees.ts pays the row;
        -- money-reconciliation reads it. A repeat block cannot price it twice.
        INSERT INTO public.crew_block_fees (job_id, helper_id, slot_no, share_basis_cents, fee_percent, fee_cents)
        VALUES (v_crew.id, v_crew.member, v_crew.slot_no, COALESCE(v_basis, 0)::int, v_percent,
                round(COALESCE(v_basis, 0) * v_percent / 100.0)::int)
        ON CONFLICT (job_id, slot_no) DO NOTHING;
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (v_user, 'Crew spot closed',
                format('You blocked a crew member close to the start of "%s". $%s of that spot''s $%s share is for their time, and the spot stays closed. The rest of that share comes back to you when the job is done.',
                       COALESCE(v_crew.title, 'your job'), to_char(v_member_fee, 'FM999999990.00'),
                       to_char(COALESCE(v_basis, 0) / 100.0, 'FM999999990.00')),
                'payment', '/posts?job=' || v_crew.id::text, v_crew.id);
      ELSIF v_member_fee > 0 THEN
        -- A roster row from before the slots existed (Q1380) has no slot to
        -- close and no frozen share: still settled by hand.
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        SELECT r.user_id,
               'Crew block: fee owed by hand',
               format('"%s": the person who posted it blocked a committed crew member %s hours before the start. That member is owed a $%s cancellation fee (%s%% of their $%s share). Nothing was charged or paid automatically; settle it by hand.',
                      COALESCE(v_crew.title, 'A job'), round(COALESCE(v_hours, 0), 1),
                      to_char(v_member_fee, 'FM999999990.00'), v_percent,
                      to_char(COALESCE(v_basis, 0) / 100.0, 'FM999999990.00')),
               'admin_alert',
               '/admin?view=jobs&job=' || v_crew.id::text,
               v_crew.id
          FROM public.user_roles r
         WHERE r.role = 'admin';
      END IF;
    ELSE
      -- The MEMBER blocked the poster: helper_cancel_booking's crew branch
      -- (owner: keep its strike).
      IF v_crew.member_confirmed_at IS NOT NULL
         AND public.is_late_cancellation(true, EXTRACT(EPOCH FROM (v_starts - now())) / 3600.0) THEN
        PERFORM public.apply_job_denial_consequence(
          v_user, v_crew.id,
          'Cancelled after committing to: "' || COALESCE(v_crew.title, 'Unknown') || '"');
        v_crew_strike := true;
      END IF;
    END IF;

    PERFORM set_config('app.trusted_ladder_write', 'on', true);
    UPDATE public.applications
       SET status = 'rejected', closed_reason = 'party_blocked'
     WHERE job_id = v_crew.id AND helper_id = v_crew.member AND status = 'accepted';
    DELETE FROM public.group_job_helpers WHERE id = v_crew.slot_id;
    SELECT count(*) INTO v_remaining FROM public.group_job_helpers g WHERE g.job_id = v_crew.id;
    -- Q1378 (owner 2026-10-05): the rest of the crew carries on; only a
    -- crew with nobody left reopens (see helper_cancel_booking).
    IF v_remaining = 0
       AND COALESCE(v_crew.helpers_needed, 1)
           <= (SELECT count(*) FROM public.crew_block_fees b WHERE b.job_id = v_crew.id) THEN
      -- Q1390: every spot is closed by a block, so nobody can ever do the
      -- job and nothing reopens it. A person cancels it (the poster is then
      -- refunded less the block fees, which void-cancelled-payments pays).
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      SELECT r.user_id,
             'Crew job has no spots left',
             format('"%s": every spot on this crew was closed by a block with a fee, so nobody is left to do it. Cancel the job: whoever posted it is refunded less the block fees, which are paid to the members they blocked.',
                    COALESCE(v_crew.title, 'A job')),
             'admin_alert',
             '/admin?view=jobs&job=' || v_crew.id::text,
             v_crew.id
        FROM public.user_roles r
       WHERE r.role = 'admin';
    ELSIF v_crew.status = 'accepted' AND v_remaining = 0 THEN
      UPDATE public.jobs SET status = 'open' WHERE id = v_crew.id;
    END IF;
    PERFORM set_config('app.trusted_ladder_write', 'off', true);

    -- The other side is told; neither notice says who blocked whom.
    IF v_crew.customer_id = v_user THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      -- lh-money-escrow review #2: a member owed a late fee is told so.
      VALUES (v_crew.member, 'You''re off this crew',
              CASE WHEN v_member_fee > 0 AND v_crew.slot_no IS NOT NULL THEN
                format('You''re no longer on the crew for "%s". Because this was close to the start, you''ll be paid for your time from the job''s payment when the job settles; the amount shows in your Earnings.',
                       COALESCE(v_crew.title, 'a job'), to_char(v_member_fee, 'FM999999990.00'))
              WHEN v_member_fee > 0 THEN
                format('You''re no longer on the crew for "%s". Because this was close to the start, you''ll be paid for your time; our team will send it to you.',
                       COALESCE(v_crew.title, 'a job'), to_char(v_member_fee, 'FM999999990.00'))
              ELSE format('You''re no longer on the crew for "%s".', COALESCE(v_crew.title, 'a job')) END,
              CASE WHEN v_member_fee > 0 THEN 'payment' ELSE 'warning' END,
              '/jobs?job=' || v_crew.id::text, v_crew.id);
    ELSE
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (v_crew.customer_id, 'A Helpr left your crew',
              'One of your Helprs can''t make "' || COALESCE(v_crew.title, 'your job')
                || CASE WHEN v_crew.status = 'accepted' AND v_remaining > 0
                     THEN '". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts; if it stays empty, that spot''s share is refunded to you once the job is done.'
                     ELSE '" — their spot is open to everyone again.'
                   END,
              'warning', '/posts?job=' || v_crew.id::text, v_crew.id);
    END IF;

    v_settled := v_settled || jsonb_build_object(
      'job_id', v_crew.id, 'title', v_crew.title, 'crew', true, 'action', 'member_left',
      'block_fee', CASE WHEN v_crew.slot_no IS NOT NULL THEN v_member_fee ELSE 0 END,
      'fee_owed_by_hand', CASE WHEN v_crew.slot_no IS NULL THEN v_member_fee ELSE 0 END,
      'fee_percent', v_percent, 'poster', v_crew.customer_id = v_user, 'strike', v_crew_strike);
  END LOOP;

  -- ADDED 2026-09-24 (Q345): what is still PENDING between the two closes too.
  -- Pending applications, either seat: closed silently (notify_on_application
  -- skips closed_reason = 'party_blocked'). Neither the row nor its absence of
  -- a notice says who blocked whom.
  UPDATE public.applications a
     SET status = 'rejected',
         closed_reason = 'party_blocked'
    FROM public.jobs j
   WHERE j.id = a.job_id
     AND a.status = 'pending'
     AND (
          (a.helper_id = v_user    AND j.customer_id = p_blocked)
       OR (a.helper_id = p_blocked AND j.customer_id = v_user)
     );
  GET DIAGNOSTICS v_closed_apps = ROW_COUNT;

  -- A pending direct offer between the two: declined, as if the offered person
  -- had declined it — the job reopens to everyone (C4 no longer reserves it).
  -- Silent: no "Offer declined" notice.
  UPDATE public.jobs
     SET direct_offer_status = 'declined',
         direct_offer_expires_at = NULL
   WHERE direct_offer_status = 'pending'
     -- Only an answerable offer (the "Targeted helper can respond" policy's
     -- shape). A row with helper_id set is not one, and from the helper seat
     -- enforce_helper_jobs_column_whitelist would refuse the write and roll the
     -- block back with it (measured on prod, rolled back, 2026-09-24).
     AND helper_id IS NULL
     AND (
          (customer_id = v_user    AND offered_to_helper_id = p_blocked)
       OR (customer_id = p_blocked AND offered_to_helper_id = v_user)
     );
  GET DIAGNOSTICS v_closed_offers = ROW_COUNT;

  RETURN jsonb_build_object(
    'blocked', p_blocked,
    'settled', v_settled,
    'closed_applications', v_closed_apps,
    'closed_offers', v_closed_offers
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.block_user_and_settle(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user_and_settle(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.block_quote(p_blocked uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  BEGIN
    v_result := public.block_user_and_settle(p_blocked, NULL);
    -- Always raised: leaving this block by an exception is what undoes the block, the jobs, the fees, the strikes and
    -- the notices above. The variable keeps its value (only the database work is rolled back).
    RAISE EXCEPTION USING ERRCODE = 'LHQ01', MESSAGE = 'block_quote_rollback';
  EXCEPTION WHEN SQLSTATE 'LHQ01' THEN
    NULL;
  END;
  RETURN v_result;
END;
$function$;

COMMENT ON FUNCTION public.block_quote(uuid) IS
  'JOB-414: what block_user_and_settle would do, computed by running it and rolling it back. Writes nothing.';

REVOKE ALL ON FUNCTION public.block_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_quote(uuid) TO authenticated;
