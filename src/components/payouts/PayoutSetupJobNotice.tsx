import { BadgeDollarSign, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { JOB_ACTION_CHIP_CLASS, JOB_ROW_LABEL_CLASS, jobActionChipStyle } from "@/components/job-card/JobActionRow";
import { usePayoutAfterHireOn } from "@/lib/payoutAfterHireSwitch";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePayoutChecking } from "@/hooks/usePayoutChecking";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { NextStep } from "@/components/ui/NextStep";
import { jobPayoutNextStep, payoutAccountReady, PAYOUT_CHECKING_HELD, PAYOUT_CHECKING_LINE, SET_UP_PAYOUTS_LABEL } from "@/lib/payoutAfterHire";
import { PayoutBusinessFields } from "@/components/payouts/PayoutBusinessFields";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMoneyPages";

/**
 * "Next: finish payout setup · your $X is held until then" (A3-29, audit 11-01: the shared next-step line, with no
 * deadline because the money waits; one button, Set up payouts). Owner decision 2026-10-25, switch
 * payout_after_hire). On the hired Helpr's own job card while their payout
 * account is not ready, with the one button that runs Stripe's ID check and
 * bank setup. Renders nothing when the switch is off for them, while their
 * profile is loading, or once payouts are ready.
 *
 * While setup is not offered (usePayoutSetupPaused) the button gives way to
 * the paused notice: the pay is held either way.
 */
export function PayoutSetupJobNotice({ amountLabel }: { amountLabel: string | null }) {
  const on = usePayoutAfterHireOn();
  const { profile } = useCurrentUser();
  const setupPaused = usePayoutSetupPaused();
  const checking = usePayoutChecking(on && !!profile?.stripe_account_id && !payoutAccountReady(profile));
  const { start, loading, business } = useStartPayoutSetup("job_card");
  if (!on || !profile || payoutAccountReady(profile)) return null;
  // FTU-1437: the bank details are in and Stripe is checking them. Nothing to press, so no button and no "Next".
  if (checking) {
    return (
      <div role="status" data-payout-setup-job="checking" className="rounded-2xl px-4 py-3 text-sm" style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}>
        <p className="font-semibold">{wordInLang("mny.hp.checking", PAYOUT_CHECKING_LINE)}</p>
        {amountLabel && <p className="mt-1 text-muted-foreground">{wordInLang("mny.hp.checkingHeld", PAYOUT_CHECKING_HELD.replace("{amount}", () => amountLabel), { amount: amountLabel })}</p>}
      </div>
    );
  }
  // JOB-345: the next step in the member's language.
  const started = !!profile.stripe_account_id;
  const step = jobPayoutNextStep(amountLabel, started);
  const shown = {
    ...step,
    text: wordInLang(started ? "mny.hp.finish" : "mny.hp.setUp", step.text),
    by: wordInLang("mny.hp.paidAfter", step.by, { amount: amountLabel ?? wordInLang("mny.hp.pay", "pay") }),
  };
  return (
    <div role="status" data-payout-setup-job="" className="space-y-2">
      <div
        className="rounded-2xl px-4 py-3"
        // Inline, not `bg-card` (PaymentProblemNotice's reason: the T2 card rule).
        style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
      >
        <NextStep value={shown} />
        {!setupPaused && (
          <div className="mt-3 space-y-3">
            {/* JOB-340 / FTU-0683: the LLC choice, as on the Money page, while no payout account exists yet. */}
            {business && !profile.stripe_account_id && <PayoutBusinessFields {...business} />}
            {/* FTU-0534: an outlined chip, not a second glossy primary under the step row's own (one primary per card). */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={JOB_ACTION_CHIP_CLASS}
              style={jobActionChipStyle("neutral")}
              data-payout-setup-job-button=""
              onClick={() => void start()}
              disabled={loading}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeDollarSign className="w-4 h-4" />}
              <span className={JOB_ROW_LABEL_CLASS}>{wordInLang("mny.hp.setUp", SET_UP_PAYOUTS_LABEL)}</span>
            </Button>
          </div>
        )}
      </div>
      {setupPaused && <PayoutSetupPausedNotice compact />}
    </div>
  );
}
