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
  FINISH_PAYOUT_SETUP_LABEL,
  HIRED_ID_STEP_LINE,
  HIRED_PAYOUT_BODY,
  HIRED_PAYOUT_PAUSED_BODY,
  HIRED_PAYOUT_PAUSED_TITLE,
  HIRED_PAYOUT_TITLE,
} from "@/lib/payoutAfterHire";
import { needsIdentityCheck } from "@/lib/identityCheck";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { BusinessChoiceBeforeAccount } from "@/components/payouts/PayoutBusinessFields";
import "@/lib/i18n/enDeclPayout";
import "@/lib/i18n/enMoneyPages";

/**
 * "You're hired. Set up payouts to get paid." (owner decision 2026-10-25,
 * switch payout_after_hire). Opens right after an accept goes through for a
 * Helpr whose payout account is not ready: the job is theirs already, their
 * pay waits, and one button runs Stripe's bank setup (FTU-1435: never the ID check, which is its own step: a Helpr
 * who still needs it reads HIRED_ID_STEP_LINE under the body).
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
  // FTU-1435: the ID check is a separate Stripe step before heading out; say so here, so a newcomer who finishes payout
  // setup is not surprised by "Verify your ID" on the job card. Jobs only: a delivery Helpr verified to take it.
  const { profile } = useCurrentUser();
  const idStillNeeded = !delivery && needsIdentityCheck(profile);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero title={title} />
        <DialogBody>
          <p>{body}</p>
          {idStillNeeded && <p data-hired-id-step="">{wordInLang("mny.hp.idLine", HIRED_ID_STEP_LINE)}</p>}
          {offerBusiness && business && <BusinessChoiceBeforeAccount business={business} />}
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)} disabled={loading}>
            {setupPaused ? wordInLang("mny.hp.ok", "OK") : wordInLang("mny.hp.later", "Later")}
          </DialogSecondaryAction>
          {!setupPaused && (
            <DialogPrimaryAction onClick={() => void start()} disabled={loading || hireCatchingUp} aria-busy={hireCatchingUp || undefined}>
              {loading || hireCatchingUp ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BadgeDollarSign className="w-4 h-4 mr-2" />}
              {wordInLang("mny.hp.finish", FINISH_PAYOUT_SETUP_LABEL)}
            </DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
