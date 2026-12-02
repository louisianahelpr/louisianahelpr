-- A SUPPORT CANCEL TELLS THE HELPR "HELPR SUPPORT CANCELLED THIS JOB", NOT A
-- STAFF MEMBER'S FIRST NAME (walk 3, 2026-12-01, jobs-helpr finding 1).
--
-- What was broken: when support cancelled a hired job from the admin tools,
-- record_backout_notice filed the Helpr's notice as 'poster_cancelled' with
-- actor_name = the first name of whoever cancelled (jobs.cancelled_by). The
-- Helpr's card and email then read "<staff first name> cancelled this job.
-- Don't go." as if that person had posted the job. Measured on prod
-- 2026-12-01 (read-only): the notice for job b12077d2 is poster_cancelled with
-- actor_name 'Seed', and that job's cancelled_by is neither its poster nor its
-- Helpr.
--
-- The fix: in the cancel branch, when cancelled_by is set and is not the poster
-- (the branch already excludes the Helpr), the stored actor_name is the fixed
-- words 'Helpr support'. backout_notice_text() and the app's banner both print
-- actor_name, so both now read "Helpr support cancelled ... Don't go." with no
-- change to the kind list, the constraint or the app. The poster's own cancel
-- (first name) and a server cancel with no cancelled_by (the poster's name, as
-- before) are unchanged. Rows already filed are left as they are.
--
-- The body is the live definition (prod 2026-12-01, md5(prosrc)
-- 974625d7261f5d2c8422e9d7ceb0a629, equal to the newest file definition,
-- 20261103210601_banned_offeree_files_no_declined_notice.sql), verbatim plus
-- one variable, one assignment in the cancel branch and the IF around the name
-- lookup.
--
-- Replay-safe: CREATE OR REPLACE of a trigger function that exists since
-- 20261008205118; the trigger itself is untouched. Grants restated as
-- 20261103210601 left them (trigger function: nobody calls it directly).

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
BEGIN
  IF OLD.is_group_job IS TRUE OR OLD.parent_job_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  -- A10 (20261017073146): a setup job the Declutter seller's backing out
  -- cancelled is not the poster's cancel; declutter_refund_cancels_setup_jobs
  -- tells the Helpr itself, in the right words (lh-silent-failure review of
  -- c57d948d0 #2: this said "<poster> cancelled").
  IF COALESCE(current_setting('app.declutter_seller_fault_cancel', true), '') = 'on' THEN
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
     AND OLD.helper_id IS NOT NULL AND NEW.cancelled_by IS DISTINCT FROM OLD.helper_id THEN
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
  SELECT * INTO v_text FROM public.backout_notice_text(v_kind, v_actor_name, OLD.title);
  PERFORM public.send_backout_email(v_recipient, OLD.id, v_text.title, v_text.message, v_link);
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.record_backout_notice() FROM PUBLIC, anon, authenticated;

