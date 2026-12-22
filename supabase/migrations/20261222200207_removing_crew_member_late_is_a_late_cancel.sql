-- JOB-503 (owner 2026-12-22): taking an accepted Helpr off a crew in the last 24 hours before the start is a late
-- cancel, exactly as blocking that Helpr already is (block_user_and_settle, Q1390 / JOB-413): 25% of their share, 50%
-- inside 2 hours, through crew_block_fees, and the poster's cancel_with_helper strike. Earlier than that, or a Helpr who
-- never accepted: free, as before.
--
-- rpc_poster_remove_crew_member is restated from 20261206175919 with a third, defaulted argument (the amount the
-- confirm step showed), so an installed app that sends two arguments still resolves to it. The two-argument version is
-- dropped: PostgREST cannot pick between two that both fit.
--
-- poster_remove_crew_member_quote runs the same function and rolls it back, so the amount shown is the amount kept.
DROP FUNCTION IF EXISTS public.rpc_poster_remove_crew_member(uuid, uuid);

CREATE OR REPLACE FUNCTION public.rpc_poster_remove_crew_member(
  _job_id uuid, _slot_id uuid, _expected_fee_cents bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_member uuid;
  v_removed uuid;
  v_name text;
  v_slot record;
  v_hours numeric;
  v_committed boolean := false;
  v_percent int := 0;
  v_hire_ix int;
  v_basis bigint := 0;
  v_fee_cents int := 0;
  v_title text;
  v_strike boolean := false;
  v_spot_closed boolean := false;
  v_none_left boolean := false;
  v_prior int;
  v_rows int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF _job_id IS NULL OR _slot_id IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  -- Lock the job: the last spot filling (accept_group_application flips it to 'accepted') must not race a removal.
  SELECT j.id, j.title, j.customer_id, j.status::text AS status, j.budget, j.helpers_needed, j.date_needed, j.start_time INTO v_job
    FROM public.jobs j WHERE j.id = _job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_the_poster' USING ERRCODE = '42501';
  END IF;
  -- Only while the roster is still filling, the window the dropped policy allowed: a booked crew cannot be quietly
  -- edited out from under the people in it.
  IF v_job.status <> 'open' THEN
    RAISE EXCEPTION 'crew_already_booked' USING ERRCODE = '23514',
      HINT = 'The crew is booked, so nobody can be taken off it here.';
  END IF;

  v_title := COALESCE(v_job.title, 'your job');
  SELECT g.id, g.helper_id, g.slot_no, g.share_cents, g.joined_at, g.helper_confirmed_at,
         g.helper_on_the_way_at, g.helper_arrived_at INTO v_slot
    FROM public.group_job_helpers g
   WHERE g.id = _slot_id AND g.job_id = _job_id
     FOR UPDATE;
  IF v_slot.id IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  -- ADDED 20261222200207 (JOB-503): priced as block_user_and_settle and poster_cancel_job price one crew member.
  IF v_slot.helper_id IS NOT NULL THEN
    v_hours := public.job_hours_until_start(v_job.date_needed, v_job.start_time, now());
    v_committed := (public.crew_fee_pays_unconfirmed() OR v_slot.helper_confirmed_at IS NOT NULL)
      AND NOT (v_slot.helper_on_the_way_at IS NULL AND v_slot.helper_arrived_at IS NULL
               AND public.payout_waits_on_identity(v_slot.helper_id))
      AND NOT public.cancel_fee_payee_frozen(v_slot.helper_id);
    v_percent := public.cancellation_fee_percent(v_committed, v_hours);
    -- A roster row from before the slots existed has no slot_no: its place in the hire order.
    v_hire_ix := v_slot.slot_no;
    IF v_hire_ix IS NULL THEN
      SELECT count(*)::int INTO v_hire_ix
        FROM public.group_job_helpers x
       WHERE x.job_id = _job_id
         AND x.helper_id IS NOT NULL
         AND x.id <> v_slot.id
         AND CASE WHEN v_slot.joined_at IS NULL
                  THEN x.joined_at IS NOT NULL OR x.id < v_slot.id
                  ELSE x.joined_at < v_slot.joined_at
                       OR (x.joined_at = v_slot.joined_at AND x.id < v_slot.id) END;
    END IF;
    v_basis := COALESCE(v_slot.share_cents,
                        public.crew_slot_share_cents(round(COALESCE(v_job.budget, 0) * 100)::bigint,
                                                     COALESCE(v_job.helpers_needed, 1), v_hire_ix), 0);
    v_fee_cents := round(v_basis * v_percent / 100.0)::int;
  END IF;

  -- The confirm step showed an amount; the 24 hour or 2 hour line may have passed since. Nothing is written yet.
  -- An installed app from before this has no amount to send (NULL).
  IF _expected_fee_cents IS NOT NULL AND _expected_fee_cents <> v_fee_cents THEN
    RAISE EXCEPTION 'quote_changed' USING ERRCODE = '23514',
      HINT = format('The amount for your Helpr''s time is now $%s.', to_char(v_fee_cents / 100.0, 'FM999999990.00'));
  END IF;

  DELETE FROM public.group_job_helpers g
   WHERE g.id = _slot_id AND g.job_id = _job_id
  RETURNING g.id, g.helper_id INTO v_removed, v_member;
  IF v_removed IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  IF v_fee_cents > 0 AND v_slot.slot_no IS NOT NULL THEN
    -- The block's own ledger (Q1390): paid once from this job's escrow when it settles, out of this spot's share, and
    -- the spot stays closed. _shared/crewBlockFees.ts pays the row.
    INSERT INTO public.crew_block_fees (job_id, helper_id, slot_no, share_basis_cents, fee_percent, fee_cents)
    VALUES (_job_id, v_member, v_slot.slot_no, v_basis::int, v_percent, v_fee_cents)
    ON CONFLICT (job_id, slot_no) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      -- The spot already carries a fee: somebody was paid out of this share. Two people cannot be; stop, change nothing.
      RAISE EXCEPTION 'crew_spot_already_settled' USING ERRCODE = '23514';
    END IF;
    v_spot_closed := true;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_uid, 'Crew spot closed',
            format('You took a crew member off "%s" close to the start. $%s of that spot''s $%s share is for their time, and the spot stays closed. The rest of that share comes back to you when the job is done.',
                   v_title, to_char(v_fee_cents / 100.0, 'FM999999990.00'), to_char(v_basis / 100.0, 'FM999999990.00')),
            'payment', '/posts?job=' || _job_id::text, _job_id);
  ELSIF v_fee_cents > 0 THEN
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    SELECT r.user_id, 'Crew removal: fee owed by hand',
           format('"%s": the person who posted it took a crew member off %s hours before the start. That member is owed $%s (%s%% of their $%s share). Nothing was charged or paid automatically; settle it by hand.',
                  v_title, round(COALESCE(v_hours, 0), 1), to_char(v_fee_cents / 100.0, 'FM999999990.00'), v_percent,
                  to_char(v_basis / 100.0, 'FM999999990.00')),
           'admin_alert', '/admin?view=jobs&job=' || _job_id::text, _job_id
      FROM public.user_roles r
     WHERE r.role = 'admin';
  END IF;

  -- The late cancel strike a block of the same member files (cancel_with_helper), once per job.
  IF public.is_late_cancellation(v_committed, v_hours)
     AND to_regprocedure('public.apply_consequence_ladder(uuid,text,text,uuid,integer,text[],text[],jsonb,boolean,integer,boolean,text,text)') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.user_violations uv
                      WHERE uv.user_id = v_uid AND uv.violation_type = 'cancel_with_helper' AND uv.job_id = _job_id) THEN
    v_strike := true;
    SELECT count(*) INTO v_prior
      FROM public.user_violations
     WHERE user_id = v_uid AND violation_type = 'cancel_with_helper';
    PERFORM public.apply_consequence_ladder(
      p_user                      => v_uid,
      p_violation_type            => 'cancel_with_helper',
      p_description               => 'Took a committed Helpr off a crew in the last 24 hours: "' || v_title || '"',
      p_job_id                    => _job_id,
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
          'message', 'Third cancellation after a Helpr committed. Your account is restricted for 7 days and an admin is reviewing it. If you think this is wrong, email admin@louisianahelpr.com.')
      ),
      p_permanent_requires_review => true,
      p_suspension_days           => 7,
      p_clamp_to_worse_status     => true,
      p_admin_message_format      => '%s has cancelled %s jobs with a Helpr committed and is restricted for 7 days pending your decision.',
      p_ban_reason                => null
    );
  END IF;

  -- A deleted account leaves helper_id NULL: nobody to tell.
  IF v_member IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'The person who posted this job') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'The person who posted this job');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_member,
      'You''re no longer on this group job',
      v_name || ' is still putting the crew together for "' || COALESCE(v_job.title, 'this job')
        || CASE WHEN v_fee_cents > 0
                THEN '" and took you off it close to the start. $' || to_char(v_fee_cents / 100.0, 'FM999999990.00')
                     || ' of your share is yours for your time, less Helpr''s fee. We send it when the job is settled.'
                ELSE '" and took you off it. You haven''t been charged and nothing is owed.' END,
      CASE WHEN v_fee_cents > 0 THEN 'payment' ELSE 'job_updates' END,
      '/jobs?job=' || _job_id::text,
      _job_id
    );
  END IF;

  -- Every spot closed and nobody on it: nobody can ever do this job. The poster cancels it to get the rest back.
  IF v_spot_closed
     AND NOT EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _job_id)
     AND COALESCE(v_job.helpers_needed, 1) <= (SELECT count(*) FROM public.crew_block_fees f WHERE f.job_id = _job_id) THEN
    v_none_left := true;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_uid, 'No spots left on your job',
            format('Every spot on "%s" is closed, so nobody can take it now. Cancel the job to get the rest of your money back.', v_title),
            'payment', '/posts?job=' || _job_id::text, _job_id);
  END IF;

  RETURN jsonb_build_object('removed', true, 'slot_id', v_removed, 'member_told', v_member IS NOT NULL,
                            'fee_cents', v_fee_cents, 'fee_percent', v_percent, 'share_cents', v_basis,
                            'strike', v_strike, 'spot_closed', v_spot_closed, 'no_spots_left', v_none_left);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_poster_remove_crew_member(uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_poster_remove_crew_member(uuid, uuid, bigint) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.poster_remove_crew_member_quote(_job_id uuid, _slot_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_answer jsonb;
BEGIN
  -- The caller checks are rpc_poster_remove_crew_member's own: only the poster of an open crew job gets an answer.
  BEGIN
    v_answer := public.rpc_poster_remove_crew_member(_job_id, _slot_id, NULL);
    RAISE EXCEPTION 'quote_only' USING ERRCODE = 'LHQ01';
  EXCEPTION WHEN SQLSTATE 'LHQ01' THEN
    NULL; -- everything the removal wrote is rolled back
  END;
  RETURN v_answer - 'removed' - 'member_told';
END;
$function$;

REVOKE ALL ON FUNCTION public.poster_remove_crew_member_quote(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.poster_remove_crew_member_quote(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
