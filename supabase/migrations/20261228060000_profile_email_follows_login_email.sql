-- SEQ-06 (security audit 12-27): profiles.email was written once, at sign-up. A confirmed email change moved only
-- auth.users.email, so receipts, job notices and the admin screens (all of which read profiles.email) kept using the
-- address the member had left. This copies the new login email across the moment Supabase Auth moves it.
--
-- auth.users.email changes only once the change is CONFIRMED (until then the new address sits in email_change), so
-- nothing unproved reaches profiles. Members still cannot write the column themselves.
--
-- Stripe holds a copy too, set once when the member's customer was made, and mails receipts to it. The member is written
-- down here and recheck-pending-accepts tells Stripe within 15 minutes (_shared/stripeCustomerEmail.ts). No address is
-- kept in the list, and nothing about Stripe can hold up the change itself.
CREATE TABLE IF NOT EXISTS public.stripe_email_updates (
  user_id  uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  asked_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.stripe_email_updates IS
  'Members whose confirmed new email Stripe has not been told about yet. The row goes when Stripe has it.';
ALTER TABLE public.stripe_email_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_email_updates FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.stripe_email_updates TO service_role;
-- Q807: a session whose email is not confirmed writes nowhere (only the server writes here anyway).
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.sync_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- A phone-only or anonymised login has no email; a deleted member's profile (anonymized_at) keeps none.
  IF NEW.email IS NULL OR NEW.email IS NOT DISTINCT FROM OLD.email THEN
    RETURN NEW;
  END IF;
  BEGIN
    UPDATE public.profiles
       SET email = NEW.email
     WHERE user_id = NEW.id
       AND anonymized_at IS NULL
       AND email IS DISTINCT FROM NEW.email;
  EXCEPTION WHEN unique_violation THEN
    -- Another profile still holds this address. Auth has already decided who owns the login, so the change stands and
    -- an admin is told, instead of the member's confirm link failing for a reason nobody could see.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'A confirmed email change could not be copied to the profile: another profile holds that address',
            jsonb_build_object('source', 'sync_profile_email', 'area', 'account'),
            jsonb_build_object('user_id', NEW.id::text));
  END;
  BEGIN
    IF EXISTS (SELECT 1 FROM public.stripe_customers c WHERE c.user_id = NEW.id)
       OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.id AND p.stripe_customer_id IS NOT NULL) THEN
      INSERT INTO public.stripe_email_updates (user_id) VALUES (NEW.id)
      ON CONFLICT (user_id) DO UPDATE SET asked_at = clock_timestamp();
    END IF;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'A confirmed email change could not be queued for Stripe: ' || SQLERRM,
            jsonb_build_object('source', 'sync_profile_email', 'area', 'payments'), jsonb_build_object('user_id', NEW.id::text));
  END;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_profile_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_profile_email_trigger ON auth.users;
CREATE TRIGGER sync_profile_email_trigger
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_email();

-- Anyone already out of step (0 of 369 accounts on 2026-12-28), except where another profile holds the address.
UPDATE public.profiles p
   SET email = u.email
  FROM auth.users u
 WHERE u.id = p.user_id
   AND u.email IS NOT NULL
   AND p.anonymized_at IS NULL
   AND p.email IS DISTINCT FROM u.email
   AND NOT EXISTS (SELECT 1 FROM public.profiles o WHERE o.user_id <> p.user_id AND lower(o.email) = lower(u.email));
