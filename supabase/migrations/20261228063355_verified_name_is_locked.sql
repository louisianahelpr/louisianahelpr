-- PRO-14 (audit 2026-12-27): Edit profile says "Your name matches your verified ID. To change it, message us", but only the
-- screen held it. A member could call the API, change full_name and keep the ID verified badge under the new name.
--
-- Its own trigger, on purpose: profiles_locked_update_columns is for columns no member may ever write, and an unverified
-- member still changes their name freely. Our team (an admin, or the server) can still correct a verified name.
--
-- REPLAY-SAFE: CREATE OR REPLACE, trigger dropped and made again. MONEY: none.
-- Proof: src/test/pglite/profileRules1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.profiles_verified_name_is_locked()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
BEGIN
  IF OLD.idv_status IS DISTINCT FROM 'verified'
     OR btrim(regexp_replace(coalesce(NEW.full_name, ''), '\s+', ' ', 'g')) = btrim(regexp_replace(coalesce(OLD.full_name, ''), '\s+', ' ', 'g'))
     OR public.is_server_context()
     OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'name_locked_verified: Your name matches your verified ID, so it can''t be changed here. Message us from Help and we''ll fix it with you.'
    USING ERRCODE = '42501';
END;
$fn$;
REVOKE ALL ON FUNCTION public.profiles_verified_name_is_locked() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_verified_name_is_locked ON public.profiles;
CREATE TRIGGER trg_profiles_verified_name_is_locked
  BEFORE UPDATE OF full_name ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_verified_name_is_locked();
