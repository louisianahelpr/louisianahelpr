-- The minimum app build can never be higher than the build the App Store has (ADM-10, audit 2026-12-27)
--
-- Admin > Settings > "Minimum supported build" saved any number on one tap. A number above the newest App Store build
-- shows every iPhone member an "update" screen with no update to get, and only the website can undo it. The screen now
-- asks first, and this refuses the number whatever sends it.
--
-- app_store_build is what people can download today: 9301 (1.0.7, on the App Store since 2026-12-11; docs/OPEN.md Q2911).
-- Each App Store release raises it with a one-line migration (docs/IOS_BUILD_RUNBOOK.md). A signed-in person, admins
-- included, never changes it: that would be the same typo one box over. Left behind, it refuses too much, never too little.
ALTER TABLE public.platform_settings ADD COLUMN IF NOT EXISTS app_store_build integer;
UPDATE public.platform_settings SET app_store_build = 9301 WHERE app_store_build IS NULL;

CREATE OR REPLACE FUNCTION public.guard_min_supported_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.app_store_build IS DISTINCT FROM OLD.app_store_build AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'app_store_build_is_set_by_a_release' USING ERRCODE = '42501';
  END IF;
  -- Lowering it (0 turns the block off) is the way out of a lock-out, so it always works.
  IF TG_OP = 'UPDATE' AND COALESCE(NEW.min_supported_build, 0) <= COALESCE(OLD.min_supported_build, 0) THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.min_supported_build, 0) > COALESCE(NEW.app_store_build, 0) THEN
    RAISE EXCEPTION 'min_build_above_app_store'
      USING ERRCODE = '22023', DETAIL = format('newest App Store build: %s', COALESCE(NEW.app_store_build::text, 'not known'));
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_min_supported_build() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_min_supported_build ON public.platform_settings;
CREATE TRIGGER trg_guard_min_supported_build BEFORE INSERT OR UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.guard_min_supported_build();
