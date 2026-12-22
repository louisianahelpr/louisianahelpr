-- FTU-1652 (owner, Dec 22): a final warning ends after 90 days with no new strike.
--
-- profiles.ban_status = 'final_warning' had no end: one mistake kept the
-- banner up for good. The end is 90 days after the member's newest strike
-- (user_violations). A row that is not a strike does not restart the clock: a
-- forgiven Elite strike, a review our team dismissed, or the low-rating note.
-- A member with an open ban review, or a warning with no strike row to count
-- from, has no end date and keeps the warning.
--
--   * final_warning_ends_at(uuid): the one rule, server only.
--   * my_final_warning_until(): the signed-in member's own date, for the banner.
--   * sweep_expired_auto_bans(): also ends the warnings that are due, and says so.
--     Restated from 20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql.
--
-- Strikes themselves are not erased: the ladders still count them.
--
-- Proof: node src/test/pglite/finalWarningEnds.pglite.mjs

CREATE OR REPLACE FUNCTION public.final_warning_ends_at(p_user_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT CASE
           WHEN bool_or(COALESCE(v.action_taken, '') = 'pending_ban_review') THEN NULL
           ELSE max(v.created_at) FILTER (
                  WHERE COALESCE(v.action_taken, '') NOT IN ('forgiven_elite_shield', 'review_dismissed')
                    AND v.violation_type <> 'low_ratings'
                ) + interval '90 days'
         END
    FROM public.user_violations v
   WHERE v.user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.final_warning_ends_at(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_final_warning_until()
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT public.final_warning_ends_at(p.user_id)
    FROM public.profiles p
   WHERE p.user_id = auth.uid()
     AND p.ban_status = 'final_warning';
$$;
REVOKE ALL ON FUNCTION public.my_final_warning_until() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_final_warning_until() TO authenticated;

CREATE OR REPLACE FUNCTION public.sweep_expired_auto_bans()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rec RECORD;
  released integer := 0;
  v_case_opened timestamptz;
BEGIN
  FOR rec IN
    SELECT user_id, auto_suspended_until, COALESCE(NULLIF(full_name, ''), email, 'A user') AS label
    FROM public.profiles
    WHERE ban_status = 'temp_banned'
      AND auto_suspended_until IS NOT NULL
      AND auto_suspended_until < NOW()
    LIMIT 200
  LOOP
    BEGIN
      -- FTU-1633: an open ban-review case keeps the restriction on until an
      -- admin decides it. Never 'open again' while the case is open.
      SELECT min(v.created_at) INTO v_case_opened
        FROM public.user_violations v
       WHERE v.user_id = rec.user_id
         AND v.action_taken = 'pending_ban_review';

      IF v_case_opened IS NOT NULL THEN
        -- The original end, once: the admin's card says how overdue the
        -- decision is from this, never from the moving column below.
        UPDATE public.user_violations
           SET review_due_at = rec.auto_suspended_until
         WHERE user_id = rec.user_id
           AND action_taken = 'pending_ban_review'
           AND review_due_at IS NULL;

        UPDATE public.profiles
           SET auto_suspended_until = NOW() + interval '1 day'
         WHERE user_id = rec.user_id
           AND ban_status = 'temp_banned'
           AND auto_suspended_until IS NOT NULL
           AND auto_suspended_until < NOW();

        IF NOT EXISTS (
          SELECT 1 FROM public.notifications n
           WHERE n.user_id = rec.user_id
             AND n.title = 'Your pause is still on'
             AND n.created_at >= v_case_opened
        ) THEN
          INSERT INTO public.notifications (user_id, type, title, message, link, read)
          VALUES (
            rec.user_id,
            'warning',
            'Your pause is still on',
            'Our team is still looking at your account. We''ll message you as soon as it''s decided.',
            '/account-banned',
            false
          );
        END IF;
        CONTINUE;
      END IF;

      -- Q1324: names itself to finish_confirmed_ban_review_on_unban, the one
      -- caller-less unban allowed to close a confirmed review.
      PERFORM set_config('app.ban_expiry_sweep', 'on', true);
      UPDATE public.profiles
      SET ban_status = 'active',
          auto_suspended_until = NULL
      WHERE user_id = rec.user_id
        AND ban_status = 'temp_banned'
        AND auto_suspended_until IS NOT NULL
        AND auto_suspended_until < NOW();

      INSERT INTO public.notifications (user_id, type, title, message, link, read)
      VALUES (
        rec.user_id,
        'system_alert',
        'Your account is open again',
        'Your pause has ended. You can post, apply and message as usual.',
        '/home',
        false
      );

      released := released + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_expired_auto_bans', rec.user_id::text, SQLERRM,
        jsonb_build_object('user_id', rec.user_id));
      RAISE NOTICE 'sweep_expired_auto_bans: user % failed: %', rec.user_id, SQLERRM;
    END;
  END LOOP;

  -- FTU-1652: 90 days with no new strike ends a final warning. Not an unban,
  -- so it never claims to be the expiry of one.
  PERFORM set_config('app.ban_expiry_sweep', '', true);
  FOR rec IN
    SELECT p.user_id
      FROM public.profiles p
     WHERE p.ban_status = 'final_warning'
       AND public.final_warning_ends_at(p.user_id) <= now()
     LIMIT 200
  LOOP
    BEGIN
      -- Asked again under the row lock: a strike written meanwhile keeps it on.
      PERFORM 1 FROM public.profiles WHERE user_id = rec.user_id FOR UPDATE;
      UPDATE public.profiles
         SET ban_status = 'active'
       WHERE user_id = rec.user_id
         AND ban_status = 'final_warning'
         AND public.final_warning_ends_at(rec.user_id) <= now();
      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      INSERT INTO public.notifications (user_id, type, title, message, link, read)
      VALUES (
        rec.user_id,
        'system_alert',
        'Your final warning is over',
        'You went 90 days with no new strike, so your account is back in good standing. Thank you!',
        '/profile?tab=warnings',
        false
      );
      released := released + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_expired_auto_bans', rec.user_id::text, SQLERRM,
        jsonb_build_object('user_id', rec.user_id, 'phase', 'final_warning'));
      RAISE NOTICE 'sweep_expired_auto_bans: final warning of % failed: %', rec.user_id, SQLERRM;
    END;
  END LOOP;
  RETURN released;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_expired_auto_bans', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'released_before_failure', released));
  RETURN released;
END;
$$;
REVOKE ALL ON FUNCTION public.sweep_expired_auto_bans() FROM PUBLIC, anon, authenticated;
