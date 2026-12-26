-- NEW-10 (audit 12-25): a signed-out visitor posting a job was told getting quotes is "coming soon", though the quotes
-- switch has been open to everyone since 2026-12-10. A guest has no account to ask about, so Post a job reads this
-- public answer; until now it named only the three section switches, so it could not say. It now names 'quotes' too.
--
-- What becomes public: only whether the quotes switch is at audience 'everyone', which every member's Post a job already
-- shows. Any other switch, testers and admins stay private (lead review, 2026-10-19). Asking for quotes itself still
-- needs an account: every quotes RPC keeps its own require_feature('quotes') and sign-in check.
--
-- Replay-safe: CREATE OR REPLACE of a function 20261019051933 defines, same signature, same grants.
CREATE OR REPLACE FUNCTION public.features_open_to_everyone()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  -- ONLY the three section switches (src/components/sections/sectionsConfig.ts, SECTIONS[].feature) and 'quotes'
  -- (Post a job for a guest): any other switch's rollout stays private.
  SELECT coalesce(array_agg(key ORDER BY key), ARRAY[]::text[])
  FROM public.feature_switches
  WHERE audience = 'everyone'
    AND key = ANY (ARRAY['declutter', 'shops', 'rentals', 'quotes']);
$function$;

COMMENT ON FUNCTION public.features_open_to_everyone() IS
  'Which of the public switches (declutter, shops, rentals, quotes) are open to everyone, for signed-out pages. Reveals nothing about other switches, testers or admins.';

REVOKE ALL ON FUNCTION public.features_open_to_everyone() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.features_open_to_everyone() TO anon, authenticated, service_role;
