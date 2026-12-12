-- OWN-8 (owner 2026-12-11): sending money to the bank is free at $100 or more;
-- under $100 it costs $2.25, or the member waits until the balance reaches $100.
-- Same for Helprs and Declutter sellers. No instant option.
--
-- Behind the `bank_transfer_fee` switch, created OFF: the Terms need the owner's
-- OK before it goes live. While it is off for a member nothing here changes what
-- happens to them (Stripe keeps paying their balance out daily, as today).
--
-- 1. instant_payouts.kind: a bank transfer is recorded in the same table as the
--    old instant cash-outs, so it gets the same safety for free: one pending row per
--    member (instant_payouts_one_pending_per_helper), no new row while a fee is owed
--    back (refuse_instant_payout_while_fee_owed), the Terms trigger, the reaper, the
--    payout.failed fee handling and the hourly fee return. Existing rows are 'instant'.
-- 2. public.bank_transfer_schedules: which Stripe accounts the hourly sweep set to
--    manual payouts, so only those are ever set back to daily (bankTransferSweep.ts).
--    Server only: RLS on, no policy, no grant to members.
-- 3. The switch.
--
-- Replay-safe: IF NOT EXISTS / ON CONFLICT DO NOTHING throughout.

ALTER TABLE public.instant_payouts
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'instant';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_instant_payouts_kind') THEN
    ALTER TABLE public.instant_payouts
      ADD CONSTRAINT ck_instant_payouts_kind CHECK (kind IN ('instant', 'bank'));
  END IF;
END $$;

COMMENT ON COLUMN public.instant_payouts.kind IS
  'instant: a past instant cash-out (ended 2026-12-11). bank: a send to the bank (OWN-8), free at $100 or more, $2.25 under.';

CREATE TABLE IF NOT EXISTS public.bank_transfer_schedules (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  stripe_account_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.bank_transfer_schedules IS
  'OWN-8: Stripe accounts the hourly sweep set to manual payouts while bank_transfer_fee is on for the member; set back to daily when it goes off. Server only.';

ALTER TABLE public.bank_transfer_schedules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_transfer_schedules FROM PUBLIC, anon, authenticated;
-- Server only (the hourly sweep), said out loud: no member reads or writes it.
GRANT ALL ON public.bank_transfer_schedules TO service_role;

INSERT INTO public.feature_switches (key, audience, description)
VALUES ('bank_transfer_fee', 'off',
        'Bank transfers: free at $100 or more, $2.25 under (or wait until $100). On = the member''s account moves to manual payouts, a balance of $100 or more is sent free every hour, and You > Money shows Send to my bank. Off = Stripe pays every balance out daily, as before. Needs the owner''s Terms OK before it goes on.')
ON CONFLICT (key) DO NOTHING;

-- Q807: the new tables refuse writes from an unconfirmed-email session (replay-safe; the gate skips tables it already holds).
SELECT public.attach_unconfirmed_email_gate();
