-- JFI-15 and JFI-18 (Jobs find audit 12-27).
-- JFI-15: a Helpr whose application was turned down could still ask the same poster for a visit: request_job_visit never
--   looked at the asker's application. It is refused now (visit_application_closed), unless the poster has since offered
--   them the job.
-- JFI-18: visit times were only held to 30 days out, so a visit could be asked, suggested or accepted for after the job.
--   All three stop at the job's start (visit_time_after_start; job_offer_cutoff, the last day for an any-day job). And the
--   poster of a set-price job was told the Helpr wants to look "before quoting"; it says "before applying".
-- request_job_visit and answer_job_visit restated verbatim from 20261209235000 but for those lines. Same signatures and
-- grants. Replay-safe. PROOF: src/test/pglite/jobsFind1227.pglite.mjs.

CREATE OR REPLACE FUNCTION public.request_job_visit(p_job_id uuid, p_slots text[], p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_note text;
  v_slots timestamptz[] := ARRAY[]::timestamptz[];
  v_s text;
  v_at timestamptz;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- The Helpr's note is stored on the visit only, never put in a notice (Q223).
  v_note := NULLIF(btrim(COALESCE(p_note, '')), '');

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status, j.payment_status, j.parent_job_id,
         j.offered_to_helper_id, j.direct_offer_status, j.created_at, j.is_seed, j.credential_tier,
         j.date_needed, j.date_window_end, j.start_time, j.expires_at, j.pricing_mode
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_job.customer_id = v_uid THEN
    RAISE EXCEPTION 'visit_own_job' USING ERRCODE = '42501', HINT = 'This is your own job.';
  END IF;
  IF v_job.customer_id IS NULL
     OR v_job.status::text <> 'open'
     OR v_job.parent_job_id IS NOT NULL
     OR COALESCE(v_job.payment_status, '') NOT IN ('escrow', 'payout_pending', 'released', 'held') THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '22023', HINT = 'This job isn''t taking visits.';
  END IF;
  IF v_job.helper_id = v_uid THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '22023', HINT = 'You''re already on this job.';
  END IF;
  -- JFI-15: the poster already said no to this Helpr's application (or it was closed); a visit would ask them again.
  -- An offer made to them since is a yes.
  IF v_job.offered_to_helper_id IS DISTINCT FROM v_uid
     AND EXISTS (SELECT 1 FROM public.applications a WHERE a.job_id = v_job.id AND a.helper_id = v_uid AND a.status::text = 'rejected') THEN
    RAISE EXCEPTION 'visit_application_closed' USING ERRCODE = '42501', HINT = 'Your application for this job is closed.';
  END IF;
  IF public.are_users_blocked(v_job.customer_id, v_uid) THEN
    RAISE EXCEPTION 'users_blocked' USING ERRCODE = '42501';
  END IF;
  -- authz review 12-09: a visit is offered only where an application would be taken, by the apply gate's own rules
  -- (enforce_application_job_state, newest 20261104084501: C4 direct offer, C5 Early Access, C6 seed, C13 poster
  -- under review, C8 start passed, C9 expired; and the credential tier of job_announceable_to). Otherwise a visit
  -- would reach a job's address and poster ahead of a paid perk, or behind another Helpr's direct offer.
  IF v_job.offered_to_helper_id IS NOT NULL AND v_job.direct_offer_status = 'pending'
     AND v_job.offered_to_helper_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job isn''t taking visits.';
  END IF;
  IF v_job.created_at > public.early_access_cutoff() AND v_job.offered_to_helper_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'visit_early_access' USING ERRCODE = '42501',
      HINT = 'This job is in its Early Access window. Pro and Elite members can ask first.';
  END IF;
  IF COALESCE(v_job.is_seed, false) AND public.seed_hidden_for(v_uid) THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job isn''t taking visits.';
  END IF;
  IF COALESCE(v_job.credential_tier, 0) > 0
     AND COALESCE(public.get_user_credential_tier(v_uid), 0) < v_job.credential_tier THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job isn''t taking visits.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = v_job.customer_id AND q.review_state = 'open') THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job isn''t taking visits.';
  END IF;
  IF v_job.date_needed IS NOT NULL
     AND public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) <= now() THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job has already started.';
  END IF;
  IF v_job.expires_at IS NOT NULL AND v_job.expires_at <= now() THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '42501', HINT = 'This job isn''t taking visits.';
  END IF;
  IF char_length(COALESCE(v_note, '')) > 300 THEN
    RAISE EXCEPTION 'visit_note_too_long' USING ERRCODE = '22023', HINT = 'Keep the note under 300 characters.';
  END IF;
  IF p_slots IS NULL OR cardinality(p_slots) < 1 OR cardinality(p_slots) > 3 THEN
    RAISE EXCEPTION 'visit_slots_invalid' USING ERRCODE = '22023', HINT = 'Pick 1 to 3 times.';
  END IF;
  FOREACH v_s IN ARRAY p_slots LOOP
    v_at := public.job_visit_parse_time(v_s);
    -- JFI-18: a visit is to look before the work, so never at or after the job's start (its last day for an any-day job).
    IF v_at >= public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) THEN
      RAISE EXCEPTION 'visit_time_after_start' USING ERRCODE = '22023', HINT = 'Pick a time before the job starts.';
    END IF;
    IF v_at = ANY (v_slots) THEN
      RAISE EXCEPTION 'visit_slots_invalid' USING ERRCODE = '22023', HINT = 'Pick different times.';
    END IF;
    v_slots := v_slots || v_at;
  END LOOP;
  SELECT array_agg(s ORDER BY s) INTO v_slots FROM unnest(v_slots) s;

  -- One Helpr's asks are counted one at a time (the job lock above is per job; authz review 12-09).
  PERFORM pg_advisory_xact_lock(hashtext('job_visits:' || v_uid::text));
  IF EXISTS (SELECT 1 FROM public.job_visits v
              WHERE v.job_id = v_job.id AND v.helper_id = v_uid AND v.status IN ('requested', 'suggested', 'accepted')) THEN
    RAISE EXCEPTION 'visit_already_asked' USING ERRCODE = '23505', HINT = 'You already asked to see this job.';
  END IF;
  -- Two asks per job, ever: a poster who said no (or a visit called off) is not asked again and again (authz review 12-09).
  IF (SELECT count(*) FROM public.job_visits v WHERE v.job_id = v_job.id AND v.helper_id = v_uid) >= 2 THEN
    RAISE EXCEPTION 'visit_asked_twice' USING ERRCODE = '22023', HINT = 'You already asked to see this job twice. You can still apply or quote.';
  END IF;
  IF (SELECT count(*) FROM public.job_visits v WHERE v.helper_id = v_uid AND v.created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'visit_too_many' USING ERRCODE = '22023', HINT = 'You''ve asked to see 10 jobs today. Try again tomorrow.';
  END IF;

  BEGIN
    INSERT INTO public.job_visits (job_id, helper_id, slots, note)
    VALUES (v_job.id, v_uid, v_slots, v_note)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    -- The partial unique index is the backstop for the check above; say it the same way.
    RAISE EXCEPTION 'visit_already_asked' USING ERRCODE = '23505', HINT = 'You already asked to see this job.';
  END;

  -- Server-built words only (Q223): the Helpr's note is shown on the job page to the two of them, never in a notice.
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (v_job.customer_id, v_job.id, 'Visit request',
          -- JFI-18: a job with a set price is applied to, not quoted.
          format('%s wants to see "%s" before %s. Pick a time that works, suggest another, or say no.',
                 public.job_visit_first_name(v_uid, 'A Helpr'), COALESCE(NULLIF(btrim(v_job.title), ''), 'your job'),
                 CASE WHEN COALESCE(v_job.pricing_mode::text, 'set_price') = 'set_price' THEN 'applying' ELSE 'quoting' END),
          'job_updates', '/jobs/' || v_job.id::text);

  RETURN jsonb_build_object('visit_id', v_id, 'status', 'requested');
END;
$fn$;

REVOKE ALL ON FUNCTION public.request_job_visit(uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_job_visit(uuid, text[], text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.answer_job_visit(p_visit_id uuid, p_action text, p_time text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_row record;
  v_job record;
  v_at timestamptz;
  v_title text;
  v_poster boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('accept', 'suggest', 'decline') THEN
    RAISE EXCEPTION 'visit_action_invalid' USING ERRCODE = '22023';
  END IF;
  -- Job first, then the row: the order request_job_visit takes.
  SELECT v.job_id INTO v_row FROM public.job_visits v WHERE v.id = p_visit_id;
  IF v_row.job_id IS NULL THEN
    RAISE EXCEPTION 'visit_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT j.id, j.title, j.customer_id, j.status, j.date_needed, j.date_window_end, j.start_time INTO v_job FROM public.jobs j WHERE j.id = v_row.job_id FOR UPDATE;
  SELECT v.* INTO v_row FROM public.job_visits v WHERE v.id = p_visit_id FOR UPDATE;

  v_poster := v_uid IS NOT DISTINCT FROM v_job.customer_id;
  IF NOT v_poster AND v_uid IS DISTINCT FROM v_row.helper_id THEN
    -- A stranger learns nothing about the visit.
    RAISE EXCEPTION 'visit_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF public.are_users_blocked(v_job.customer_id, v_row.helper_id) THEN
    RAISE EXCEPTION 'users_blocked' USING ERRCODE = '42501';
  END IF;
  -- The job left 'open': close_job_visits_on_job_change already closed this visit; say so.
  IF v_job.status::text <> 'open' THEN
    RAISE EXCEPTION 'visit_job_not_open' USING ERRCODE = '22023', HINT = 'This job isn''t taking visits anymore.';
  END IF;
  -- Whose turn: the poster answers a request, the Helpr answers the poster's suggested time.
  IF (v_poster AND v_row.status <> 'requested') OR (NOT v_poster AND v_row.status <> 'suggested') THEN
    RAISE EXCEPTION 'visit_not_your_turn' USING ERRCODE = '22023', HINT = 'This visit was already answered.';
  END IF;
  IF NOT v_poster AND p_action = 'suggest' THEN
    RAISE EXCEPTION 'visit_action_invalid' USING ERRCODE = '22023';
  END IF;

  v_title := COALESCE(NULLIF(btrim(v_job.title), ''), 'the job');

  IF p_action = 'decline' THEN
    UPDATE public.job_visits SET status = 'declined', decided_at = now(), updated_at = now() WHERE id = v_row.id;
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (CASE WHEN v_poster THEN v_row.helper_id ELSE v_job.customer_id END, v_job.id,
            CASE WHEN v_poster THEN 'Visit request declined' ELSE 'Visit time declined' END,
            CASE WHEN v_poster
                 THEN format('%s can''t do a visit for "%s". You can still apply or quote.', public.job_visit_first_name(v_uid, 'The person who posted it'), v_title)
                 ELSE format('%s can''t make the time you suggested to see "%s".', public.job_visit_first_name(v_uid, 'The Helpr'), v_title) END,
            'job_updates', '/jobs/' || v_job.id::text);
    RETURN jsonb_build_object('status', 'declined');
  END IF;

  IF p_action = 'suggest' THEN
    v_at := public.job_visit_parse_time(p_time);
    IF v_at >= public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) THEN
      RAISE EXCEPTION 'visit_time_after_start' USING ERRCODE = '22023', HINT = 'Pick a time before the job starts.';
    END IF;
    UPDATE public.job_visits SET status = 'suggested', suggested_at = v_at, updated_at = now() WHERE id = v_row.id;
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (v_row.helper_id, v_job.id, 'New visit time suggested',
            format('%s suggested %s to see "%s". Accept it or say no.', public.job_visit_first_name(v_uid, 'The person who posted it'),
                   public.job_visit_label(v_at), v_title),
            'job_updates', '/jobs/' || v_job.id::text);
    RETURN jsonb_build_object('status', 'suggested', 'suggested_at', v_at);
  END IF;

  -- accept: never with a banned member (the address would follow; authz review 12-09).
  IF public.job_visit_member_banned(v_row.helper_id) OR public.job_visit_member_banned(v_job.customer_id) THEN
    RAISE EXCEPTION 'visit_unavailable' USING ERRCODE = '42501', HINT = 'This visit can''t go ahead.';
  END IF;
  IF v_poster THEN
    -- One of the Helpr's own times (no new 1-hour floor: a time they offered may now be closer than that).
    v_at := public.job_visit_parse_local(p_time);
    IF v_at <= now() THEN
      RAISE EXCEPTION 'visit_time_passed' USING ERRCODE = '22023', HINT = 'That time has passed. Suggest another.';
    END IF;
    IF (v_at = ANY (v_row.slots)) IS NOT TRUE THEN
      RAISE EXCEPTION 'visit_time_not_offered' USING ERRCODE = '22023', HINT = 'Pick one of the times they offered, or suggest another.';
    END IF;
  ELSE
    v_at := v_row.suggested_at;
    IF v_at IS NULL OR v_at < now() THEN
      RAISE EXCEPTION 'visit_time_passed' USING ERRCODE = '22023', HINT = 'That time has passed. Ask again with new times.';
    END IF;
  END IF;
  -- JFI-18: the job's day may have moved up since the time was offered.
  IF v_at >= public.job_offer_cutoff(COALESCE(v_job.date_window_end, v_job.date_needed), v_job.start_time) THEN
    RAISE EXCEPTION 'visit_time_after_start' USING ERRCODE = '22023', HINT = 'Pick a time before the job starts.';
  END IF;
  UPDATE public.job_visits SET status = 'accepted', visit_at = v_at, decided_at = now(), updated_at = now() WHERE id = v_row.id;
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (CASE WHEN v_poster THEN v_row.helper_id ELSE v_job.customer_id END, v_job.id, 'Visit confirmed',
          CASE WHEN v_poster
               THEN format('%s said yes: see "%s" on %s. The address is on the job page.', public.job_visit_first_name(v_uid, 'The person who posted it'),
                           v_title, public.job_visit_label(v_at))
               ELSE format('%s will come see "%s" on %s.', public.job_visit_first_name(v_uid, 'Your Helpr'), v_title, public.job_visit_label(v_at)) END,
          'job_updates', '/jobs/' || v_job.id::text);
  RETURN jsonb_build_object('status', 'accepted', 'visit_at', v_at);
END;
$fn$;

REVOKE ALL ON FUNCTION public.answer_job_visit(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.answer_job_visit(uuid, text, text) TO authenticated, service_role;
