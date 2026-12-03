import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { hapticError } from "@/lib/haptics";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { isNativePlatform } from "@/lib/nativeInit";
import { getPublicReturnUrl } from "@/lib/authRedirects";
import { track, AhaEvent } from "@/lib/analytics";
import { userFacingError } from "@/lib/userFacingError";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { requireBiometric } from "@/lib/biometricGate";

/**
 * Start (or finish) Stripe payout setup in one step: Stripe's own ID check and
 * the bank, on one Account Link (stripe-connect `onboard`, which also gives a
 * hired Helpr a fresh account when Stripe rejected the old one; owner
 * 2026-10-25). Used by the "You're hired" prompt and the job's "Finish payout
 * setup" line (payout_after_hire).
 *
 * Refuses to start while usePayoutSetupPaused() is true (paused, or not hired
 * yet): the caller shows PayoutSetupPausedNotice instead, and stripe-connect
 * refuses on its own anyway.
 *
 * Go first, close after (AwardGateDialog's lesson, owner 2026-10-08): on the
 * web the page leaves for Stripe; in the app Stripe opens over it and
 * `onOpened` runs once it is up.
 *
 * JOB-340 / FTU-0683: the same Face ID check PayoutSetupForm runs before this
 * Account Link (it sets where every payout lands), and the "registered
 * business" choice: `business` ({ business_type: "company", company_name })
 * makes a NEW account a Stripe company account; an account on file keeps its type.
 */
/** What the onboard call adds for a registered business (PayoutSetupForm sends the same). */
export type PayoutBusinessBody = { business_type?: "company"; company_name?: string };

export function useStartPayoutSetup(source: string, onOpened?: () => void) {
  const setupPaused = usePayoutSetupPaused();
  const [loading, setLoading] = useState(false);
  const start = async (business: PayoutBusinessBody = {}) => {
    if (setupPaused || loading) return;
    // Before track(): a member who fails the prompt never started setup. No-op on web.
    const ok = await requireBiometric("Confirm changes to your payout account");
    if (!ok) return;
    setLoading(true);
    try {
      track(AhaEvent.PayoutSetupStarted, { action: source });
      const { data, error } = await supabase.functions.invoke("stripe-connect", {
        body: { action: "onboard", return_url: getPublicReturnUrl(), collect: "eventually_due", ...business },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't open Stripe"));
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error("Stripe didn't return a setup link — try again in a moment.");
      await openExternalUrl(data.url);
      if (isNativePlatform) {
        onOpened?.();
        setLoading(false);
      }
    } catch (e: unknown) {
      hapticError();
      toast.error(userFacingError(e, "Couldn't open Stripe — try again in a moment."));
      setLoading(false);
    }
  };
  return { start, loading, setupPaused };
}
