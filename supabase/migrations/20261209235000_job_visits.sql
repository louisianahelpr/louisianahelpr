-- JOB VISITS: SEE THE JOB BEFORE QUOTING OR APPLYING (owner 2026-12-09 ~2:50 PM: "Yes, build it").
--
-- Before this a Helpr could only send a note with their application and "suggest a day/time"; there was no way to
-- ask to come and look at the job first. Now:
--   * request_job_visit (the Helpr, on an open, paid job that is not their own): 1 to 3 times they could come, each
--     1 hour to 30 days out (Central time), and a short note (300 characters). One active ask per Helpr per job; at
--     most 10 asks a day per Helpr. The poster gets a notice ('Visit request'), by push AND email (job_updates).
--   * answer_job_visit: the poster accepts one of the times, suggests another time, or declines. A suggested time
--     goes back to the Helpr, who accepts it or says no (same RPC, the Helpr's side). Each answer is a notice to the
--     other person.
--   * cancel_job_visit: either side cancels an active visit; the other is told.
--   * Once a visit is accepted, both see it on the job (get_job_visits), the Helpr sees the street address (ONLY
--     then, and only while the job is open: the same rule as a hire, never before), both get a reminder 2 hours
--     before (sweep_job_visit_reminders, switchable 'remind_job_visit', ON by default), and the two can message each
--     other about the job (20261209235001_job_visits_open_messaging.sql).
--   * The job leaving 'open' (hired, cancelled, expired) closes every active visit; a Helpr whose accepted visit is
--     still ahead is told it is called off (close_job_visits_on_job_change).
--   * No ID check (ID only at offer/hire). No feature switch: on for everyone (owner).
-- Reads: job_visits RLS lets the job's poster and that Helpr read a row, nobody else; every write is an RPC.
-- Notices: jobs_notice_email_type restated from 20261209214119 (its newest), verbatim except the line marked
-- CHANGED 20261209235000, so every visit notice is emailed under the member's Job updates switch.
-- MONEY: none. AUTHZ: new table + RLS, RPCs check party, ban, block. REPLAY-SAFE: IF NOT EXISTS, CREATE OR REPLACE,
-- DROP ... IF EXISTS, ON CONFLICT. Proof: src/test/jobVisits1209/jobVisits.pglite.mjs. Guard:
-- src/test/jobVisits1209/jobVisitsMigration.test.ts.

-- ── Table ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.job_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slots timestamptz[] NOT NULL CHECK (cardinality(slots) BETWEEN 1 AND 3),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'suggested', 'accepted', 'declined', 'cancelled', 'closed')),
  -- The poster's other time, while 'suggested'.
  suggested_at timestamptz,
  -- The agreed time, once 'accepted'.
  visit_at timestamptz,
  decided_at timestamptz,
  cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS job_visits_one_active
  ON public.job_visits (job_id, helper_id) WHERE status IN ('requested', 'suggested', 'accepted');
CREATE INDEX IF NOT EXISTS job_visits_helper ON public.job_visits (helper_id, created_at);
CREATE INDEX IF NOT EXISTS job_visits_accepted_at ON public.job_visits (visit_at) WHERE status = 'accepted';

CREATE TABLE IF NOT EXISTS public.job_visit_reminder_sends (
  visit_id uuid NOT NULL REFERENCES public.job_visits(id) ON DELETE CASCADE,
  kind text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, kind)
);

ALTER TABLE public.job_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_visit_reminder_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.job_visits, public.job_visit_reminder_sends FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.job_visits TO authenticated;
GRANT ALL ON TABLE public.job_visits, public.job_visit_reminder_sends TO service_role;

-- Q807: writes from an unconfirmed email are refused on every public table (the gate's own statement trigger).
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

-- Only the job's poster and that Helpr read a visit; nobody writes from the client (every write is an RPC below).
DROP POLICY IF EXISTS "Poster and Helpr read their visit" ON public.job_visits;
CREATE POLICY "Poster and Helpr read their visit" ON public.job_visits FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = helper_id
         OR EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_id AND j.customer_id = (SELECT auth.uid())));

-- ── Helpers ────────────────────────────────────────────────────────────────
-- "Thu 12/10 at 3 PM" in Central time (the continue-day label's shape).
CREATE OR REPLACE FUNCTION public.job_visit_label(p_at timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $fn$
  SELECT to_char(p_at AT TIME ZONE 'America/Chicago', 'FMDy FMMM/FMDD') || ' at ' ||
         CASE WHEN extract(minute FROM (p_at AT TIME ZONE 'America/Chicago')) = 0
              THEN to_char(p_at AT TIME ZONE 'America/Chicago', 'FMHH12 AM')
              ELSE to_char(p_at AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM') END
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_label(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_visit_label(timestamptz) TO authenticated, service_role;

-- 'YYYY-MM-DD HH:MM' (Central, the app's job times) -> a time. Raises in plain codes.
CREATE OR REPLACE FUNCTION public.job_visit_parse_local(p_local text)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $fn$
BEGIN
  IF p_local IS NULL OR btrim(p_local) !~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$' THEN
    RAISE EXCEPTION 'visit_time_invalid' USING ERRCODE = '22023', HINT = 'Pick a day and a time.';
  END IF;
  BEGIN
    RETURN (replace(btrim(p_local), 'T', ' ')::timestamp) AT TIME ZONE 'America/Chicago';
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'visit_time_invalid' USING ERRCODE = '22023', HINT = 'Pick a day and a time.';
  END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_parse_local(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_visit_parse_local(text) TO service_role;

-- A NEW time someone offers: parsed, and 1 hour to 30 days out.
CREATE OR REPLACE FUNCTION public.job_visit_parse_time(p_local text)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $fn$
DECLARE
  v_at timestamptz := public.job_visit_parse_local(p_local);
BEGIN
  IF v_at < now() + interval '1 hour' THEN
    RAISE EXCEPTION 'visit_time_too_soon' USING ERRCODE = '22023', HINT = 'Pick a time at least an hour from now.';
  END IF;
  IF v_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'visit_time_too_far' USING ERRCODE = '22023', HINT = 'Pick a day within the next 30 days.';
  END IF;
  RETURN v_at;
END;
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_parse_time(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_visit_parse_time(text) TO service_role;

-- A member's first name for a notice ("Dana"), or the fallback.
CREATE OR REPLACE FUNCTION public.job_visit_first_name(p_user uuid, p_fallback text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT COALESCE(NULLIF(split_part(public.member_display_name((SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = p_user), NULL), ' ', 1), ''), p_fallback)
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_first_name(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_visit_first_name(uuid, text) TO service_role;

-- Is this member banned or held (is_caller_banned's own rule, 20261022002144, for a member who is not the caller).
-- authz review 12-09: a ban must stop the address and the reminder, not only the banned member's own calls.
CREATE OR REPLACE FUNCTION public.job_visit_member_banned(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
     WHERE user_id = p_user
       AND ((ban_status IN ('banned', 'temp_banned', 'permanently_banned')
             AND (ban_status <> 'temp_banned' OR auto_suspended_until IS NULL OR auto_suspended_until > now()))
            OR under_13_blocked_at IS NOT NULL)
  )
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_member_banned(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_visit_member_banned(uuid) TO service_role;

-- Either of the two blocked the other (read directly: are_users_blocked answers NULL to a caller outside the pair,
-- and the sweep runs with no caller).
CREATE OR REPLACE FUNCTION public.job_visit_pair_blocked(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks b
     WHERE (b.blocker_id = p_a AND b.blocked_id = p_b) OR (b.blocker_id = p_b AND b.blocked_id = p_a)
  )
$fn$;
REVOKE ALL ON FUNCTION public.job_visit_pair_blocked(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_visit_pair_blocked(uuid, uuid) TO service_role;

-- ── request_job_visit: the Helpr asks to see the job ───────────────────────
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
         j.date_needed, j.date_window_end, j.start_time, j.expires_at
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
          format('%s wants to see "%s" before quoting. Pick a time that works, suggest another, or say no.',
                 public.job_visit_first_name(v_uid, 'A Helpr'), COALESCE(NULLIF(btrim(v_job.title), ''), 'your job')),
          'job_updates', '/jobs/' || v_job.id::text);

  RETURN jsonb_build_object('visit_id', v_id, 'status', 'requested');
END;
$fn$;

-- ── answer_job_visit: the poster accepts / suggests / declines; the Helpr answers a suggested time ──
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
  SELECT j.id, j.title, j.customer_id, j.status INTO v_job FROM public.jobs j WHERE j.id = v_row.job_id FOR UPDATE;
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

-- ── cancel_job_visit: either side cancels an active visit ──────────────────
CREATE OR REPLACE FUNCTION public.cancel_job_visit(p_visit_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_row record;
  v_job record;
  v_poster boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT v.job_id INTO v_row FROM public.job_visits v WHERE v.id = p_visit_id;
  IF v_row.job_id IS NULL THEN
    RAISE EXCEPTION 'visit_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT j.id, j.title, j.customer_id INTO v_job FROM public.jobs j WHERE j.id = v_row.job_id FOR UPDATE;
  SELECT v.* INTO v_row FROM public.job_visits v WHERE v.id = p_visit_id FOR UPDATE;
  v_poster := v_uid IS NOT DISTINCT FROM v_job.customer_id;
  IF NOT v_poster AND v_uid IS DISTINCT FROM v_row.helper_id THEN
    RAISE EXCEPTION 'visit_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Cancelling is always allowed to a party (a banned or blocked member may still call a visit off).
  IF v_row.status NOT IN ('requested', 'suggested', 'accepted') THEN
    RETURN jsonb_build_object('status', v_row.status, 'changed', false);
  END IF;
  UPDATE public.job_visits SET status = 'cancelled', cancelled_by = v_uid, updated_at = now() WHERE id = v_row.id;
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (CASE WHEN v_poster THEN v_row.helper_id ELSE v_job.customer_id END, v_job.id, 'Visit cancelled',
          CASE WHEN v_poster
               THEN format('%s cancelled your visit to see "%s".', public.job_visit_first_name(v_uid, 'The person who posted it'),
                           COALESCE(NULLIF(btrim(v_job.title), ''), 'the job'))
               ELSE format('%s cancelled their visit to see "%s".', public.job_visit_first_name(v_uid, 'The Helpr'),
                           COALESCE(NULLIF(btrim(v_job.title), ''), 'your job')) END,
          'job_updates', '/jobs/' || v_job.id::text);
  RETURN jsonb_build_object('status', 'cancelled', 'changed', true);
END;
$fn$;

-- ── get_job_visits: the visits on a job the caller may see, with names; the street only for an accepted visit ──
CREATE OR REPLACE FUNCTION public.get_job_visits(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_poster boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT j.id, j.customer_id, j.status, j.location INTO v_job FROM public.jobs j WHERE j.id = p_job_id;
  IF v_job.id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  v_poster := v_uid IS NOT DISTINCT FROM v_job.customer_id;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', v.id,
             'job_id', v.job_id,
             'helper_id', v.helper_id,
             'helper_first', public.job_visit_first_name(v.helper_id, 'A Helpr'),
             'poster_id', v_job.customer_id,
             'poster_first', public.job_visit_first_name(v_job.customer_id, 'The person who posted it'),
             'slots', (SELECT jsonb_agg(jsonb_build_object('at', s, 'label', public.job_visit_label(s),
                                                            'local', to_char(s AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD HH24:MI'))
                                         ORDER BY s) FROM unnest(v.slots) s),
             -- Contact details in the Helpr's note are masked for the poster, as job text is for others (authz review 12-09).
             'note', CASE WHEN v_poster THEN public.mask_guest_contact(v.note) ELSE v.note END,
             'status', v.status,
             'suggested_at', v.suggested_at,
             'suggested_label', CASE WHEN v.suggested_at IS NOT NULL THEN public.job_visit_label(v.suggested_at) END,
             'visit_at', v.visit_at,
             'visit_label', CASE WHEN v.visit_at IS NOT NULL THEN public.job_visit_label(v.visit_at) END,
             'cancelled_by', v.cancelled_by,
             'created_at', v.created_at,
             -- Owner rule (FTU-1450, 11-20): the street only once the visit is accepted, and only while the job is
             -- open; to the poster it is their own address. Never in a requested, suggested or ended visit.
             -- authz review 12-09: and never across a block or to/from a banned member.
             'address', CASE WHEN v.status = 'accepted' AND v_job.status::text = 'open'
                              AND (v_poster OR v.helper_id = v_uid)
                              AND NOT public.job_visit_pair_blocked(v_job.customer_id, v.helper_id)
                              AND NOT public.job_visit_member_banned(v.helper_id)
                              AND NOT public.job_visit_member_banned(v_job.customer_id) THEN v_job.location END
           ) ORDER BY v.created_at DESC)
      FROM public.job_visits v
     WHERE v.job_id = v_job.id
       AND (v_poster OR v.helper_id = v_uid)
       -- The poster's list: what is live, and each Helpr's latest ended one for a week (so a cancel is explained).
       AND (v.status IN ('requested', 'suggested', 'accepted') OR v.updated_at > now() - interval '7 days')
  ), '[]'::jsonb);
END;
$fn$;

REVOKE ALL ON FUNCTION public.request_job_visit(uuid, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_job_visit(uuid, text[], text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.answer_job_visit(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.answer_job_visit(uuid, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancel_job_visit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_job_visit(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_job_visits(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_job_visits(uuid) TO authenticated, service_role;

-- ── The job leaving 'open' closes its active visits ────────────────────────
CREATE OR REPLACE FUNCTION public.close_job_visits_on_job_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_row record;
BEGIN
  IF NEW.status::text = 'open' OR NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  FOR v_row IN
    UPDATE public.job_visits
       SET status = 'closed', updated_at = now()
     WHERE job_id = NEW.id AND status IN ('requested', 'suggested', 'accepted')
    RETURNING id, helper_id, visit_at
  LOOP
    -- An accepted visit still ahead: tell the Helpr not to come (never the Helpr who just got the job).
    IF v_row.visit_at IS NOT NULL AND v_row.visit_at > now() AND v_row.helper_id IS DISTINCT FROM NEW.helper_id THEN
      INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
      VALUES (v_row.helper_id, NEW.id, 'Visit called off',
              format('"%s" isn''t open anymore, so your visit on %s is off. Don''t go.',
                     COALESCE(NULLIF(btrim(NEW.title), ''), 'The job'), public.job_visit_label(v_row.visit_at)),
              'job_updates', '/jobs/' || NEW.id::text);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.close_job_visits_on_job_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_close_job_visits_on_job_change ON public.jobs;
CREATE TRIGGER trg_close_job_visits_on_job_change
  AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.close_job_visits_on_job_change();

-- ── A block closes the pair's live visits (authz review 12-09; as 20261111195156 closes Declutter offers) ──
CREATE OR REPLACE FUNCTION public.close_job_visits_on_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  -- Silent: a block never tells the other person.
  UPDATE public.job_visits v
     SET status = 'closed', updated_at = now()
    FROM public.jobs j
   WHERE j.id = v.job_id
     AND v.status IN ('requested', 'suggested', 'accepted')
     AND ((v.helper_id = NEW.blocker_id AND j.customer_id = NEW.blocked_id)
          OR (v.helper_id = NEW.blocked_id AND j.customer_id = NEW.blocker_id));
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.close_job_visits_on_block() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_close_job_visits_on_block ON public.user_blocks;
CREATE TRIGGER trg_close_job_visits_on_block
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.close_job_visits_on_block();

-- ── Reminder: 2 hours before an accepted visit, to both (switchable, ON by default) ──
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS remind_job_visit boolean NOT NULL DEFAULT true;

INSERT INTO public.job_reminder_types AS t (kind, label, description, always_on, pref_column, match_type, match_title, match_message_like, sort_order) VALUES
  ('job_visit', 'Job visit', '2 hours before a visit to see a job, for you and the other person.', false, 'remind_job_visit', 'job_updates', 'Visit in 2 hours', NULL, 145)
ON CONFLICT (kind) DO NOTHING;

CREATE OR REPLACE FUNCTION public.sweep_job_visit_reminders(p_now timestamptz DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_now timestamptz := COALESCE(p_now, now());
  rec record;
  v_claimed integer;
  v_sent integer := 0;
BEGIN
  FOR rec IN
    SELECT v.id AS visit_id, v.visit_at, v.helper_id, j.id AS job_id, j.title, j.customer_id, k.kind
      FROM public.job_visits v
      JOIN public.jobs j ON j.id = v.job_id
      CROSS JOIN LATERAL (VALUES ('two_hours_helpr'), ('two_hours_poster')) AS k(kind)
     WHERE v.status = 'accepted'
       AND j.status::text = 'open'
       AND j.customer_id IS NOT NULL
       -- 2 hours before, up to 35 minutes late: every visit falls in at least two runs (cron 12-59/15), so a run
       -- that skipped a locked job row (SKIP LOCKED below) or ran late still leaves one (authz review 12-09).
       AND v_now >= v.visit_at - interval '2 hours'
       AND v_now < v.visit_at - interval '85 minutes'
       AND NOT public.job_visit_pair_blocked(j.customer_id, v.helper_id)
       AND NOT public.job_visit_member_banned(v.helper_id)
       AND NOT public.job_visit_member_banned(j.customer_id)
       AND NOT EXISTS (SELECT 1 FROM public.job_visit_reminder_sends s WHERE s.visit_id = v.id AND s.kind = k.kind)
     ORDER BY v.visit_at
     LIMIT 300
     -- The job's status decides the send: held while we write, so a cancel cannot land between (race class).
     FOR SHARE OF j SKIP LOCKED
  LOOP
    INSERT INTO public.job_visit_reminder_sends (visit_id, kind, sent_at)
    VALUES (rec.visit_id, rec.kind, v_now)
    ON CONFLICT (visit_id, kind) DO NOTHING;
    GET DIAGNOSTICS v_claimed = ROW_COUNT;
    CONTINUE WHEN v_claimed = 0;
    -- A member who turned the Job visit reminder off gets no row (trg_notifications_reminder_choice).
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (
      CASE WHEN rec.kind = 'two_hours_helpr' THEN rec.helper_id ELSE rec.customer_id END,
      rec.job_id, 'Visit in 2 hours',
      CASE WHEN rec.kind = 'two_hours_helpr'
           THEN format('You''re seeing "%s" today at %s. The address is on the job page.', COALESCE(NULLIF(btrim(rec.title), ''), 'the job'),
                       to_char(rec.visit_at AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM'))
           ELSE format('%s comes to see "%s" today at %s.', public.job_visit_first_name(rec.helper_id, 'A Helpr'),
                       COALESCE(NULLIF(btrim(rec.title), ''), 'your job'), to_char(rec.visit_at AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')) END,
      'job_updates', '/jobs/' || rec.job_id::text
    );
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_job_visit_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_job_visit_reminders(timestamptz) TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('sweep-job-visit-reminders', interval '30 minutes',
            'Owner 12-09: a visit to see a job gets a reminder 2 hours before, to the Helpr and the poster.',
            'exempt', 'Almost every run finds no visit at the 2-hour edge: nothing to send is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('sweep-job-visit-reminders', '12-59/15 * * * *',
      $c$SELECT public.cron_record_work('sweep-job-visit-reminders', to_jsonb(public.sweep_job_visit_reminders()));$c$);
  END IF;
END
$do$;

-- ── Emailed under Job updates (push follows the job_updates category already) ──
CREATE OR REPLACE FUNCTION public.jobs_notice_email_type(p_type text, p_title text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Hired and paid (Payments / Financial alerts: the row's own type).
    -- CHANGED 20261207154035 (FTU-0567): the Helpr's hired notice is titled 'You''re booked' (was 'Job funded').
    WHEN p_type = 'financial_alerts' AND p_title IN ('You''re booked', 'Payout released', 'You received a tip!') THEN p_type
    WHEN p_type = 'financial_alerts' AND p_title LIKE '% tipped you %' THEN p_type
    WHEN p_type IN ('payment', 'info') AND p_title IN ('Job approved!', 'Job complete', 'Helpr support approved your job', 'Job completed!') THEN p_type
    -- The poster cancelled (poster_cancel_job: 'payment' when the Helpr is paid for their time, else 'job_updates').
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN p_type
    -- A dispute opened (the parties' copies; 'A dispute was opened' is filed under job_updates before insert).
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Revision deadline passed: dispute opened') THEN 'job_updates'
    -- Reschedule asked, answered, withdrawn, not applied, unanswered.
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('New date or time requested', 'New date or time accepted',
      'New date or time declined', 'New date or time not possible', 'Offer to come back not answered in time',
      'Date or time request withdrawn', 'New date or time not applied', 'Your new time wasn''t answered') THEN 'job_updates'
    -- The start passed with no check-in; the last chance to approve.
    WHEN p_type = 'work_status' AND p_title IN ('Start time passed', 'Job day ended', 'Please review the work') THEN 'work_status'
    -- Continue-day check-ins (continue_day_check_in: the Helpr's first name leads the title).
    WHEN p_type = 'job_updates' AND (p_title LIKE '% is on the way back' OR p_title LIKE '% is back at the job'
                                     OR p_title LIKE '% started working again') THEN 'job_updates'
    -- CHANGED 20261108214605 (owner #4): a missed continue day, told to the other side.
    WHEN p_type = 'job_updates' AND p_title IN ('Reported: didn''t come back', 'Your Helpr can''t come back') THEN 'job_updates'
    -- CHANGED 20261209214119 (JOB-610): the Helpr is running late, with the new arrival time in the words.
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'job_updates'
    -- CHANGED 20261209235000 (owner 12-09, job visits): every visit notice, both ways, and the 2-hour reminder.
    WHEN p_type = 'job_updates' AND p_title IN ('Visit request', 'Visit confirmed', 'New visit time suggested',
      'Visit request declined', 'Visit time declined', 'Visit cancelled', 'Visit called off', 'Visit in 2 hours') THEN 'job_updates'
    -- CHANGED 20261203183925 (JOB-371): review-nag-cron's two reminders, emailed under the Reviews switch.
    WHEN p_type = 'review' AND p_title IN ('How was your experience?', 'Last reminder — how was your experience?') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!') THEN 'new_offers'
    -- CHANGED 20261203220649 (JOB-237): the day-before confirm, the confirm reminder, the Nudge, the Helpr's
    -- "Job reposted ... Don't go" and the poster's T-12h alert, under Job updates. Matched on the type each row
    -- carries once the BEFORE INSERT triggers ran ('Your Helpr hasn''t confirmed yet' is refiled to job_updates).
    WHEN p_type IN ('job_update', 'job_updates', 'warning') AND p_title IN ('Still on for tomorrow?',
      'Confirm you''ll be there', 'Please confirm', 'Job reposted', 'Your Helpr hasn''t confirmed yet') THEN 'job_updates'
    -- CHANGED 20261203220649 (JOB-237): the start reminders (sweep_helpr_start_reminders, Starting soon), under Work
    -- status. A switchable reminder the member turned off is never written (trg_notifications_reminder_choice), so
    -- it is never emailed either.
    WHEN p_type = 'job_update' AND p_title IN ('Starting soon', 'Your job starts in 2 hours', 'You have a job today',
      'Time to head out') THEN 'work_status'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
