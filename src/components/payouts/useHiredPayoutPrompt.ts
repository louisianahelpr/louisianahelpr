import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { payoutAccountReady } from "@/lib/payoutAfterHire";
import { payoutAfterHireOn } from "@/lib/payoutAfterHireSwitch";
import { queryClient } from "@/lib/queryClient";
import { fetchPayoutStatus } from "@/lib/payoutSetupQueries";
import { payoutCheckingOf } from "@/hooks/usePayoutChecking";
import { queryKeys } from "@/lib/queryKeys";
import { fetchPayoutSetupHireAllowed } from "@/lib/payoutSetupHireFetch";

/**
 * Owner decision 2026-10-25 (switch payout_after_hire): right after an accept
 * goes through for a Helpr whose payout account is not ready, "You're hired.
 * Set up payouts to get paid." opens (HiredPayoutSetupDialog) in place of the
 * payment-held notice (its words already say the pay is held).
 *
 * `offer(userId)` reads the switch answer IdentityCheckMount published
 * (payoutAfterHireOn) and the member's own profile row, fresh after the
 * accept, then opens the prompt and
 * answers true only when the switch is on, the profile was read and payouts
 * are not ready; a fixture test seat (is_seed with no account, accept-ready
 * on the server) is never prompted. Anything else, a failed read included,
 * answers false and the caller shows the payment-held notice as before: the
 * job card's "Finish payout setup" line and the reminders still say what is
 * left. Plain calls, not hooks, so the accept handlers stay testable without
 * a query client.
 */
export function useHiredPayoutPrompt() {
  const [open, setOpen] = useState(false);
  const offer = async (userId: string): Promise<boolean> => {
    try {
      if (!payoutAfterHireOn()) return false;
      const { data: profile, error: profileErr } = await supabase
        .from("profiles")
        .select("stripe_account_id, stripe_payouts_enabled, is_seed")
        .eq("user_id", userId)
        .maybeSingle();
      if (profileErr || !profile || payoutAccountReady(profile)) return false;
      if (profile.is_seed === true && !profile.stripe_account_id) return false;
      // FTU-1437: bank details already in and Stripe checking them: nothing to set up, so the payment-held notice shows.
      // A failed status read opens the prompt as before.
      if (profile.stripe_account_id) {
        const status = await queryClient
          .fetchQuery({ queryKey: queryKeys.payoutSetup.status(userId), queryFn: fetchPayoutStatus, staleTime: 60_000, retry: false })
          .catch(() => null);
        if (payoutCheckingOf(status)) return false;
      }
      // FTU-0324: the hire answer may be cached false from before this accept (60 s stale time). Re-ask the server
      // before the prompt opens, so it opens with "Finish payout setup", never the not-hired-yet state. A failed
      // re-ask still opens it: the hire answer has then settled (failed), so the dialog's button works and stripe-connect
      // decides; the not-hired note never shows.
      await queryClient
        .fetchQuery({ queryKey: queryKeys.activity.payoutSetupHire(userId), queryFn: fetchPayoutSetupHireAllowed, staleTime: 0, retry: false })
        .catch(() => false);
      setOpen(true);
      return true;
    } catch {
      // A failed read shows the payment-held notice instead (see above); the
      // job card and the reminders still carry the setup step, so nothing is lost.
      return false;
    }
  };
  return { open, offer, close: () => setOpen(false) };
}
