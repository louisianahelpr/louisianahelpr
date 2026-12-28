-- SEQ-08 (security audit 12-27): deleting an account left the person's PostHog profile behind. Nothing told PostHog.
-- Every deleted login is written here by a trigger, so no deletion path can forget, and the nightly
-- cleanup-abandoned-accounts run asks PostHog to erase the person and their events, then removes the row
-- (supabase/functions/_shared/analyticsErasure.ts). A row that stays is an erasure still owed.
CREATE TABLE IF NOT EXISTS public.analytics_erasures (
  user_id      uuid PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT now(),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text
);
COMMENT ON TABLE public.analytics_erasures IS
  'Deleted accounts PostHog must still erase (SEQ-08). Holds only the id PostHog knows; the row goes when PostHog accepts.';
ALTER TABLE public.analytics_erasures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_erasures FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.analytics_erasures TO service_role;
-- Q807: a session whose email is not confirmed writes nowhere (only the server writes here anyway).
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.queue_analytics_erasure()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    -- Test profiles never reach PostHog (src/lib/automatedBrowser.ts).
    IF NOT coalesce((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = OLD.id), false) THEN
      INSERT INTO public.analytics_erasures (user_id) VALUES (OLD.id) ON CONFLICT (user_id) DO NOTHING;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Never worth refusing a deletion the person asked for; error_logs reaches the ops sweep.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'A deleted account could not be queued for PostHog erasure: ' || SQLERRM,
            jsonb_build_object('source', 'queue_analytics_erasure', 'area', 'privacy'), jsonb_build_object('user_id', OLD.id::text));
  END;
  RETURN OLD;
END;
$function$;
REVOKE ALL ON FUNCTION public.queue_analytics_erasure() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_queue_analytics_erasure ON auth.users;
CREATE TRIGGER zz_queue_analytics_erasure
  BEFORE DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.queue_analytics_erasure();
