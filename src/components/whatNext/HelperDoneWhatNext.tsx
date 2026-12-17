import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { WhatNextSheet, type WhatNextStep } from "@/components/whatNext/WhatNextSheet";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePayoutAfterHireOn } from "@/lib/payoutAfterHireSwitch";
import { payoutAccountReady } from "@/lib/payoutAccountReady";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";
import { APPROVAL_WINDOW_HOURS, STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { STANDARD_PAYOUT_WINDOW } from "@/lib/payoutTiming";

/** What the Helpr's Done tap hands the sheet: when it was marked. */
/** JOB-306: posterFirst names who approves ("Sam approves"); absent, the role words. */
type DoneMoment = { jobId: string; at: string; posterFirst?: string | null };

// One host at a time (the Activity page mounts it). With no host mounted the tracker keeps
// its old toast, so a Done tapped anywhere else is still confirmed.
let openSheet: ((moment: DoneMoment) => void) | null = null;

/**
 * The tracker's success line for a step the Helpr just took. "done" opens board 81's
 * "What next" sheet when a host is mounted; every other step (and "done" with no host)
 * keeps the toast it always had.
 */
export function announceTransition(status: string, message: string, moment: DoneMoment) {
  if (status === "done" && openSheet) openSheet(moment);
  else toast.success(message);
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * Board 81, "What next" after the Helpr marks the job done, on the shared WhatNextSheet.
 * The poster approves (Now); if they have not answered in APPROVAL_WINDOW_HOURS, Helpr support
 * steps in and nothing is paid until the job is approved (owner 2026-10-23, escrowTiming.ts); then
 * the payout, sent STANDARD_PAYOUT_PHRASE; then reviews. No amount and no payout date: the tracker
 * does not hold the take-home, and the date is only known once the poster approves.
 */
export function HelperDoneWhatNextHost() {
  const [moment, setMoment] = useState<DoneMoment | null>(null);
  const navigate = useNavigate();
  const payoutSwitchOn = usePayoutAfterHireOn();
  useEffect(() => {
    openSheet = setMoment;
    return () => { if (openSheet === setMoment) openSheet = null; };
  }, []);
  const who = (moment?.posterFirst ?? "").trim();
  const sheet = (payoutPending: boolean) => (
    <WhatNextSheet
      open={!!moment}
      onClose={() => setMoment(null)}
      title="Nice work"
      lead={who ? `${who} can now check the work and approve it.` : "The person who posted it can now check the work and approve it."}
      steps={[
        { key: "done", label: "You marked it done", detail: moment ? `Today · ${timeOf(moment.at)}` : "Today", state: "done" },
        {
          key: "confirm",
          label: who ? `${who} approves` : "The person who posted it approves",
          detail: `If ${who || "they"} ${who ? "hasn't" : "haven't"} answered in ${APPROVAL_WINDOW_HOURS} hours, Helpr support steps in. Your pay stays held safely.`,
          state: "now",
        },
        ...payoutSetupStep(payoutPending),
        // JOB-306: the bank leg too, so nobody expects cash on day 3 (payoutTiming STANDARD_PAYOUT_WINDOW).
        { key: "paid", label: "You're paid", detail: `Sent ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after ${who || "they"} ${who ? "approves" : "approve"}, then in your bank ${STANDARD_PAYOUT_WINDOW}`, state: "later" },
        { key: "reviews", label: "You both leave reviews", detail: "It helps you get hired again", state: "later" },
      ]}
      primary={{ label: "Got it", acknowledge: true }}
      secondary={{ label: "Find your next job", onClick: () => { setMoment(null); navigate("/jobs"); } }}
    />
  );
  // The profile is read only while payouts-after-hire is on (owner 2026-10-25, PayoutSetupJobNotice's own rule).
  return payoutSwitchOn ? <WithPayoutReady render={sheet} /> : sheet(false);
}

/**
 * FTU-1738 (fix queue 1203 Q3-33): with payouts after hire on and the Helpr's payout account not ready, "You're paid"
 * was a promise the bank setup still stands between. The step before it says so. Nothing while the profile loads.
 */
function payoutSetupStep(pending: boolean): WhatNextStep[] {
  return pending ? [{ key: "payout-setup", label: t("jw.done.payoutSetup"), detail: t("jw.done.payoutSetupDetail"), state: "later" }] : [];
}

function WithPayoutReady({ render }: { render: (payoutPending: boolean) => ReactNode }) {
  const { profile } = useCurrentUser();
  return <>{render(!!profile && !payoutAccountReady(profile))}</>;
}
