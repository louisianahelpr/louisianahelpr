import { usePayoutRowState } from "@/hooks/usePayoutRowState";
import { useStripeConnectStatus } from "@/hooks/useStripeConnectStatus";
import { PayoutStatusRow } from "./PayoutStatusRow";

const RESERVE = { kind: "reserve" } as const;

/**
 * The Profile landing's getting-started slot: can we pay you.
 *
 * Its own component (#185, Q1816 ui-sweep #3491) so that ProfileLanding can
 * put a SectionBoundary around it. The payout status is a live Stripe call
 * through an edge function; when its answer was malformed, the hook's render
 * loop ("Maximum update depth exceeded") took down the WHOLE /profile page.
 * A malformed or failed answer is meant to render this slot's own `error`
 * row (We couldn't check your payout account. Retry), and anything worse now
 * stays inside this slot, with the rest of the page still usable.
 */
export function PayoutSlot({ onSetUp }: { onSetUp: () => void }) {
  // Owned here rather than passed in, see the note in `types.ts`. Cached, so
  // re-opening Profile in the same session paints the payout state on the
  // first frame instead of re-asking Stripe every mount.
  const { payoutPrompt, refetchStatus } = useStripeConnectStatus();
  // Owner ruling 2026-10-23 (paused) and 2026-10-25 (not hired yet).
  const row = usePayoutRowState();

  // The row disappears completely once it has nothing to say.
  // FTU-0600: setup not offered (paused or not hired yet) draws nothing at
  // all, not the loading reserve and not the "couldn't check" row.
  if (payoutPrompt.kind === "none" || row === "hidden") return null;
  // FTU-1412: while the hire answer loads, hold the row's space with its
  // reserve (it offers nothing), so the page below does not jump.
  const prompt = row === "pending" ? RESERVE : payoutPrompt;
  return (
    /* NO CARD BEHIND THIS BANNER. Owner, 2026-09-11: remove the white card
       behind "Finish setting up". `PayoutStatusRow` draws its own bordered,
       sienna-tinted surface, so a `liquid-glass` box behind it would be a box
       inside a box. */
    <div className="space-y-2">
      <PayoutStatusRow
        prompt={prompt}
        onSetUp={onSetUp}
        onRetry={refetchStatus}
        // Always false here (a paused or not-yet-hired row returned above as
        // "hidden"); passed so the row's own paused rule stays wired
        // (payoutSetupPausedEntryPoints guard).
        setupPaused={false}
      />
    </div>
  );
}
