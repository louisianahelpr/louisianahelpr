/**
 * Q2471 (2) (owner 2026-10-29, "Declutter buyer offer helper: Make an offer shows Claude's suggested amount"): inside
 * the buyer's open offer box, Claude's fair offer for this item (declutter-ai-reply, mode "offer"), as one tap that
 * fills the amount. The buyer still reads the bill and presses Send offer; nothing is sent or saved here. A failed or
 * refused suggestion shows nothing: it is extra help, and the box works without it.
 */
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { requestSuggestedOffer } from "@/lib/declutter/aiReply";
import { OFFER_CHIP_PERCENTS, offerChipCents } from "@/lib/declutter/money";
import { oneItemTotalDollars } from "./BuyerPrice";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclOffers";

/**
 * DEC-119 / FTU-1780: the app never recommends an offer it then warns against. A pick under the lowest quick chip (20% off)
 * is raised to that chip before it shows, and its reason (written for the model's own number) is dropped when it was raised.
 */
function suggestionFor(offerCents: number, priceCents: number, reason: string): { offerCents: number; reason: string } {
  const lowestChip = offerChipCents(priceCents, Math.max(...OFFER_CHIP_PERCENTS));
  if (lowestChip !== null && offerCents < lowestChip) return { offerCents: lowestChip, reason: "" };
  return { offerCents, reason };
}

export function OfferSuggestion({ itemId, priceCents, onUse }: { itemId: string; priceCents: number; onUse: (offerCents: number) => void }) {
  const suggestion = useQuery({
    queryKey: ["declutter-offer-suggestion", itemId, getLang()],
    queryFn: () => requestSuggestedOffer(itemId, getLang()),
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (suggestion.isPending) {
    // DEC-118: the row keeps the pill's height while it waits, so the amount field and the bill below never jump.
    return (
      <div className="flex min-h-11 items-center gap-2" data-offer-suggestion-loading="">
        <span aria-hidden className="h-8 w-28 animate-pulse rounded-full bg-muted" />
        <p role="status" className="text-ds-11 text-muted-foreground">{t("dof.sug.finding")}</p>
      </div>
    );
  }
  if (suggestion.isError || !suggestion.data) return null;
  const { offerCents, reason } = suggestionFor(suggestion.data.offerCents, priceCents, suggestion.data.reason);
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2" data-offer-suggestion="">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="rounded-full"
        onClick={() => onUse(offerCents)}
      >
        {/* Audit 11-30 #6: the fee-included figure, as the box and its chips show it. */}
        {t("dof.sug.offer", { amount: oneItemTotalDollars(offerCents) })}
      </Button>
      {reason && <span className="text-ds-11 text-muted-foreground">{reason}</span>}
    </div>
  );
}
