-- Fix queue 12-03 Q4-61, JOB-608: "Log out everywhere" and a password reset left the other phones and browsers
-- getting this account's pushes (message previews, "Your job starts in 2 hours" with the street address).
--
-- 1. trg_push_token_one_account: a phone's token belongs to ONE account. Saving it first removes another account's
--    row for the same token, so a phone handed from A to B (A's session ended without a Log Out) no longer gets both
--    accounts' pushes. Then a UNIQUE index on token (after removing any duplicate, keeping the newest; push_tokens
--    held 0 rows on 12-03 per the audit).
-- 2. revoke_push_devices(p_keep_token, p_keep_endpoint): deletes the caller's own push_tokens and push_subscriptions
--    rows except the one token or endpoint kept. "Log out everywhere" keeps nothing; the password reset keeps this
--    device, which stays signed in.
--
-- Both SECURITY DEFINER. The trigger is called by no role; the RPC acts only on auth.uid()'s rows, EXECUTE for
-- authenticated only. MONEY: none. REPLAY-SAFE: CREATE OR REPLACE, CREATE UNIQUE INDEX IF NOT EXISTS, a dedupe that
-- is a no-op once the index exists. Proof: src/test/pglite/q461PushDevices.pglite.mjs.

DELETE FROM public.push_tokens a
 USING public.push_tokens b
 WHERE a.token = b.token
   AND (a.updated_at, a.id) < (b.updated_at, b.id);
CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_token_key ON public.push_tokens (token);

-- A BEFORE INSERT trigger, so the app's own save (persistPushToken's upsert on (user_id, token)) needs no change:
-- the last account's row for the same phone is gone before the new row is checked against the token index.
CREATE OR REPLACE FUNCTION public.push_token_one_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- This phone now belongs to NEW.user_id: the last account's row for it goes.
  DELETE FROM public.push_tokens WHERE token = NEW.token AND user_id <> NEW.user_id;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.push_token_one_account() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_push_token_one_account ON public.push_tokens;
CREATE TRIGGER trg_push_token_one_account
  BEFORE INSERT ON public.push_tokens
  FOR EACH ROW EXECUTE FUNCTION public.push_token_one_account();

CREATE OR REPLACE FUNCTION public.revoke_push_devices(p_keep_token text DEFAULT NULL, p_keep_endpoint text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_tokens integer;
  v_subs integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.push_tokens
   WHERE user_id = v_uid AND (p_keep_token IS NULL OR token <> p_keep_token);
  GET DIAGNOSTICS v_tokens = ROW_COUNT;
  DELETE FROM public.push_subscriptions
   WHERE user_id = v_uid AND (p_keep_endpoint IS NULL OR endpoint <> p_keep_endpoint);
  GET DIAGNOSTICS v_subs = ROW_COUNT;
  RETURN v_tokens + v_subs;
END;
$fn$;
REVOKE ALL ON FUNCTION public.revoke_push_devices(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_push_devices(text, text) TO authenticated, service_role;
