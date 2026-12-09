-- Fix queue 12-03, packet Q3-36 (review round).
--
-- FTU-1633: a ban-review case (user_violations.action_taken =
-- 'pending_ban_review') opens with a 7-day restriction. The expiry sweep used
-- to lift that restriction when the 7 days ran out and tell the member
-- 'Your account is open again' while the case was still open, so an admin
-- could permanently ban them days after they were told they were back. The
-- sweep now skips anyone with an open case: their end date moves out one day
-- (so the app and every expiry carve-out keep the restriction on), they get
-- one 'Your pause is still on' notice per case, and the lift waits for the
-- admin's decision (admin-user-actions confirm_message_ban /
-- dismiss_message_ban_review). Everyone else is released exactly as before.
-- Restated from 20261204003000_account_reopened_one_notice.sql.
--
-- Because that held end date moves every day, nobody reads it as a date:
--   * the sweep records the ORIGINAL end once on the open case
--     (user_violations.review_due_at), and the admin's ban-review card reads
--     that, so an overdue case says 'Past due since <original end>';
--   * my_ban_review_is_open() tells the signed-in member (auth.uid() only,
--     a boolean, nothing else) that their case is open, and AccountBanned /
--     StrikeBanner say 'Our team is still looking at your account' in place
--     of 'Suspended until <date>'.
--
-- FTU-1636: admin_apply_account_action let 'warning' / 'formal_warning' /
-- 'final_warning' / 'suspension' lower a banned standing (and 'temporary'
-- re-date a permanent ban into a timed one), which let the member back in.
-- It now refuses those with 'already_banned'; lifting the ban is its own
-- action. Restated from
-- 20261103230126_q2390_refund_answers_admin_decisions_payout_arrival_ban_not_found_is_404.sql.
--
-- Proof: node src/test/pglite/banReviewHoldsRestriction.pglite.mjs

ALTER TABLE public.user_violations ADD COLUMN IF NOT EXISTS review_due_at timestamptz;
COMMENT ON COLUMN public.user_violations.review_due_at IS
  'FTU-1633: on an open pending_ban_review case, when its restriction first ran out (set once by sweep_expired_auto_bans). The admin decision is due by then.';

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
  RETURN released;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_expired_auto_bans', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'released_before_failure', released));
  RETURN released;
END;
$$;
REVOKE ALL ON FUNCTION public.sweep_expired_auto_bans() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_apply_account_action(
  p_user_id uuid,
  p_admin_id uuid,
  p_action text,
  p_reason text,
  p_suspended_until timestamptz DEFAULT NULL,
  p_record_strike boolean DEFAULT true
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old     text;
  v_status  text;
  v_until   timestamptz;
  v_reason  text := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Admin action');
  v_ban_row boolean := false;
  v_lift    jsonb;
BEGIN
  IF p_admin_id IS NULL OR NOT COALESCE(public.has_role(p_admin_id, 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p_user_id = p_admin_id THEN
    RAISE EXCEPTION 'self_action' USING ERRCODE = '22023';
  END IF;
  -- warning / temporary / permanent: BanDialog. formal_warning /
  -- final_warning / suspension: the three strikes of admin-user-actions'
  -- formal_warning (no user_bans row; the suspension is 7 days).
  IF p_action IS NULL OR p_action NOT IN ('warning', 'temporary', 'permanent',
                                          'formal_warning', 'final_warning', 'suspension') THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;
  IF p_action IN ('temporary', 'suspension')
     AND (p_suspended_until IS NULL OR p_suspended_until <= now() OR p_suspended_until > now() + interval '366 days') THEN
    RAISE EXCEPTION 'invalid_suspension_end' USING ERRCODE = '22023';
  END IF;

  -- One action per account at a time; a ladder strike or another admin waits.
  SELECT p.ban_status, p.auto_suspended_until INTO v_old, v_until
    FROM public.profiles p WHERE p.user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ban_settlement_queue r
              WHERE r.user_id = p_user_id AND r.review_state = 'open') THEN
    RAISE EXCEPTION 'ban_review_open'
      USING ERRCODE = '42501',
            HINT = 'This account is under a ban settlement review. Confirm or lift it in the fraud console.';
  END IF;

  -- FTU-1636: a warning or a 7-day strike suspension never lowers or re-dates
  -- a ban, and a temporary ban never shortens a permanent one. Lifting the
  -- ban is its own action; nothing is written here.
  IF (COALESCE(v_old, 'active') IN ('banned', 'temp_banned', 'permanently_banned')
      AND p_action IN ('warning', 'formal_warning', 'final_warning', 'suspension'))
     OR (v_old = 'permanently_banned' AND p_action = 'temporary') THEN
    RAISE EXCEPTION 'already_banned'
      USING ERRCODE = '22023',
            HINT = 'This account is already banned. Lift the ban first if you want to warn instead.';
  END IF;

  v_status := CASE p_action WHEN 'warning' THEN 'final_warning'
                            WHEN 'final_warning' THEN 'final_warning'
                            WHEN 'formal_warning' THEN 'warned'
                            WHEN 'temporary' THEN 'temp_banned'
                            WHEN 'suspension' THEN 'temp_banned'
                            ELSE 'permanently_banned' END;
  -- A warning leaves the suspension end alone (as the admin tools always did).
  v_until := CASE WHEN p_action IN ('temporary', 'suspension') THEN p_suspended_until
                  WHEN p_action = 'permanent' THEN NULL
                  ELSE v_until END;

  -- The ban row before the standing: the profile update's
  -- trg_retain_ban_on_ban reads the newest active user_bans row for the
  -- retained reason and type. Any refusal below rolls this back with it.
  IF p_action = 'temporary' THEN
    INSERT INTO public.user_bans (user_id, ban_type, reason, banned_by, expires_at)
    VALUES (p_user_id, 'temporary', v_reason, p_admin_id, p_suspended_until);
    v_ban_row := true;
  ELSIF p_action = 'permanent'
        AND NOT EXISTS (SELECT 1 FROM public.user_bans b
                         WHERE b.user_id = p_user_id AND b.ban_type = 'permanent' AND b.is_active) THEN
    INSERT INTO public.user_bans (user_id, ban_type, reason, banned_by)
    VALUES (p_user_id, 'permanent', v_reason, p_admin_id);
    v_ban_row := true;
  END IF;

  -- Kept from the earlier definition: a change of standing out of a ban ends a
  -- CONFIRMED review the way set_ban_status always did. Since FTU-1636 no
  -- action here moves out of a ban (already_banned above), so this is a
  -- backstop only.
  IF COALESCE(v_old, 'active') IN ('banned', 'temp_banned', 'permanently_banned')
     AND v_status NOT IN ('banned', 'temp_banned', 'permanently_banned') THEN
    v_lift := public.lift_ban_settlement_review(p_user_id, p_admin_id, v_status);
    IF COALESCE((v_lift ->> 'lifted')::boolean, false) THEN
      v_status := v_lift ->> 'ban_status';
      v_until := (v_lift ->> 'suspended_until')::timestamptz;
    END IF;
  END IF;

  -- Never as a ladder write (that would keep the old standing silently).
  PERFORM set_config('app.trusted_ladder_write', 'off', true);
  UPDATE public.profiles
     SET ban_status = v_status, auto_suspended_until = v_until
   WHERE user_id = p_user_id;

  IF p_record_strike THEN
    INSERT INTO public.user_violations (user_id, violation_type, description, action_taken, reported_by)
    VALUES (p_user_id,
            CASE WHEN p_action IN ('temporary', 'permanent') THEN 'admin_action' ELSE 'admin_warning' END,
            v_reason,
            CASE p_action WHEN 'warning' THEN 'warning' WHEN 'formal_warning' THEN 'warning'
                          WHEN 'final_warning' THEN 'final_warning' WHEN 'suspension' THEN 'suspension'
                          WHEN 'temporary' THEN 'temp_ban' ELSE 'permanent_ban' END,
            p_admin_id);
    -- The strike's ladder trigger turned this on for the rest of the transaction.
    PERFORM set_config('app.trusted_ladder_write', 'off', true);
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
  VALUES (p_admin_id, 'set_ban_status', p_user_id::text, 'user',
          jsonb_build_object('ban_status', v_status, 'auto_suspended_until', v_until,
                             'action', p_action, 'ban_row_written', v_ban_row,
                             'strike_recorded', p_record_strike, 'previous_ban_status', v_old));

  RETURN jsonb_build_object('ban_status', v_status, 'suspended_until', v_until,
                            'ban_row_written', v_ban_row,
                            'state_changed', v_ban_row OR v_old IS DISTINCT FROM v_status);
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_apply_account_action(uuid, uuid, text, text, timestamp with time zone, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_apply_account_action(uuid, uuid, text, text, timestamp with time zone, boolean) TO service_role;

-- FTU-1633: is the signed-in member's own ban-review case open? A boolean for
-- auth.uid() only, so AccountBanned / StrikeBanner can drop the moving held
-- date. No argument; a caller with no uid gets false.
CREATE OR REPLACE FUNCTION public.my_ban_review_is_open()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_violations v
     WHERE v.user_id = v_uid
       AND v.action_taken = 'pending_ban_review'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_ban_review_is_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_ban_review_is_open() TO authenticated;
