-- FTU-1649: the expiry sweep writes the one shared "account open again" notice
-- (supabase/functions/_shared/accountReopenedNotice.ts): title
-- 'Your account is open again', body ending 'You can post, apply and message as
-- usual.', link /home. Restated from 20261006035830_ban_review_decides_standing.sql
-- (the newest CREATE of this function); only the notice's title, message and
-- link change. Proof: src/test/pglite/accountReopenedNotice.pglite.mjs.
CREATE OR REPLACE FUNCTION public.sweep_expired_auto_bans()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rec RECORD;
  released integer := 0;
BEGIN
  FOR rec IN
    SELECT user_id, COALESCE(NULLIF(full_name, ''), email, 'A user') AS label
    FROM public.profiles
    WHERE ban_status = 'temp_banned'
      AND auto_suspended_until IS NOT NULL
      AND auto_suspended_until < NOW()
    LIMIT 200
  LOOP
    BEGIN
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
  RETURN released;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_expired_auto_bans', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'released_before_failure', released));
  RETURN released;
END;
$$;
REVOKE ALL ON FUNCTION public.sweep_expired_auto_bans() FROM PUBLIC, anon, authenticated;
