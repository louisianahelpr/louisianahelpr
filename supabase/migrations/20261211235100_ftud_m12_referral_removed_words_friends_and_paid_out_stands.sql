-- Declutter first-time-user findings FTUD-193, FTUD-194, FTUD-195 (fix lane M12, 12-11).
--
-- FTUD-193: "Referral bonus removed" had one message for everyone: "The Declutter sale that earned your $5 referral
--   credit was refunded". The member whose own order was refunded and the member whose FRIEND's order was refunded got
--   the same words, and neither was told what to do. Now two versions, in the member's language (profiles.language):
--     * the order was the member's own: "Your Declutter purchase was refunded, so your $5 referral credit was removed..."
--       (or "A Declutter sale of yours was refunded..." for the seller);
--     * the order was the friend's: "<Friend>'s Declutter order was refunded, so your $5 referral credit is on hold
--       until they finish a job or another Declutter sale or purchase." (referral_settle_for pays it again then.)
-- FTUD-195: a bonus already cashed out to the member's bank was written to error_logs for staff "to settle by hand",
--   and the member was never told. Decision (the finding's first fix): a paid-out $5 stands. Nothing is taken back and
--   staff are not asked to chase it; an 'info' row (source referral_bonus_paid_out_stands) keeps a record.
-- FTUD-194: the Referrals page had no per-friend status and no trace of a removed credit.
--   * referral_credit_removals (new): one dated row per credit taken back, readable by its member (RLS).
--   * referral_my_friends() (new, authenticated, caller-scoped): each friend the caller referred, with their first
--     name, when they joined, and one status: earned / removed / waiting_you / waiting_them / joined.
--
-- referral_unsettle_for is restated from its newest definition (20261130030445); only lines marked CHANGED differ.
-- MONEY: no amount changes; an unredeemed credit is still deleted exactly as before.
-- REPLAY-SAFE: CREATE TABLE / INDEX IF NOT EXISTS, DROP POLICY IF EXISTS, CREATE OR REPLACE.
-- Proof: src/test/pglite/referralRemovedWordsAndFriends.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE TABLE IF NOT EXISTS public.referral_credit_removals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id uuid,
  amount numeric NOT NULL DEFAULT 5,
  reason text NOT NULL,
  removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS referral_credit_removals_user_idx ON public.referral_credit_removals (user_id, removed_at DESC);
ALTER TABLE public.referral_credit_removals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS referral_credit_removals_read_own ON public.referral_credit_removals;
CREATE POLICY referral_credit_removals_read_own ON public.referral_credit_removals
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.referral_credit_removals FROM anon;
GRANT SELECT ON public.referral_credit_removals TO authenticated;

-- Q807: an account whose email is unconfirmed cannot write the new table either.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.referral_unsettle_for(p_a uuid, p_b uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ref RECORD;
  v_gone RECORD;
  v_paid RECORD;
  v_es boolean;   -- CHANGED FTUD-193
  v_friend text;  -- CHANGED FTUD-193
BEGIN
  IF p_a IS NULL AND p_b IS NULL THEN RETURN; END IF;
  -- Each pair once, even when the buyer and the seller are the two members of it (the $1 trade).
  FOR v_ref IN
    SELECT DISTINCT r.referrer_id, r.referred_id, r.referral_code_id
      FROM public.referrals r
     WHERE (r.referred_id IN (p_a, p_b) OR r.referrer_id IN (p_a, p_b))
       AND r.referrer_id IS NOT NULL AND r.referred_id IS NOT NULL
  LOOP
    -- Still earned (another sale or a job keeps both sides qualified): nothing to take back.
    CONTINUE WHEN (public.referral_member_has_completed_job(v_ref.referrer_id)
                   AND public.referral_member_has_completed_job(v_ref.referred_id)) IS TRUE;
    -- Not earned by this order either (the other side never qualified: an older rule, a job since reopened): this
    -- refund is not why, so it takes nothing back.
    CONTINUE WHEN ((v_ref.referrer_id IN (p_a, p_b) OR public.referral_member_has_completed_job(v_ref.referrer_id))
                   AND (v_ref.referred_id IN (p_a, p_b) OR public.referral_member_has_completed_job(v_ref.referred_id))) IS NOT TRUE;
    -- Never paid out: taken back, and the member is told.
    FOR v_gone IN
      DELETE FROM public.referral_credits c
       WHERE c.redeemed = false
         AND c.referral_code_id IS NOT DISTINCT FROM v_ref.referral_code_id
         AND ((c.user_id = v_ref.referred_id AND c.referred_user_id = v_ref.referrer_id AND c.reason = 'first_job_bonus')
           OR (c.user_id = v_ref.referrer_id AND c.referred_user_id = v_ref.referred_id AND c.reason = 'referrer_bonus'))
      RETURNING c.user_id, c.referred_user_id, c.amount, c.reason
    LOOP
      -- CHANGED FTUD-194: a dated trace the Referrals page shows.
      INSERT INTO public.referral_credit_removals (user_id, friend_id, amount, reason)
      VALUES (v_gone.user_id, v_gone.referred_user_id, v_gone.amount, v_gone.reason);
      -- CHANGED FTUD-193: whose order it was decides the words, in the member's language.
      SELECT p.language::text = 'es' INTO v_es FROM public.profiles p WHERE p.user_id = v_gone.user_id;
      v_es := COALESCE(v_es, false);
      IF v_gone.user_id = p_a THEN
        INSERT INTO public.notifications (user_id, title, message, type, link)
        VALUES (v_gone.user_id,
                CASE WHEN v_es THEN 'Se quitó el bono por referido' ELSE 'Referral bonus removed' END,
                CASE WHEN v_es
                     THEN 'Su compra en Declutter fue reembolsada, así que se quitó su crédito de $5 por referido. Puede ganarlo otra vez con otra compra o venta en Declutter, o con un trabajo.'
                     ELSE 'Your Declutter purchase was refunded, so your $5 referral credit was removed. You can earn it again with another Declutter purchase or sale, or a job.' END,
                'payment', '/profile?tab=referral');
      ELSIF v_gone.user_id = p_b THEN
        INSERT INTO public.notifications (user_id, title, message, type, link)
        VALUES (v_gone.user_id,
                CASE WHEN v_es THEN 'Se quitó el bono por referido' ELSE 'Referral bonus removed' END,
                CASE WHEN v_es
                     THEN 'Una venta suya en Declutter fue reembolsada, así que se quitó su crédito de $5 por referido. Puede ganarlo otra vez con otra venta o compra en Declutter, o con un trabajo.'
                     ELSE 'A Declutter sale of yours was refunded, so your $5 referral credit was removed. You can earn it again with another Declutter sale or purchase, or a job.' END,
                'payment', '/profile?tab=referral');
      ELSE
        -- Q2292: another member is named 'First L.' through member_display_name, never from full_name raw.
        SELECT public.member_display_name(p.full_name, NULL) INTO v_friend
          FROM public.profiles p WHERE p.user_id = v_gone.referred_user_id;
        INSERT INTO public.notifications (user_id, title, message, type, link)
        VALUES (v_gone.user_id,
                CASE WHEN v_es THEN 'Su bono por referido está en espera' ELSE 'Referral bonus on hold' END,
                CASE WHEN v_es
                     THEN format('El pedido de Declutter de %s fue reembolsado, así que su crédito de $5 por referido está en espera hasta que termine un trabajo u otra compra o venta en Declutter. No tiene que hacer nada.', COALESCE(v_friend, 'su amigo'))
                     ELSE format('%s''s Declutter order was refunded, so your $5 referral credit is on hold until they finish a job or another Declutter sale or purchase. You don''t need to do anything.', COALESCE(v_friend, 'Your friend')) END,
                'payment', '/profile?tab=referral');
      END IF;
    END LOOP;
    -- CHANGED FTUD-195: already cashed out (or a cash-out in flight): the $5 stands. Nothing is taken back and staff
    -- are not asked to settle it; an info row keeps the record.
    FOR v_paid IN
      SELECT c.id, c.user_id, c.amount, c.stripe_transfer_id
        FROM public.referral_credits c
       WHERE c.redeemed = true
         AND c.referral_code_id IS NOT DISTINCT FROM v_ref.referral_code_id
         AND ((c.user_id = v_ref.referred_id AND c.referred_user_id = v_ref.referrer_id AND c.reason = 'first_job_bonus')
           OR (c.user_id = v_ref.referrer_id AND c.referred_user_id = v_ref.referred_id AND c.reason = 'referrer_bonus'))
    LOOP
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('info',
              format('A referral bonus already paid out ($%s) was earned by a Declutter sale that was later refunded. It stands; nothing to do.', v_paid.amount),
              jsonb_build_object('source', 'referral_bonus_paid_out_stands', 'area', 'payouts', 'credit_id', v_paid.id::text),
              jsonb_build_object('user_id', v_paid.user_id::text, 'stripe_transfer_id', v_paid.stripe_transfer_id));
    END LOOP;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.referral_unsettle_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_unsettle_for(uuid, uuid) TO service_role;

-- FTUD-194: the caller's friends, one status each. Answers only for auth.uid().
CREATE OR REPLACE FUNCTION public.referral_my_friends()
RETURNS TABLE (friend_first_name text, joined_at timestamptz, status text, status_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH me AS (SELECT auth.uid() AS id),
  mine AS (
    SELECT r.referred_id, r.created_at
      FROM public.referrals r, me
     WHERE me.id IS NOT NULL AND r.referrer_id = me.id AND r.referred_id IS NOT NULL
  )
  SELECT
    NULLIF(split_part(btrim(COALESCE(p.full_name, '')), ' ', 1), '') AS friend_first_name,
    m.created_at AS joined_at,
    CASE
      WHEN c.created_at IS NOT NULL THEN 'earned'
      WHEN x.removed_at IS NOT NULL THEN 'removed'
      WHEN NOT public.referral_member_has_completed_job((SELECT id FROM me)) THEN 'waiting_you'
      WHEN NOT public.referral_member_has_completed_job(m.referred_id) THEN 'waiting_them'
      ELSE 'joined'
    END AS status,
    COALESCE(c.created_at, x.removed_at, m.created_at) AS status_at
  FROM mine m
  LEFT JOIN public.profiles p ON p.user_id = m.referred_id
  LEFT JOIN LATERAL (
    SELECT cc.created_at FROM public.referral_credits cc
     WHERE cc.user_id = (SELECT id FROM me) AND cc.referred_user_id = m.referred_id AND cc.reason = 'referrer_bonus'
     ORDER BY cc.created_at DESC LIMIT 1) c ON true
  LEFT JOIN LATERAL (
    SELECT rr.removed_at FROM public.referral_credit_removals rr
     WHERE rr.user_id = (SELECT id FROM me) AND rr.friend_id = m.referred_id
     ORDER BY rr.removed_at DESC LIMIT 1) x ON true
  ORDER BY m.created_at DESC
  LIMIT 200;
$fn$;
REVOKE ALL ON FUNCTION public.referral_my_friends() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.referral_my_friends() TO authenticated;
