-- Owner, 2026-12-30 (question 1; audit SET-01): when someone deletes their account with gift card money left, the money goes
-- back to whoever bought the card. It was lost before.
--
--   departed_gift_refunds              one row per gift card a deleted account still held. Unique on the card, so a card is
--                                      sent back once. It holds no name, email or account id. Server only.
--   queue_departed_gift_refunds(user)  writes those rows. Called by purge_user_data, in its own transaction, so every way
--                                      an account ends (their own delete, an admin's, the under-13 one) is covered.
--   claim_departed_gift_refunds(n)     what void-cancelled-payments (hourly) sends next. Each card is locked and closed
--                                      (payment_status 'refunded') BEFORE Stripe is asked, so it can never be spent and
--                                      refunded both.
--   finish_departed_gift_refund(...)   'sent', or 'needs_team' when the bank won't take a refund (the team is told by the
--                                      function that asked). The card then reads 'paid' again: the money is still here.
--
-- ONLY THE UNSPENT PART: a card that is part spent has its leftover on its own row (parent_credit_id), and only rows still
-- 'sent' or 'available' are ever claimed, for the amount they carry then. A spent row is never touched. A row set aside for
-- a checkout ('reserved') waits until the checkout ends: spent, it is closed as 'used'; let go, it is sent back.
-- THE SAME PAYMENT: the amount is refunded on the donation's own payment, found by walking up to the bought card.
-- ONLY A DELETED ACCOUNT: a row is claimed only once gift_cards.recipient_id is empty, which the account's own foreign key
-- does when it is really gone. A delete that failed half way sends nothing.
-- OLD ROWS: none. On 2026-12-30 no paid, unspent card had lost its account (SELECT on gift_cards), so nothing is added here.
--
-- purge_user_data is PATCHED IN PLACE, not restated: other branches change it too. The anchor must be found or the call be
-- there already; anything else stops the migration. Replay-safe: a second run changes nothing.
-- AUTHZ: every function here is service_role only, and the table has no policy.
-- Proof: src/test/pglite/departedGiftMoneyGoesBack.pglite.mjs. Guards: src/test/departedGiftMoneyGoesBack.test.ts,
-- src/test/edge/departedGiftRefunds.test.ts.

CREATE TABLE IF NOT EXISTS public.departed_gift_refunds (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_card_id     uuid NOT NULL UNIQUE REFERENCES public.gift_cards(id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'sent', 'used', 'needs_team')),
  amount_cents     integer CHECK (amount_cents IS NULL OR amount_cents > 0),
  stripe_refund_id text UNIQUE,
  tries            integer NOT NULL DEFAULT 0,
  note             text CHECK (note IS NULL OR length(note) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  claimed_at       timestamptz,
  finished_at      timestamptz
);
COMMENT ON TABLE public.departed_gift_refunds IS
  'Gift card money a deleted account still held, going back to whoever bought the card (owner 2026-12-30). One row per card. Written by queue/claim/finish_departed_gift_refund(s) only.';
ALTER TABLE public.departed_gift_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.departed_gift_refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.departed_gift_refunds TO service_role;
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.queue_departed_gift_refunds(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required' USING errcode = '22023';
  END IF;
  -- The statuses accountHoldings.ts counts for the delete screen, so the amount shown is the amount that goes back.
  INSERT INTO public.departed_gift_refunds (gift_card_id)
  SELECT g.id
    FROM public.gift_cards g
   WHERE g.recipient_id = p_user_id
     AND g.payment_status = 'paid'
     AND g.status IN ('sent', 'available', 'reserved')
  ON CONFLICT (gift_card_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.queue_departed_gift_refunds(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_departed_gift_refunds(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_departed_gift_refunds(p_limit integer DEFAULT 20)
RETURNS TABLE (id uuid, gift_card_id uuid, amount_cents integer, payment_intent_id text, checkout_session_id text, buyer_id uuid, tries integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  d record;
  v_gift record;
  v_root record;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'p_limit must be 1 to 100' USING errcode = '22023';
  END IF;
  FOR d IN
    SELECT q.id, q.gift_card_id, q.status, q.amount_cents, q.tries
      FROM public.departed_gift_refunds q
      JOIN public.gift_cards g ON g.id = q.gift_card_id
     WHERE (q.status = 'waiting' AND g.recipient_id IS NULL AND g.status <> 'reserved')
        -- A run that stopped between Stripe and the database: asked again, and Stripe's own list says if it went.
        OR (q.status = 'sending' AND q.claimed_at < now() - interval '10 minutes')
     ORDER BY q.claimed_at NULLS FIRST, q.created_at
     LIMIT p_limit
     FOR UPDATE OF q SKIP LOCKED
  LOOP
    IF d.status = 'waiting' THEN
      SELECT g.id, g.amount, g.status, g.payment_status, g.recipient_id INTO v_gift
        FROM public.gift_cards g WHERE g.id = d.gift_card_id FOR UPDATE;
      -- Read again under the lock: the card may have been set aside since.
      CONTINUE WHEN NOT FOUND OR v_gift.recipient_id IS NOT NULL OR v_gift.status = 'reserved';
      IF v_gift.payment_status <> 'paid' OR v_gift.status NOT IN ('sent', 'available') THEN
        UPDATE public.departed_gift_refunds q
           SET status = 'used', note = 'nothing left on the card: ' || v_gift.status || '/' || v_gift.payment_status, finished_at = now()
         WHERE q.id = d.id;
        CONTINUE;
      END IF;
      UPDATE public.gift_cards g SET payment_status = 'refunded' WHERE g.id = v_gift.id;
      d.amount_cents := round(v_gift.amount * 100)::int;
    END IF;
    UPDATE public.departed_gift_refunds q
       SET status = 'sending', amount_cents = d.amount_cents, tries = q.tries + 1, claimed_at = now()
     WHERE q.id = d.id;
    -- The payment sits on the card that was bought; a leftover or a card given back points up at it.
    WITH RECURSIVE up AS (
      SELECT g.id, g.parent_credit_id, g.stripe_payment_intent_id, g.stripe_session_id, g.donor_id, 0 AS hop
        FROM public.gift_cards g WHERE g.id = d.gift_card_id
      UNION ALL
      SELECT g.id, g.parent_credit_id, g.stripe_payment_intent_id, g.stripe_session_id, g.donor_id, up.hop + 1
        FROM public.gift_cards g JOIN up ON g.id = up.parent_credit_id
       WHERE up.stripe_payment_intent_id IS NULL AND up.hop < 50
    )
    SELECT up.stripe_payment_intent_id AS pi, up.stripe_session_id AS cs, up.donor_id AS buyer INTO v_root
      FROM up ORDER BY up.hop DESC LIMIT 1;
    id := d.id;
    gift_card_id := d.gift_card_id;
    amount_cents := d.amount_cents;
    payment_intent_id := v_root.pi;
    checkout_session_id := v_root.cs;
    buyer_id := v_root.buyer; -- empty when the buyer's own account is gone: the money still goes back to their card
    tries := d.tries + 1;
    RETURN NEXT;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_departed_gift_refunds(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_departed_gift_refunds(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_departed_gift_refund(p_id uuid, p_outcome text, p_stripe_refund_id text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  d record;
BEGIN
  IF p_id IS NULL OR p_outcome IS NULL OR p_outcome NOT IN ('sent', 'needs_team') THEN
    RAISE EXCEPTION 'p_id and an outcome of sent or needs_team are required' USING errcode = '22023';
  END IF;
  IF p_outcome = 'sent' AND COALESCE(btrim(p_stripe_refund_id), '') = '' THEN
    RAISE EXCEPTION 'a sent refund needs its Stripe id' USING errcode = '22023';
  END IF;
  SELECT q.* INTO d FROM public.departed_gift_refunds q WHERE q.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF d.status = p_outcome THEN
    RETURN 'already';
  END IF;
  -- The bank can refuse a refund Stripe had already taken: then, and only for that same refund, 'sent' becomes 'needs_team'.
  IF NOT (d.status = 'sending'
          OR (d.status = 'sent' AND p_outcome = 'needs_team' AND d.stripe_refund_id IS NOT DISTINCT FROM p_stripe_refund_id)) THEN
    RETURN 'not_sending';
  END IF;
  UPDATE public.departed_gift_refunds q
     SET status = p_outcome, stripe_refund_id = COALESCE(p_stripe_refund_id, q.stripe_refund_id), note = left(p_note, 500), finished_at = now()
   WHERE q.id = d.id;
  IF p_outcome = 'needs_team' THEN
    -- The money did not go back, so the card says so. Nobody can spend it: it names no account and no email.
    UPDATE public.gift_cards g SET payment_status = 'paid' WHERE g.id = d.gift_card_id AND g.payment_status = 'refunded';
  END IF;
  RETURN p_outcome;
END;
$fn$;
REVOKE ALL ON FUNCTION public.finish_departed_gift_refund(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_departed_gift_refund(uuid, text, text, text) TO service_role;

DO $migrate$
DECLARE
  r     record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'purge_user_data', $p$  IF to_regclass\('public\.gift_cards'\) IS NOT NULL THEN\s+WITH upd AS \(\s+UPDATE public\.gift_cards\s+SET recipient_email = NULL$p$,
       $q$  -- CHANGED 20261230155755 (owner 2026-12-30): what is left on their gift cards goes back to whoever bought them.
  PERFORM public.queue_departed_gift_refunds(p_user_id);
\&$q$, '')
    ) AS x(ord, fn, pattern, replacement, flags) ORDER BY ord
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    IF v_def IS NULL THEN
      RAISE WARNING 'departed gift money: public.% does not exist, skipped', r.fn;
      CONTINUE;
    END IF;
    CONTINUE WHEN position('public.queue_departed_gift_refunds' IN v_def) > 0; -- a replay
    IF (SELECT count(*) FROM regexp_matches(v_def, r.pattern, 'g')) <> 1 THEN
      RAISE EXCEPTION 'departed gift money: the gift card step is not in public.% exactly once', r.fn;
    END IF;
    v_new := regexp_replace(v_def, r.pattern, r.replacement, r.flags);
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
