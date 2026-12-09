import { BadgeDollarSign, IdCard, Loader2 } from "lucide-react";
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
  HIRED_PAYOUT_BODY,
  HIRED_PAYOUT_PAUSED_BODY,
  HIRED_PAYOUT_PAUSED_TITLE,
  HIRED_PAYOUT_TITLE,
} from "@/lib/payoutAfterHire";
import { needsIdentityCheck, openIdentityCheckOrSay, useMyIdentityProfile } from "@/lib/identityCheck";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPayout";

/**
 * "You're hired. Set up payouts to get paid." (owner decision 2026-10-25,
 * switch payout_after_hire). Opens right after an accept goes through for a
 * Helpr whose payout account is not ready: the job is theirs already, their
 * pay waits, and the main button opens payout setup, which is the bank only.
 * "Later" closes it; the job card keeps saying what is left
 * (PayoutSetupJobNotice) and reminders follow.
 *
 * JOB-176 (+FTU-0317, FTU-1435): the app's ID check (Stripe Identity, a photo ID
 * and a selfie) is a separate step that payout setup never covers. When the
 * Helpr still needs it (needsIdentityCheck), a job hire also shows that step,
 * with its own Verify button, so it is no surprise on the job day when
 * "I'm on my way" is refused. A delivery keeps its own words (the delivery
 * gate asks for the ID at the take). Verify opens the ID sheet, then closes
 * this dialog; the host (ActivityOfferDialogs) holds the "You're hired" steps
 * until the ID sheet is closed, so no two sheets stack (Q3-06 review 2). The
 * job card's payout notice is the way back to payout setup.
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
    : setupPaused ? HIRED_PAYOUT_PAUSED_TITLE : HIRED_PAYOUT_TITLE;
  const body = delivery
    ? t(setupPaused ? "dpo.hiredDelivery.pausedBody" : "dpo.hiredDelivery.body")
    : setupPaused ? HIRED_PAYOUT_PAUSED_BODY : HIRED_PAYOUT_BODY;
  const { start, loading } = useStartPayoutSetup("hired_prompt", () => onOpenChange(false));
  const me = useMyIdentityProfile();
  const showIdStep = !delivery && needsIdentityCheck(me);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero title={title} />
        <DialogBody>
          <p>{body}</p>
          {showIdStep && (
            <div className="mt-3 flex items-start gap-3 rounded-ds-md border border-border p-3" data-hired-id-step="">
              <IdCard className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 space-y-2">
                <p>{t("dpo.hiredId.line")}</p>
                <Button variant="outline" size="sm" className="rounded-full" onClick={() => { openIdentityCheckOrSay("accept"); onOpenChange(false); }} disabled={loading}>
                  {t("dpo.hiredId.verify")}
                </Button>
              </div>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)} disabled={loading}>
            {setupPaused ? "OK" : "Later"}
          </DialogSecondaryAction>
          {!setupPaused && (
            <DialogPrimaryAction onClick={() => void start()} disabled={loading || hireCatchingUp} aria-busy={hireCatchingUp || undefined}>
              {loading || hireCatchingUp ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BadgeDollarSign className="w-4 h-4 mr-2" />}
              {FINISH_PAYOUT_SETUP_LABEL}
            </DialogPrimaryAction>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
