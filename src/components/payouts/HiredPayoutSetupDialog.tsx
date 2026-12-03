import { BadgeDollarSign, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHero,
  DialogBody,
  DialogFooter,
  DialogSecondaryAction,
  DialogPrimaryAction,
} from "@/components/ui/dialog";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { usePayoutBusinessChoice } from "@/hooks/usePayoutBusinessChoice";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { PayoutBusinessFields } from "@/components/payouts/PayoutBusinessFields";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMoneyPages";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import {
  FINISH_PAYOUT_SETUP_LABEL,
  HIRED_PAYOUT_BODY,
  HIRED_PAYOUT_PAUSED_BODY,
  HIRED_PAYOUT_PAUSED_TITLE,
  HIRED_PAYOUT_TITLE,
} from "@/lib/payoutAfterHire";

/**
 * "You're hired. Set up payouts to get paid." (owner decision 2026-10-25,
 * switch payout_after_hire). Opens right after an accept goes through for a
 * Helpr whose payout account is not ready: the job is theirs already, their
 * pay waits, and one button runs Stripe's ID check and bank setup in one step.
 * "Later" closes it; the job card keeps saying what is left
 * (PayoutSetupJobNotice) and reminders follow.
 *
 * While setup is not offered (usePayoutSetupPaused: paused for everyone), the
 * button gives way to the paused notice; the pay is still held safely.
 */
export function HiredPayoutSetupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const setupPaused = usePayoutSetupPaused();
  const { start, loading } = useStartPayoutSetup("hired_prompt", () => onOpenChange(false));
  // JOB-340 / FTU-0683: an LLC picks a business account here, before any account exists (an account keeps its type).
  const { profile } = useCurrentUser();
  const biz = usePayoutBusinessChoice();
  const offerBusiness = !setupPaused && !profile?.stripe_account_id;
  const onStart = () => {
    const business = offerBusiness ? biz.body() : {};
    if (business) void start(business);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero title={setupPaused ? HIRED_PAYOUT_PAUSED_TITLE : HIRED_PAYOUT_TITLE} />
        <DialogBody>
          <p>{setupPaused ? HIRED_PAYOUT_PAUSED_BODY : HIRED_PAYOUT_BODY}</p>
          {setupPaused && <PayoutSetupPausedNotice compact className="mt-3" />}
          {offerBusiness && (
            <div className="mt-3 space-y-2">
              <PayoutBusinessFields isBusiness={biz.isBusiness} onIsBusiness={biz.setIsBusiness} businessName={biz.businessName}
                onBusinessName={biz.setBusinessName} disabled={loading} />
              {biz.nameMissing && <p role="alert" className="text-ds-13" data-payout-business-error="">{wordInLang("mny.ps.bizNameNeeded", "Enter your business's legal name, as it appears on its tax papers.")}</p>}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)} disabled={loading}>
            {setupPaused ? "OK" : "Later"}
          </DialogSecondaryAction>
          {!setupPaused && (
            <DialogPrimaryAction onClick={onStart} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BadgeDollarSign className="w-4 h-4 mr-2" />}
              {FINISH_PAYOUT_SETUP_LABEL}
            </DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
