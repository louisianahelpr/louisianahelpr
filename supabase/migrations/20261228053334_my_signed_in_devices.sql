-- SET-04 (settings audit 12-27): "Where you're logged in" listed login_history, a record of past log-ins that nothing
-- removes when someone logs out. After "Log out of all devices" a stranger's phone was still on the list, and "Last seen"
-- was the last log-in, not the last use (65 of 273 members had a device dated more than 7 days before their last use).
--
-- FIX: my_signed_in_devices answers from the live sessions (auth.sessions), which log-out does remove. A member reads
-- only their own rows (auth.uid(), no argument), and only the device, the address it came from and two times: never a
-- session id or a token.
--
-- MONEY: none. AUTHZ: one new read-only function, signed-in members only. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/set08NoticeSwitchesAgree.pglite.mjs. Guard: src/test/set04SignedInDevices.test.tsx.

CREATE OR REPLACE FUNCTION public.my_signed_in_devices()
RETURNS TABLE(user_agent text, ip_address text, signed_in_at timestamptz, last_used_at timestamptz, is_this_device boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_session text := auth.jwt() ->> 'session_id';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.user_agent::text,
           host(s.ip),
           s.created_at,
           -- refreshed_at has no time zone and is written in UTC.
           GREATEST(s.created_at, COALESCE(s.refreshed_at AT TIME ZONE 'UTC', s.created_at)),
           COALESCE(s.id::text = v_session, false)
      FROM auth.sessions s
     WHERE s.user_id = v_uid
       AND (s.not_after IS NULL OR s.not_after > now())
     ORDER BY 5 DESC, 4 DESC
     LIMIT 200;
END;
$fn$;
REVOKE ALL ON FUNCTION public.my_signed_in_devices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_signed_in_devices() TO authenticated, service_role;
