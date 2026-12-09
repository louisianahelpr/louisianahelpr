import type { RefObject } from "react";
import { WhatNextSheet } from "@/components/whatNext/WhatNextSheet";
import { BuyerTotal } from "@/components/declutter/BuyerTotal";
import { forPhrase, type NoDeliveryWay } from "@/lib/declutter/pickupWords";
import type { OfferOutcome } from "@/lib/declutter/offerOutcome";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { t } from "@/lib/i18n/language";

const MONEY = "font-semibold tabular-nums text-[hsl(var(--accent-ink))]";

/**
 * Board 79, "What next" after a Declutter offer, on the shared WhatNextSheet. The real rules
 * (the offer panel's own fine print): the seller has 48 hours to accept, say no or counter;
 * if they accept, the buyer has 24 hours to check out, and nothing is charged until then.
 * The pickup total is buyNowTotalCents (price + 5% + 70c); Helpr delivery is added at checkout.
 * The board's "Good for 24 hours" and "address unlocks" are not today's rules, so not shown.
 *
 * DEC-082 (deep audit 12-03): a seller with "Answer offers for me" on can answer at once. `outcome` says what really
 * happened: accepted (reserved for the buyer, check out by a time or it is a strike) or countered (the seller's price is
 * waiting for the buyer). Only an offer still waiting on the seller gets the 48-hour story.
 */
export function OfferSentWhatNext({ cents, outcome = { kind: "sent" }, onClose, onBrowse, onCheckout, onAnswer, way = "pickup", returnFocusTo }: {
  cents: number | null;
  outcome?: OfferOutcome;
  onClose: () => void;
  onBrowse: () => void;
  /** DEC-082: Go to checkout (this seller's checkout in Buying). */
  onCheckout?: () => void;
  /** DEC-082: Answer the seller's counter (the offer in Buying). */
  onAnswer?: (offerId: string) => void;
  way?: NoDeliveryWay;
  returnFocusTo?: RefObject<HTMLElement>;
}) {
  const pickupStep = { key: "pickup", label: t(way === "meetup" ? "osw.meet" : way === "none" ? "osw.delivered" : "osw.pickup"), detail: t("osw.thenPaid"), state: "later" as const };
  const offered = cents === null ? null : <>{t("osw.youOffered")} <BuyerTotal className={MONEY} priceCents={cents} /></>;
  const common = {
    open: cents !== null,
    onClose,
    // Send offer's form is gone by now, so the sheet has no button to give focus back to.
    onCloseAutoFocus: (e: Event) => {
      if (!returnFocusTo?.current?.isConnected) return;
      e.preventDefault();
      returnFocusTo.current.focus({ preventScroll: true });
    },
    secondary: { label: t("osw.keepBrowsing"), onClick: onBrowse },
  };
  if (outcome.kind === "sent" || cents === null) {
    return (
      <WhatNextSheet
        {...common}
        title={t("osw.title")}
        lead={t("osw.lead")}
        steps={cents === null ? [] : [
          // Audit 11-30 #6: the offer is said in the ONE price the buyer typed, fee included (owner 11-27), not the item price.
          { key: "offered", label: offered, detail: t("osw.48h"), state: "done" },
          { key: "answer", label: t("osw.answer"), detail: t("osw.letKnow"), state: "now" },
          // FTU-1050 (fix queue Q3-05): said before it happens, Remove in the cart is the strike-free way out.
          { key: "accepted", label: t("osw.ifAccepts"), detail: <>{t("osw.checkout")} <BuyerTotal priceCents={cents} className={MONEY} /> {forPhrase(way)} <span className="block">{t("osw.removeNoStrike")}</span></>, state: "later" },
          pickupStep,
        ]}
        primary={{ label: t("osw.gotIt"), acknowledge: true }}
      />
    );
  }
  if (outcome.kind === "accepted") {
    const when = orderWhen(outcome.checkoutBy);
    return (
      <WhatNextSheet
        {...common}
        title={t("osw.acceptedTitle")}
        lead={t("osw.acceptedLead", { when })}
        steps={[
          { key: "offered", label: offered, detail: t("osw.acceptedStep"), state: "done" },
          { key: "checkout", label: t("osw.checkoutBy", { when }), detail: <>{t("osw.checkoutHow")} <span className="block">{t("osw.removeNoStrike")}</span></>, state: "now" },
          pickupStep,
        ]}
        primary={onCheckout ? { label: t("osw.goCheckout"), onClick: onCheckout } : { label: t("osw.gotIt"), acknowledge: true }}
      />
    );
  }
  return (
    <WhatNextSheet
      {...common}
      title={t("osw.counterTitle")}
      lead={<>{t("osw.counterLead")} <BuyerTotal className={MONEY} priceCents={outcome.amountCents} /></>}
      steps={[
        { key: "offered", label: offered, state: "done" },
        { key: "answer", label: <>{t("osw.counterStep")} <BuyerTotal className={MONEY} priceCents={outcome.amountCents} /></>, detail: t("osw.counterDetail"), state: "now" },
        { key: "accepted", label: t("osw.ifYouAccept"), detail: <>{t("osw.checkout")} <BuyerTotal className={MONEY} priceCents={outcome.amountCents} /> {forPhrase(way)}</>, state: "later" },
        pickupStep,
      ]}
      primary={onAnswer ? { label: t("osw.answerIt"), onClick: () => onAnswer(outcome.offerId) } : { label: t("osw.gotIt"), acknowledge: true }}
    />
  );
}
