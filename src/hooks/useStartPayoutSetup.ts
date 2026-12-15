import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { hapticError } from "@/lib/haptics";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { isNativePlatform } from "@/lib/nativeInit";
import { getMoneyReturnUrl } from "@/lib/authRedirects";
import { track, AhaEvent } from "@/lib/analytics";
import { userFacingError } from "@/lib/userFacingError";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { requireBiometric } from "@/lib/biometricGate";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * Start (or finish) Stripe payout setup in one step: Stripe's own account
 * details and the bank, on one Account Link (stripe-connect `onboard`, which also gives a
 * hired Helpr a fresh account when Stripe rejected the old one; owner
 * 2026-10-25). Used by the "You're hired" prompt and the job's "Finish payout
 * setup" line (payout_after_hire). FTU-1435: this is NOT the ID check (Stripe
 * Identity, src/lib/identityCheck.ts), which stays its own step.
 *
 * Refuses to start while usePayoutSetupPaused() is true (paused, or not hired
 * yet): the caller shows PayoutSetupPausedNotice instead, and stripe-connect
 * refuses on its own anyway.
 *
 * Go first, close after (AwardGateDialog's lesson, owner 2026-10-08): on the
 * web the page leaves for Stripe; in the app Stripe opens over it and
 * `onOpened` runs once it is up.
 *
 * JOB-340 / FTU-0683: the same two things PayoutSetupForm does for this Account Link. The "registered business (LLC or
 * corporation)" choice (`business`, the props for PayoutBusinessFields; shown by the caller only while no account
 * exists, since an account already on file keeps its type) goes to stripe-connect as business_type/company_name; and
 * Face ID / Touch ID is asked first (requireBiometric), because this link sets where every payout lands.
 *
 * FTU-1447: Stripe sends the member back to You > Money (getMoneyReturnUrl), not the page they started on. Money is
 * where the "back from Stripe" line lives (ConnectReturnBanner), and where the button it names is.
 */
export function useStartPayoutSetup(source: string, onOpened?: () => void) {
  const setupPaused = usePayoutSetupPaused();
  const [loading, setLoading] = useState(false);
  const [isBusiness, setIsBusiness] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const start = async () => {
    if (setupPaused || loading) return;
    const name = businessName.trim();
    if (isBusiness && name.length < 2) {
      toast.error(wordInLang("mny.ps.bizNameNeeded", "Enter your business's legal name, as it appears on its tax papers."));
      return;
    }
    // Before track(): a member who fails the prompt never started setup.
    // FTUD-282: this starts a first bank ("onboard"), so the prompt says that, not "Confirm changes".
    const ok = await requireBiometric(wordInLang("mny.ps.bioFirstBank", "Confirm it's you to add your bank"));
    if (!ok) return;
    setLoading(true);
    try {
      track(AhaEvent.PayoutSetupStarted, { action: source });
      const business = isBusiness ? { business_type: "company", company_name: name } : {};
      const { data, error } = await supabase.functions.invoke("stripe-connect", {
        body: { action: "onboard", return_url: getMoneyReturnUrl(), collect: "eventually_due", ...business },
      });
      if (error) throw new Error(await functionErrorMessage(error, wordInLang("mny.ps.cantOpenStripe", "Couldn't open Stripe")));
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error(wordInLang("mny.ps.noSetupLink", "Stripe didn't return a setup link. Try again in a moment."));
      await openExternalUrl(data.url);
      if (isNativePlatform) {
        onOpened?.();
        setLoading(false);
      }
    } catch (e: unknown) {
      hapticError();
      toast.error(userFacingError(e, wordInLang("mny.ps.cantOpenStripeRetry", "Couldn't open Stripe. Try again in a moment.")));
      setLoading(false);
    }
  };
  const business = { isBusiness, onIsBusiness: setIsBusiness, businessName, onBusinessName: setBusinessName, disabled: loading };
  return { start, loading, setupPaused, business };
}
