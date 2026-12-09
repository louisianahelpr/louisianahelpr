-- Hire me: a guest gets the Helpr id too (FTU-0201, fix queue 12-03 packet Q4-29).
--
-- Problem: owner 11-20 (ease batch) lets a guest START a post and sign up at its last step. Find a Helpr already
-- does that ("Offer a job" opens /post-job?offerTo=<id> for a guest: find_helprs hands anon the user id). But the
-- page people actually share, /u/<handle>, put a sign-up form in front of the guest before the offer form, only
-- because rpc_hire_target_by_handle (20261104143437) was signed-in only, so the page had no id for a guest.
--
-- Decision: restate the function so a NULL caller is not refused. Everything else is unchanged:
--   * the page's own rules still decide who has an id: no public page (unknown, banned, hidden, test, under 18,
--     deleted: public_profile_by_handle's NULL, which anon already calls) is still hire_unavailable;
--   * a signed-in caller keeps every check: banned -> account_restricted, own page -> hire_self, a block either way
--     -> hire_unavailable;
--   * for a NULL caller is_caller_banned() is false, v_target = NULL is not true and are_users_blocked(NULL, x) is
--     NULL (not true), so each check simply has nothing to refuse; no `IF uid IS NULL` branch skips a guard.
-- What it exposes to anon: one user id for a handle whose public page anon can already open. The same id is
-- already public: find_helprs returns it to guests and handle_for_user(uuid) maps it back for anon. No write,
-- and the job itself still goes through sign-up, the insert policy, the ban gate and the poster ID check at offer.
-- Proof: src/test/pglite/hireTargetGuests.pglite.mjs.
CREATE OR REPLACE FUNCTION public.rpc_hire_target_by_handle(p_handle text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_page jsonb;
  v_target uuid;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- The page's own rules decide who has one; the answer's handle is the CURRENT one (an old handle moves).
  v_page := public.public_profile_by_handle(p_handle);
  IF v_page IS NULL OR coalesce(v_page->>'handle', '') = '' THEN
    RAISE EXCEPTION 'hire_unavailable';
  END IF;
  SELECT p.user_id INTO v_target FROM public.profiles p WHERE p.handle = v_page->>'handle' LIMIT 1;
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'hire_unavailable';
  END IF;
  IF v_target = v_me THEN
    RAISE EXCEPTION 'hire_self';
  END IF;
  IF public.are_users_blocked(v_me, v_target) THEN
    RAISE EXCEPTION 'hire_unavailable';
  END IF;
  RETURN v_target;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_hire_target_by_handle(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_hire_target_by_handle(text) TO anon, authenticated, service_role;
