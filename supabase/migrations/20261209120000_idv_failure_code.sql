-- FTU-1443: keep Stripe Identity's failure CODE next to its reason.
--
-- WHAT WAS MISSING. stripe-idv-webhook turns every requires_input (blurry
-- photo, glare, selfie mismatch, an ID type Stripe does not take) into
-- manual_review and saves only last_error.reason, free text the member never
-- sees. The member's sheet then says "with our team, usually within 24 hours"
-- even when a retake would fix it in a minute.
--
-- THE FIX. profiles.idv_failure_code holds last_error.code
-- (docs.stripe.com/api/identity/verification_sessions/object, last_error.code).
-- The webhook (service_role) writes it on requires_input and clears it on every
-- other outcome. The member reads it on their own row (the existing own-row
-- SELECT policy, same as idv_failure_reason) and the sheet maps the capture
-- codes to one plain line and leads with "Try again with Stripe".
--
-- NOT WRITABLE BY THE MEMBER. `authenticated` holds UPDATE on a NAMED column
-- list of profiles (20260901011254 revoked the table-wide grant), and this file
-- grants nothing, so a client PATCH of idv_failure_code is refused.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS only. Prod rows start NULL, which the
-- sheet reads as "no code" (today's words).

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS idv_failure_code text;

COMMENT ON COLUMN public.profiles.idv_failure_code IS
  'Stripe Identity last_error.code from the latest requires_input (FTU-1443). Written by stripe-idv-webhook only; NULL otherwise.';
