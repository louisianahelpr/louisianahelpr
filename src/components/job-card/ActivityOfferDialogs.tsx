import { lazy, Suspense, useState } from "react";
import type { useActivityActions } from "@/components/job-card/useActivityActions";
import { PaymentHeldDialog } from "@/components/job-card/PaymentHeldDialog";
import { HelperDoneWhatNextHost } from "@/components/whatNext/HelperDoneWhatNext";
import { optionalLazy } from "@/lib/optionalLazy";

// Dialogs mount only on a user action, so lazy-loading keeps their subtrees
// out of the initial chunk entirely.
const AwardGateDialog = lazy(() =>
  import("@/components/AwardGateDialog").then((m) => ({ default: m.AwardGateDialog })),
);
// Q2544: optional (usually not due); a failed chunk draws nothing instead of breaking /jobs.
const SmsPhonePrompt = optionalLazy(
  () => import("@/components/notificationPreferences/SmsPhonePrompt").then((m) => ({ default: m.SmsPhonePrompt })),
  "SmsPhonePrompt",
);
const HiredPayoutSetupDialog = lazy(() =>
  import("@/components/payouts/HiredPayoutSetupDialog").then((m) => ({ default: m.HiredPayoutSetupDialog })),
);

/**
 * The pop-ups an offer's send or accept can open on Activity: the award gate
 * (setup still owed) and the
 * "payment is held" notice (Q997). Moved out of JobListPage unchanged apart
 * from the Q997 one (componentSizeRatchet: that page may only shrink).
 */
export function ActivityOfferDialogs({
  actions,
}: {
  actions: ReturnType<typeof useActivityActions>;
}) {
  // FTU-0346: a first hire opened three pop-ups in a row (add your bank, You're hired, add your phone). The phone ask
  // is a row inside "You're hired" now, and its own sheet opens only from that tap.
  const [textsAsked, setTextsAsked] = useState(false);
  return (
    <>
      {actions.awardBlockReason && (
        <Suspense fallback={null}>
          <AwardGateDialog
            open={!!actions.awardBlockReason}
            onOpenChange={(o) => {
              if (!o) actions.closeAwardGate();
            }}
            reason={actions.awardBlockReason}
            pendingMissing={actions.acceptPendingMissing}
          />
        </Suspense>
      )}
      {/* Q997: "the payment is held" after an offer is sent or an accept completes. */}
      <PaymentHeldDialog side={actions.paymentHeldSide} who={actions.paymentHeldWho} onClose={() => actions.setPaymentHeldSide(null)}
        texts={<Suspense fallback={null}><SmsPhonePrompt moment="first_hire" onRowTap={() => { setTextsAsked(true); actions.setPaymentHeldSide(null); }} /></Suspense>} />
      {/* Owner 2026-10-25 (payout_after_hire): "You're hired. Add your bank to get paid." FTU-0323 / FTU-0510 (fix
          queue 12-03 Q3-23): it used to be the only thing a first-time Helpr saw, so they never learned the job day.
          When it closes, the "You're hired" steps open next. */}
      {actions.hiredPayout?.open && (
        <Suspense fallback={null}>
          <HiredPayoutSetupDialog open needs={actions.hiredPayout.needs} onOpenChange={(o) => { if (!o) { actions.hiredPayout?.close(); actions.setPaymentHeldSide("helpr"); } }} />
        </Suspense>
      )}
      {/* Owner-approved 2026-10-27: the one-time "Add your phone" ask at a Helpr's FIRST hire (the server decides),
          never on top of another of these pop-ups. */}
      {textsAsked && !actions.awardBlockReason && !actions.paymentHeldSide && !actions.hiredPayout?.open && (
        <Suspense fallback={null}>
          <SmsPhonePrompt moment="first_hire" />
        </Suspense>
      )}
      {/* Board 81: the Helpr's "What next" after marking a job done (opened by JobTracking). */}
      <HelperDoneWhatNextHost />
    </>
  );
}
