import { useRef, type ReactNode } from "react";
import { BadgeDollarSign, CheckCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { identityView, needsIdentityCheck, openIdentityCheckOrSay, useMyIdentityProfile } from "@/lib/identityCheck";
import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { wordInLang } from "@/lib/i18n/inLang";
import { BusinessChoiceBeforeAccount } from "@/components/payouts/PayoutBusinessFields";
import "@/lib/i18n/enDeclPayout";
import "@/lib/i18n/enMoneyPages";
import { ID_VERIFIED_LABEL } from "@/components/profile/IdVerifiedPill";

/**
 * "You're hired. Set up payouts to get paid." (owner decision 2026-10-25,
 * switch payout_after_hire). Opens right after an accept goes through for a
 * Helpr whose payout account is not ready: the job is theirs already, their
 * pay waits, and one button opens Stripe's payout setup (their details and bank).
 * JOB-176 / FTU-0317 / FTU-0509 / FTU-0740: that is not the ID check. A Helpr
 * hired for a job who still needs the ID check (Stripe Identity, photo ID +
 * selfie, needed before "I'm on my way") gets the two steps as two rows, each
 * with its own button and a check once done (HiredSteps).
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
  needs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** DEC-210: "delivery" after a Helpr takes a Declutter delivery; the job words stay for jobs. */
  kind?: "job" | "delivery";
  /** What the accept's own profile read found still to do (useHiredPayoutPrompt). Left out: payouts only, until the ID read answers. */
  needs?: { identity: boolean; payouts: boolean };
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
  useIdentityCheckOnStore(); // redraw when the switch's answer lands
  // Re-read each time the ID sheet closes, so the row gets its check. Until it answers, the accept's own read stands.
  const identityProfile = useMyIdentityProfile();
  const idNeeded = !delivery && (identityProfile ? needsIdentityCheck(identityProfile) : !!needs?.identity);
  // Once the ID step has shown it stays, checked off, so the sheet does not change shape under the member.
  const idStepShown = useRef(false);
  if (idNeeded) idStepShown.current = true;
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
  if (idStepShown.current) {
    return (
      <HiredSteps
        open={open}
        onOpenChange={onOpenChange}
        idNeeded={idNeeded}
        idStatus={identityProfile?.idv_status ?? null}
        payoutsNeeded={needs?.payouts !== false}
        payoutsPaused={setupPaused}
        payoutsWaiting={hireCatchingUp}
      />
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero title={title} />
        <DialogBody>
          <p>{body}</p>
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
 * JOB-176: the two steps left after a hire, as two rows. Doing either leaves the other in place; "Later" closes the
 * sheet and the job card keeps both steps.
 */
function HiredSteps({ open, onOpenChange, idNeeded, idStatus, payoutsNeeded, payoutsPaused, payoutsWaiting }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  idNeeded: boolean;
  idStatus: string | null;
  payoutsNeeded: boolean;
  payoutsPaused: boolean;
  payoutsWaiting: boolean;
}) {
  const { start, loading, business } = useStartPayoutSetup("hired_prompt", () => onOpenChange(false));
  const view = identityView(idStatus);
  const idBeingChecked = idNeeded && (view === "checking" || view === "with_team");
  const two = payoutsNeeded && !payoutsPaused;
  const busy = loading || payoutsWaiting;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} data-hired-payout-setup="">
        <DialogHero
          title={two
            ? wordInLang("mny.hp.twoTitle", "You're hired. Two quick steps before the job.")
            : wordInLang("mny.hp.oneTitle", "You're hired. One quick step before the job.")}
        />
        <DialogBody>
          <ol className="space-y-3">
            <HiredStep
              name="id"
              done={!idNeeded}
              label={idNeeded ? wordInLang("mny.hp.idLabel", "Verify your ID") : wordInLang("mny.hp.idDone", ID_VERIFIED_LABEL)}
              detail={!idNeeded ? null : idBeingChecked
                ? wordInLang("mny.hp.idChecking", "Your ID is being checked now. We'll tell you when it's done.")
                : wordInLang("mny.hp.idDetail", "Before you head out, Stripe checks a photo ID and a selfie. About 2 minutes. You can't tap I'm on my way until it's done.")}
              action={idNeeded && !idBeingChecked ? (
                <Button type="button" className="w-full" onClick={() => openIdentityCheckOrSay("accept")}>
                  {wordInLang("mny.hp.idLabel", "Verify your ID")}
                </Button>
              ) : null}
            />
            <HiredStep
              name="payouts"
              done={!payoutsNeeded}
              label={payoutsNeeded ? wordInLang("mny.hp.setUp", SET_UP_PAYOUTS_LABEL) : wordInLang("mny.hp.payoutsDone", "Payouts are set up")}
              detail={!payoutsNeeded ? null : payoutsPaused
                ? wordInLang("mny.hp.payoutsHeld", "Your pay for this job is held safely until your payout account is ready.")
                : wordInLang("mny.hp.payoutsDetail", "Your details and your bank, a few minutes, once. Your pay for this job is held safely until then.")}
              action={two ? (
                <>
                  {business && <BusinessChoiceBeforeAccount business={business} />}
                  <Button type="button" variant={idNeeded ? "outline" : "default"} className="w-full" onClick={() => void start()} disabled={busy} aria-busy={busy || undefined}>
                    {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BadgeDollarSign className="w-4 h-4 mr-2" />}
                    {wordInLang("mny.hp.setUp", SET_UP_PAYOUTS_LABEL)}
                  </Button>
                </>
              ) : null}
            />
          </ol>
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction onClick={() => onOpenChange(false)} disabled={loading}>
            {(idNeeded && !idBeingChecked) || two ? wordInLang("mny.hp.later", "Later") : wordInLang("mny.hp.ok", "OK")}
          </DialogSecondaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HiredStep({ name, done, label, detail, action }: { name: "id" | "payouts"; done: boolean; label: string; detail: string | null; action: ReactNode }) {
  return (
    <li className="space-y-2 rounded-xl border border-border/60 p-3 text-left" data-hired-step={name} data-done={done ? "" : undefined}>
      <p className="flex items-center gap-2 font-semibold text-foreground">
        {done && <CheckCircle className="w-4 h-4 shrink-0" style={{ color: "hsl(var(--accent-ink))" }} aria-hidden />}
        {label}
      </p>
      {detail && <p>{detail}</p>}
      {action}
    </li>
  );
}
