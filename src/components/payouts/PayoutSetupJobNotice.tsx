import { BadgeDollarSign, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePayoutAfterHireOn } from "@/lib/payoutAfterHireSwitch";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { useStartPayoutSetup } from "@/hooks/useStartPayoutSetup";
import { PayoutSetupPausedNotice } from "@/components/payouts/PayoutSetupPausedNotice";
import { NextStep } from "@/components/ui/NextStep";
import { jobPayoutNextStep, payoutAccountReady, SET_UP_PAYOUTS_LABEL } from "@/lib/payoutAfterHire";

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
  const { start, loading } = useStartPayoutSetup("job_card");
  if (!on || !profile || payoutAccountReady(profile)) return null;
  return (
    <div role="status" data-payout-setup-job="" className="space-y-2">
      <div
        className="rounded-2xl px-4 py-3"
        // Inline, not `bg-card` (PaymentProblemNotice's reason: the T2 card rule).
        style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
      >
        <NextStep value={jobPayoutNextStep(amountLabel)} />
        {!setupPaused && (
          <div className="mt-3">
            {/* FTU-1455/1745: the outline pill, not a second solid primary; the job step's button stays the card's one primary. */}
            <Button type="button" variant="outline" className="w-full" onClick={() => void start()} disabled={loading} data-payout-setup-button="">
              {loading ? <Loader2 className="animate-spin" aria-hidden /> : <BadgeDollarSign aria-hidden />}
              {SET_UP_PAYOUTS_LABEL}
            </Button>
          </div>
        )}
      </div>
      {setupPaused && <PayoutSetupPausedNotice compact />}
    </div>
  );
}
