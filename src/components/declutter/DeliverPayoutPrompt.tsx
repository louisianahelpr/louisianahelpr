/**
 * FTU-1271 (fix queue 12-03 Q3-19): the "Delivery booked. Add your bank to get paid." prompt after a first take lives
 * on the Deliver tab itself, not in the card the Helpr tapped. Taking a delivery refetches the open list (and the
 * route's suggestions) without it, so a prompt kept in the row unmounted with the row and mostly never showed.
 *
 * DeliverView wraps its screen in DeliverPayoutPromptHost; a row asks it through useDeliverPayoutOffer. A row drawn
 * outside the host (none today) keeps its own prompt, so the step is never lost.
 */
import { createContext, useContext, type ReactNode } from "react";
import { useHiredPayoutPrompt } from "@/components/payouts/useHiredPayoutPrompt";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";

type Offer = (userId: string) => Promise<boolean>;

const DeliverPayoutOfferContext = createContext<Offer | null>(null);

export function DeliverPayoutPromptHost({ children }: { children: ReactNode }) {
  const prompt = useHiredPayoutPrompt("delivery");
  return (
    <DeliverPayoutOfferContext.Provider value={prompt.offer}>
      {children}
      {prompt.open && <HiredPayoutSetupDialog open kind="delivery" onOpenChange={(o) => { if (!o) prompt.close(); }} />}
    </DeliverPayoutOfferContext.Provider>
  );
}

/**
 * The offer to call after a take goes through, and the row's own dialog (null under the host, whose dialog outlives
 * the row).
 */
export function useDeliverPayoutOffer(): { offer: Offer; dialog: ReactNode } {
  const hosted = useContext(DeliverPayoutOfferContext);
  const own = useHiredPayoutPrompt("delivery");
  if (hosted) return { offer: hosted, dialog: null };
  return {
    offer: own.offer,
    dialog: own.open ? <HiredPayoutSetupDialog open kind="delivery" onOpenChange={(o) => { if (!o) own.close(); }} /> : null,
  };
}
