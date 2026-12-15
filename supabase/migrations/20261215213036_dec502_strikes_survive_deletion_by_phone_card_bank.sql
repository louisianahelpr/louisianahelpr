-- DEC-502 (deep audit 12-03, Declutter; owner 2026-12-15 Q18 "A": "Keep strikes linked to one-way codes of things we
-- already have (the verified phone number, the saved card and the payout account), and bring them back if the person
-- signs up again. The Terms and Privacy pages say so.")
--
-- declutter_retain_strikes_on_delete (20261102032514) kept a deleted member's active strikes only under
-- profiles.identity_sha256, and Declutter has no ID check (owner 11-20), so on 2026-12-03 0 of 268 real members had
-- one: deleting the account and signing up again wiped 3 strikes. Now a kept strike row also carries, when the member
-- had them:
--   phone_sha256  ban_fingerprint('phone', normalize_phone_for_ban(auth.users.phone)) of the VERIFIED sign-in phone
--                 (auth.users.phone_confirmed_at, the check Declutter's seller rules read); the same salted key
--                 retained_bans uses, never the number;
--   card_sha256   the member's payment_fingerprints of kind 'card' (already salted hashes of Stripe's card
--                 fingerprint, written by enforce_retained_payment_ban when a card pays);
--   bank_sha256   the same for kind 'bank' (the payout account, written when a payout account is connected).
-- Nothing else is added: no user id, name, number, email or card digits. The identity key is unchanged.
--
-- Restored (moved back with their original dates, so each still ends when it would have) when a new account:
--   * confirms that phone: declutter_restore_strikes_on_phone (AFTER INSERT OR UPDATE OF phone, phone_confirmed_at
--     ON auth.users);
--   * pays with that card or connects that payout account: declutter_restore_strikes_on_payment_key (AFTER INSERT ON
--     payment_fingerprints, the first time that account uses it).
-- Both run declutter_restore_retained_strikes_by_keys and never fail the write that fired them (logged instead). A
-- member whose strikes come back is told, and can appeal each one (DEC-492).
--
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, DROP/ADD CONSTRAINT, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/dec502StrikesSurviveDeletion.pglite.mjs. Guard: src/test/dec502StrikesSurviveDeletion.test.ts.

ALTER TABLE public.declutter_retained_strikes ALTER COLUMN identity_sha256 DROP NOT NULL;
ALTER TABLE public.declutter_retained_strikes
  ADD COLUMN IF NOT EXISTS phone_sha256 text,
  ADD COLUMN IF NOT EXISTS card_sha256 text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS bank_sha256 text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.declutter_retained_strikes DROP CONSTRAINT IF EXISTS declutter_retained_strikes_has_key;
ALTER TABLE public.declutter_retained_strikes ADD CONSTRAINT declutter_retained_strikes_has_key
  CHECK (identity_sha256 IS NOT NULL OR phone_sha256 IS NOT NULL OR cardinality(card_sha256) > 0 OR cardinality(bank_sha256) > 0);
CREATE INDEX IF NOT EXISTS declutter_retained_strikes_phone_idx ON public.declutter_retained_strikes (phone_sha256) WHERE phone_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS declutter_retained_strikes_card_idx ON public.declutter_retained_strikes USING gin (card_sha256);
CREATE INDEX IF NOT EXISTS declutter_retained_strikes_bank_idx ON public.declutter_retained_strikes USING gin (bank_sha256);
COMMENT ON TABLE public.declutter_retained_strikes IS
  'Q2338 / DEC-502: a deleted member''s active Declutter strikes, keyed only by one-way salted hashes (the Stripe '
  'Identity hash, the verified phone, the cards and payout accounts used; no user id or contact details), restored when '
  'a new account verifies that identity or phone, or uses that card or payout account. Expired rows are deleted.';

CREATE OR REPLACE FUNCTION public.declutter_retain_strikes_on_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ident text;
  -- CHANGED (DEC-502): the other one-way keys.
  v_phone_h text;
  v_cards text[];
  v_banks text[];
BEGIN
  BEGIN
    DELETE FROM public.declutter_retained_strikes WHERE expires_at <= now();
    SELECT p.identity_sha256 INTO v_ident FROM public.profiles p WHERE p.user_id = OLD.id;
    -- CHANGED (DEC-502): the verified sign-in phone, as retained_bans keys it. Its own block: a missing salt
    -- (ban_fingerprint raises) loses only this key, never the others.
    BEGIN
      IF OLD.phone_confirmed_at IS NOT NULL THEN
        v_phone_h := public.ban_fingerprint('phone', public.normalize_phone_for_ban(OLD.phone));
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_phone_h := NULL;
      PERFORM public.log_cron_defect('declutter_retain_strikes_on_delete', OLD.id::text, 'phone key: ' || SQLERRM);
    END;
    SELECT COALESCE(array_agg(DISTINCT f.fingerprint_sha256) FILTER (WHERE f.fingerprint_kind = 'card'), '{}'),
           COALESCE(array_agg(DISTINCT f.fingerprint_sha256) FILTER (WHERE f.fingerprint_kind = 'bank'), '{}')
      INTO v_cards, v_banks
      FROM public.payment_fingerprints f WHERE f.user_id = OLD.id;
    IF v_ident IS NOT NULL OR v_phone_h IS NOT NULL OR cardinality(v_cards) > 0 OR cardinality(v_banks) > 0 THEN
      INSERT INTO public.declutter_retained_strikes (identity_sha256, phone_sha256, card_sha256, bank_sha256,
                                                     offender_side, reason, given_at, expires_at)
      SELECT v_ident, v_phone_h, v_cards, v_banks, s.offender_side, s.reason, s.given_at, s.expires_at
        FROM public.declutter_strikes s
       WHERE s.user_id = OLD.id AND s.removed_at IS NULL AND s.expires_at > now();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A deletion is never refused for this: on record where ops reads, and the delete goes on.
    RAISE WARNING 'declutter_retain_strikes_on_delete: strikes not retained: %', SQLERRM;
    PERFORM public.log_cron_defect('declutter_retain_strikes_on_delete', OLD.id::text, SQLERRM);
  END;
  RETURN OLD;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_retain_strikes_on_delete() FROM PUBLIC, anon, authenticated;

-- DEC-502: moves every unexpired kept strike that matches any of the keys onto p_user_id, with its original dates.
-- Returns the number restored, and tells the member when it is more than none.
CREATE OR REPLACE FUNCTION public.declutter_restore_retained_strikes_by_keys(p_user_id uuid, p_phone_sha256 text,
  p_card_sha256 text, p_bank_sha256 text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
BEGIN
  IF p_user_id IS NULL OR (p_phone_sha256 IS NULL AND p_card_sha256 IS NULL AND p_bank_sha256 IS NULL) THEN
    RETURN 0;
  END IF;
  DELETE FROM public.declutter_retained_strikes WHERE expires_at <= now();
  WITH moved AS (
    DELETE FROM public.declutter_retained_strikes r
     WHERE (p_phone_sha256 IS NOT NULL AND r.phone_sha256 = p_phone_sha256)
        OR (p_card_sha256 IS NOT NULL AND p_card_sha256 = ANY (r.card_sha256))
        OR (p_bank_sha256 IS NOT NULL AND p_bank_sha256 = ANY (r.bank_sha256))
    RETURNING r.offender_side, r.reason, r.given_at
  ), put AS (
    INSERT INTO public.declutter_strikes (user_id, offender_side, reason, given_at, expires_at)
    SELECT p_user_id, m.offender_side, m.reason, m.given_at, m.given_at + interval '1 year' FROM moved m
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM put;
  IF v_n > 0 THEN
    PERFORM public.declutter_notify(p_user_id, 'declutter_refunds', 'Declutter strikes carried over',
      format('A phone number, card or payout account on your account was used on a Declutter account that was deleted with %s active %s. %s now on your account until %s would have ended. If this is a mistake, appeal %s from Warnings.',
             v_n, CASE WHEN v_n = 1 THEN 'strike' ELSE 'strikes' END,
             CASE WHEN v_n = 1 THEN 'It is' ELSE 'They are' END,
             CASE WHEN v_n = 1 THEN 'it' ELSE 'each' END,
             CASE WHEN v_n = 1 THEN 'it' ELSE 'each one' END),
      '/profile?tab=warnings', NULL);
  END IF;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_restore_retained_strikes_by_keys(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_restore_retained_strikes_by_keys(uuid, text, text, text) TO service_role;

-- A new account confirms a phone (or changes a confirmed one): kept strikes on that phone come back.
CREATE OR REPLACE FUNCTION public.declutter_restore_strikes_on_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.phone_confirmed_at IS NULL OR NEW.phone IS NULL OR btrim(NEW.phone) = '' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.phone_confirmed_at IS NOT NULL AND NEW.phone IS NOT DISTINCT FROM OLD.phone THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.declutter_restore_retained_strikes_by_keys(NEW.id,
      public.ban_fingerprint('phone', public.normalize_phone_for_ban(NEW.phone)), NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    -- A phone confirmation is never refused for this.
    RAISE WARNING 'declutter_restore_strikes_on_phone: not restored: %', SQLERRM;
    PERFORM public.log_cron_defect('declutter_restore_strikes_on_phone', NEW.id::text, SQLERRM);
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_restore_strikes_on_phone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS declutter_restore_strikes_on_phone ON auth.users;
CREATE TRIGGER declutter_restore_strikes_on_phone
  AFTER INSERT OR UPDATE OF phone, phone_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.declutter_restore_strikes_on_phone();

-- An account pays with a card, or connects a payout account, for the first time: kept strikes on it come back.
CREATE OR REPLACE FUNCTION public.declutter_restore_strikes_on_payment_key()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  BEGIN
    PERFORM public.declutter_restore_retained_strikes_by_keys(NEW.user_id, NULL,
      CASE WHEN NEW.fingerprint_kind = 'card' THEN NEW.fingerprint_sha256 END,
      CASE WHEN NEW.fingerprint_kind = 'bank' THEN NEW.fingerprint_sha256 END);
  EXCEPTION WHEN OTHERS THEN
    -- The payment's own bookkeeping is never refused for this.
    RAISE WARNING 'declutter_restore_strikes_on_payment_key: not restored: %', SQLERRM;
    PERFORM public.log_cron_defect('declutter_restore_strikes_on_payment_key', NEW.user_id::text, SQLERRM);
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_restore_strikes_on_payment_key() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS declutter_restore_strikes_on_payment_key ON public.payment_fingerprints;
CREATE TRIGGER declutter_restore_strikes_on_payment_key
  AFTER INSERT ON public.payment_fingerprints
  FOR EACH ROW EXECUTE FUNCTION public.declutter_restore_strikes_on_payment_key();
