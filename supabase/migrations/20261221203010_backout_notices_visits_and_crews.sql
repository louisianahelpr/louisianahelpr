-- Audit 12-21, JOB-419: the back-out contract (owner 2026-10-08, Q1575: red banner until Got It, an email, a repeat push
-- near the start) covers a series visit and a cancelled crew too. record_backout_notice returned NULL for both.
--
--   backout_notice_text(kind, actor, title, visit date)  NEW overload: a visit's words name its date, and a visit
--                                  nobody has is offered from the series card, not "open to everyone again".
--                                  No date = the three-argument text, unchanged.
--   record_backout_notice          (restated from 20261217110520_backout_notices_accept_rehire_ack_all.sql) visits file the same
--                                  kinds; a cancelled crew files one poster_cancelled per member who accepted.
--   sweep_backout_notice_reminders (restated from 20261209212000_q4_60_cancel_tracking_backout_rows.sql) the repeat push says the same words.
--
-- No backfill: only back-outs from now on. MONEY: none moves. AUTHZ: none changes (all three stay server only).
-- Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/backoutVisitsAndCrews.pglite.mjs; guard src/test/backoutBannerUntilGotIt.test.tsx.

CREATE OR REPLACE FUNCTION public.backout_notice_text(p_kind text, p_actor text, p_title text, p_visit_date date)
RETURNS TABLE (title text, message text)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  SELECT t.title,
         CASE
           WHEN p_visit_date IS NULL THEN t.message
           ELSE CASE p_kind
             WHEN 'offer_declined' THEN COALESCE(p_actor, 'The Helpr') || ' declined the ' || v.d || ' visit of "' || COALESCE(p_title, 'your job') || '". Offer that date to someone new.'
             WHEN 'offer_expired' THEN 'Your offer for the ' || v.d || ' visit of "' || COALESCE(p_title, 'your job') || '" expired without an answer. Offer that date to someone new.'
             WHEN 'helper_cancelled' THEN COALESCE(p_actor, 'Your Helpr') || ' cancelled the ' || v.d || ' visit of "' || COALESCE(p_title, 'your job') || '" and won''t be coming. Offer that date to someone new.'
             WHEN 'helper_unconfirmed' THEN COALESCE(p_actor, 'Your Helpr') || ' didn''t confirm the ' || v.d || ' visit of "' || COALESCE(p_title, 'your job') || '". Offer that date to someone new.'
             ELSE COALESCE(p_actor, 'The person who posted it') || ' cancelled the ' || v.d || ' visit of "' || COALESCE(p_title, 'the job') || '". Don''t go that day.'
           END
         END
    FROM public.backout_notice_text(p_kind, p_actor, p_title) AS t
   CROSS JOIN (SELECT to_char(p_visit_date, 'FMDy, FMMon FMDD') AS d) AS v;
$fn$;
REVOKE ALL ON FUNCTION public.backout_notice_text(text, text, text, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_backout_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_kind text;
  v_recipient uuid;
  v_actor uuid;
  v_actor_name text;
  v_link text;
  v_text record;
  v_support boolean := false;
  v_visit date;
  v_member uuid;
BEGIN
  -- CHANGED 20261221203010 (JOB-419): a series visit files the same notices as a one-off job; its words name the date.
  IF OLD.parent_job_id IS NOT NULL THEN
    v_visit := OLD.date_needed;
  END IF;
  -- A10 (20261017073146): a setup job the Declutter seller's backing out
  -- cancelled is not the poster's cancel; declutter_refund_cancels_setup_jobs
  -- tells the Helpr itself, in the right words (lh-silent-failure review of
  -- c57d948d0 #2: this said "<poster> cancelled").
  IF COALESCE(current_setting('app.declutter_seller_fault_cancel', true), '') = 'on' THEN
    RETURN NULL;
  END IF;

  -- ADDED 20261221203010 (JOB-419): a crew has no lead (Q407), so its cancel is read from the roster: every hired
  -- member who accepted gets "Don't go." and the email. A member leaving is told by its own functions (Q1409).
  IF OLD.is_group_job IS TRUE THEN
    IF NEW.status::text IS DISTINCT FROM 'cancelled' OR OLD.status::text NOT IN ('open', 'accepted', 'in_progress') THEN
      RETURN NULL;
    END IF;
    v_actor := COALESCE(NEW.cancelled_by, OLD.customer_id);
    IF NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.customer_id THEN
      v_actor_name := 'Helpr support';
    ELSE
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_actor_name
        FROM public.profiles p WHERE p.user_id = v_actor;
    END IF;
    SELECT * INTO v_text FROM public.backout_notice_text('poster_cancelled', v_actor_name, OLD.title, v_visit);
    FOR v_member IN
      SELECT g.helper_id
        FROM public.group_job_helpers g
       WHERE g.job_id = OLD.id
         AND g.helper_id IS NOT NULL
         AND g.helper_confirmed_at IS NOT NULL
         AND g.helper_id IS DISTINCT FROM NEW.cancelled_by
    LOOP
      INSERT INTO public.backout_notices (job_id, user_id, actor_name, backout_kind)
      VALUES (OLD.id, v_member, v_actor_name, 'poster_cancelled');
      PERFORM public.send_backout_email(v_member, OLD.id, v_text.title, v_text.message, '/jobs?job=' || OLD.id::text);
    END LOOP;
    RETURN NULL;
  END IF;

  IF OLD.helper_id IS NOT NULL AND NEW.helper_id IS NULL
     AND OLD.status::text IN ('accepted', 'in_progress') AND NEW.status::text = 'open' THEN
    -- The booked (or offered) Helpr is off the job and it reopened.
    v_recipient := OLD.customer_id;
    v_actor := OLD.helper_id;
    v_kind := CASE
      WHEN COALESCE(current_setting('app.repost_unconfirmed', true), '') = '1' THEN 'helper_unconfirmed'
      -- A2-B15: the poster reopened it themself (a no-show report, a block):
      -- nobody backed out on them, so they get no notice about their own act.
      WHEN auth.uid() IS NOT NULL AND auth.uid() = OLD.customer_id THEN NULL
      WHEN OLD.helper_confirmed_at IS NOT NULL THEN 'helper_cancelled'
      WHEN auth.uid() IS NOT DISTINCT FROM OLD.helper_id THEN 'offer_declined'
      ELSE 'offer_expired' END;
    IF v_kind IS NULL THEN
      RETURN NULL;
    END IF;
  ELSIF OLD.direct_offer_status = 'pending' AND NEW.direct_offer_status IN ('declined', 'expired')
     AND OLD.offered_to_helper_id IS NOT NULL
     -- Q2131: "<Helpr> declined your offer ... open to everyone again" only
     -- about a funded job (the notification row says "was declined." alone).
     AND public.job_payment_is_listed(NEW.payment_status) THEN
    -- Q2132: a ban's settlement closes a pending offer TO the banned account
    -- as 'declined'. The Helpr declined nothing; the poster's own notification
    -- ("can no longer use Louisiana Helpr, so the offer is closed") says what
    -- happened, so no "declined your offer" banner or email.
    IF NEW.direct_offer_status = 'declined' AND EXISTS (
         SELECT 1 FROM public.profiles bp
          WHERE bp.user_id = OLD.offered_to_helper_id
            AND bp.ban_status IN ('banned', 'permanently_banned')) THEN
      RETURN NULL;
    END IF;
    v_recipient := OLD.customer_id;
    v_actor := OLD.offered_to_helper_id;
    v_kind := CASE WHEN NEW.direct_offer_status = 'declined' THEN 'offer_declined' ELSE 'offer_expired' END;
  ELSIF NEW.status::text = 'cancelled' AND OLD.status::text IN ('accepted', 'in_progress')
     AND OLD.helper_id IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.helper_id
     -- JOB-437: only a Helpr who ACCEPTED is told "Don't go." (banner, email, 2-hourly pushes). An offeree who never
     -- answered already gets poster_cancel_job's "...before you accepted it" row.
     AND OLD.helper_confirmed_at IS NOT NULL THEN
    v_recipient := OLD.helper_id;
    v_actor := COALESCE(NEW.cancelled_by, OLD.customer_id);
    v_kind := 'poster_cancelled';
    -- Walk 3 (2026-12-01): somebody who is neither the poster nor the Helpr
    -- cancelled it (support, from the admin tools). The Helpr is told it was
    -- Helpr support, never the staff member's first name.
    v_support := NEW.cancelled_by IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.customer_id;
  ELSE
    RETURN NULL;
  END IF;

  IF v_recipient IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_support THEN
    v_actor_name := 'Helpr support';
  ELSE
    SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_actor_name
      FROM public.profiles p WHERE p.user_id = v_actor;
  END IF;

  INSERT INTO public.backout_notices (job_id, user_id, actor_name, backout_kind)
  VALUES (OLD.id, v_recipient, v_actor_name, v_kind);

  v_link := CASE WHEN v_recipient = OLD.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || OLD.id::text;
  SELECT * INTO v_text FROM public.backout_notice_text(v_kind, v_actor_name, OLD.title, v_visit);
  PERFORM public.send_backout_email(v_recipient, OLD.id, v_text.title, v_text.message, v_link);
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.record_backout_notice() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sweep_backout_notice_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_text record;
  v_sent integer := 0;
  v_link text;
  v_new uuid;
BEGIN
  -- A notice whose job closed after it was written has nothing left to say.
  PERFORM public.close_moot_backout_notices(NULL);

  FOR r IN
    SELECT n.id, n.user_id, n.backout_kind, n.actor_name, n.created_at AS notice_at, j.id AS job_id, j.title, j.customer_id,
           CASE WHEN j.parent_job_id IS NOT NULL THEN j.date_needed END AS visit_date
      FROM public.backout_notices n
      JOIN public.jobs j ON j.id = n.job_id
     WHERE n.acknowledged_at IS NULL
       AND public.backout_notice_applies(n.backout_kind, j.status::text)
       AND n.created_at < now() - interval '30 minutes'
       AND (n.last_push_at IS NULL OR n.last_push_at < now() - interval '2 hours')
       AND j.date_needed IS NOT NULL
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago'
           BETWEEN now() AND now() + interval '24 hours'
     FOR UPDATE OF n SKIP LOCKED
  LOOP
    SELECT * INTO v_text FROM public.backout_notice_text(r.backout_kind, r.actor_name, r.title, r.visit_date);
    v_link := CASE WHEN r.user_id = r.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || r.job_id::text;
    v_new := NULL;
    -- Every repeat is still a new row: its INSERT is what sends the push, the SMS and the email, unchanged.
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (r.user_id, v_text.title, v_text.message, 'warning', v_link)
    RETURNING id INTO v_new;
    -- CHANGED 20261209212000 (JOB-423): one bell row per back-out. The earlier identical rows of this notice go,
    -- so the bell keeps only the newest, unread, with the newest time.
    IF v_new IS NOT NULL THEN
      DELETE FROM public.notifications o
       WHERE o.user_id = r.user_id
         AND o.id <> v_new
         AND o.link IS NOT DISTINCT FROM v_link
         AND o.title IS NOT DISTINCT FROM v_text.title
         AND o.message IS NOT DISTINCT FROM v_text.message
         AND o.created_at >= r.notice_at - interval '1 minute';
    END IF;
    UPDATE public.backout_notices SET last_push_at = now() WHERE id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_backout_notice_reminders() FROM PUBLIC, anon, authenticated;
