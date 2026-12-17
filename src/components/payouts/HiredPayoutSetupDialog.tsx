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
import { usePayoutSetupBlock, usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";
import {
  HIRED_PAYOUT_BODY,
  HIRED_PAYOUT_PAUSED_BODY,
  HIRED_PAYOUT_PAUSED_TITLE,
  HIRED_PAYOUT_TITLE,
  SET_UP_PAYOUTS_LABEL,
} from "@/lib/payoutAfterHire";
import { useLanguage } from "@/lib/i18n/language";
import { needsIdentityCheck, useMyIdentityProfile } from "@/lib/identityCheck";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { wordInLang } from "@/lib/i18n/inLang";
import { BusinessChoiceBeforeAccount } from "@/components/payouts/PayoutBusinessFields";
import "@/lib/i18n/enDeclPayout";
import "@/lib/i18n/enMoneyPages";

/**
 * "You're hired. Set up payouts to get paid." (owner decision 2026-10-25,
 * switch payout_after_hire). Opens right after an accept goes through for a
 * Helpr whose payout account is not ready: the job is theirs already, their
 * pay waits, and one button opens Stripe's payout setup (their details and bank).
 * JOB-176 / FTU-0317 / FTU-0509 / FTU-0740: that is not the ID check. A Helpr
 * who still needs the ID check (Stripe Identity, photo ID + selfie) reads that it
 * is a separate step, needed before "I'm on my way" (HiredIdStepLine).
 * "Later" closes it; the job card keeps saying what is left
 * (PayoutSetupJobNotice) and reminders follow.
 *
 * While setup is not offered (usePayoutSetupPaused: paused for everyone), the
 * button gives way to the paused notice; the pay is still held safely.
 */
export function HiredPayoutSetupDialog({
  open,
  onOpenChange,
  kind = "job",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** DEC-210: "delivery" after a Helpr takes a Declutter delivery; the job words stay for jobs. */
  kind?: "job" | "delivery";
}) {
  // FTU-0324: this dialog exists because the member was just hired, so only "paused" (setup off for everyone) is the
  // paused state. A not-hired answer here is a hire answer still catching up: the button shows, waiting, and the
  // not-hired note ("once you're hired") never shows next to "You're hired".
  // The button waits only while the hire answer is still loading. Once it has settled (false, or the read failed) the
  // button works: stripe-connect decides on its own and answers 403 with the needs-hire words if it refuses.
  const block = usePayoutSetupBlock();
  const hireStatus = usePayoutSetupHireStatus();
  const setupPaused = usePayoutSetupPaused() && block !== "needs_hire";
  const hireCatchingUp = block === "needs_hire" && !hireStatus.settled;
  const { t } = useLanguage();
  const delivery = kind === "delivery";
  const title = delivery
    ? t(setupPaused ? "dpo.hiredDelivery.pausedTitle" : "dpo.hiredDelivery.title")
    // JOB-345: the job words in the member's language (the English constants stay equal to the server's words).
    : setupPaused ? wordInLang("mny.hp.pausedTitle", HIRED_PAYOUT_PAUSED_TITLE) : wordInLang("mny.hp.title", HIRED_PAYOUT_TITLE);
  const body = delivery
    ? t(setupPaused ? "dpo.hiredDelivery.pausedBody" : "dpo.hiredDelivery.body")
    : setupPaused ? wordInLang("mny.hp.pausedBody", HIRED_PAYOUT_PAUSED_BODY) : wordInLang("mny.hp.body", HIRED_PAYOUT_BODY);
  const { start, loading, business } = useStartPayoutSetup("hired_prompt", () => onOpenChange(false));
  // JOB-340 / FTU-0683: the LLC choice, as on the Money page, while no payout account exists yet (one on file keeps its type).
  const offerBusiness = !setupPaused && !!business;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero title={title} />
        <DialogBody>
          <p>{body}</p>
          {!delivery && <HiredIdStepLine />}
          {offerBusiness && business && <BusinessChoiceBeforeAccount business={business} />}
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)} disabled={loading}>
            {setupPaused ? wordInLang("mny.hp.ok", "OK") : wordInLang("mny.hp.later", "Later")}
          </DialogSecondaryAction>
          {!setupPaused && (
            <DialogPrimaryAction onClick={() => void start()} disabled={loading || hireCatchingUp} aria-busy={hireCatchingUp || undefined}>
              {loading || hireCatchingUp ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BadgeDollarSign className="w-4 h-4 mr-2" />}
              {/* FTU-0339: the button matches the title ("Set up payouts to get paid") and the card's button; "Finish" read
                  as if they had started. */}
              {wordInLang("mny.hp.setUp", SET_UP_PAYOUTS_LABEL)}
            </DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * FTU-0317 / FTU-0509: the ID check is its own step; only for a Helpr who still needs it. Mounted only while the dialog
 * is open, so the one profile read (useMyIdentityProfile, as the job card's ID line) happens only then; an unreadable
 * answer shows nothing (the card and the server still hold the step).
 */
function HiredIdStepLine() {
  useIdentityCheckOnStore(); // redraw when the switch's answer lands
  const profile = useMyIdentityProfile();
  if (!needsIdentityCheck(profile)) return null;
  return (
    <p className="mt-2" data-hired-id-step="">
      {wordInLang("mny.hp.idStep", "Your ID check is a separate step: before you head out, Stripe checks a photo ID and a selfie. You can't tap I'm on my way until it's done.")}
    </p>
  );
}
