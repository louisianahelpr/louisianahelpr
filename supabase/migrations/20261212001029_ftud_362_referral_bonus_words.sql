-- FTUD-362 / FTUD-363 (Declutter first-time-user audit 2026-12-11): the referral bonus notice said "finished a job
-- or a Declutter sale or purchase, so you each earned a $5 credit!". "Finished a purchase" did not say when a purchase
-- counts (referral_member_has_completed_job: the order handed over, items above $0, so free items never count), and
-- "credit" read like store credit when the $5 is cash out to the bank (Referrals: "Cash out to your bank").
--
-- Only the two notices' words change: "... sale or purchase that was picked up or delivered, so you each earned $5
-- cash!". The body is 20261121035500's referral_settle_for, restated as it is live (prod prosrc md5
-- b76339eb9b9b0f45d3393a12bf9acc0a, read-only check 2026-12-11, which still carries the old words). Same credit rows,
-- reasons, amounts, link and one-per-reason index; the trigger functions that call it are unchanged.
-- Spanish: supabase/functions/_shared/noticeEs.ts matches both new messages.
-- Proof: src/test/pglite/ftud362ReferralWords.pglite.mjs (applies 3x; RED with NEW_MIGRATION=skip).
-- Replay-safe: CREATE OR REPLACE only; the function exists since 20261027201034.

CREATE OR REPLACE FUNCTION public.referral_settle_for(p_user uuid, p_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ref RECORD;
  v_new int;
BEGIN
  IF p_user IS NULL THEN RETURN; END IF;
  FOR v_ref IN
    SELECT r.referrer_id, r.referred_id, r.referral_code_id
      FROM public.referrals r
     WHERE (r.referred_id = p_user OR r.referrer_id = p_user)
       AND r.referrer_id IS NOT NULL AND r.referred_id IS NOT NULL
  LOOP
    CONTINUE WHEN NOT (public.referral_member_has_completed_job(v_ref.referrer_id)
                       AND public.referral_member_has_completed_job(v_ref.referred_id));
    INSERT INTO public.referral_credits (user_id, amount, reason, referral_code_id, referred_user_id)
    VALUES (v_ref.referred_id, 5, 'first_job_bonus', v_ref.referral_code_id, v_ref.referrer_id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
    IF v_new > 0 THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (v_ref.referred_id, 'Referral bonus earned!',
              'You and the friend who invited you have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!', 'payment', '/profile?tab=referral', p_job_id);
    END IF;
    INSERT INTO public.referral_credits (user_id, amount, reason, referral_code_id, referred_user_id)
    VALUES (v_ref.referrer_id, 5, 'referrer_bonus', v_ref.referral_code_id, v_ref.referred_id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_new = ROW_COUNT;
    IF v_new > 0 THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (v_ref.referrer_id, 'Referral bonus earned!',
              'You and the friend you invited have both finished a job or a Declutter sale or purchase that was picked up or delivered, so you each earned $5 cash!', 'payment', '/profile?tab=referral', p_job_id);
    END IF;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.referral_settle_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_settle_for(uuid, uuid) TO service_role;
