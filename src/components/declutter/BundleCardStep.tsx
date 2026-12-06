import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startCardSave } from "@/lib/declutter/api";
import { rememberAfterCard } from "@/lib/declutter/afterCard";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { openExternalUrl } from "@/lib/openExternalUrl";
import "@/lib/i18n/enDeclOffers";
import "@/lib/i18n/enOffer";
import { t } from "@/lib/i18n/language";

/**
 * FTU-0769 (fix queue 1203): a bundle ask needs a saved card before the seller can accept it (declutter_answer_bundle
 * returns -1 and asks the buyer to save one). Buying had no way to save a card, so a first-time buyer could never get
 * the bundle the seller wanted to give them. This is the card step for a bundle: on the item page before the ask goes
 * (with `itemId`, so the ask opens again after Stripe's page: afterCard.ts "bundle"), and on Buying for an open ask
 * with no card on file (no `itemId`: the member stays on Declutter). Nothing is charged by saving a card.
 */
export function BundleCardStep({ body, itemId, note, onReturned, onCancel }: {
  body: string;
  itemId?: string;
  /** Said above the step's words (back from the card page with none saved). */
  note?: string;
  onReturned: () => void;
  onCancel?: () => void;
}) {
  const [opening, setOpening] = useState(false);
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2" role="group" aria-label={t("offer.addCard")} data-bundle-card-step="">
      {note && <p className="text-sm text-foreground" role="status">{note}</p>}
      <p className="text-sm">{body}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          size="sm"
          className="w-full rounded-full"
          disabled={opening}
          onClick={async () => {
            setOpening(true);
            try {
              const url = await startCardSave();
              if (itemId) rememberAfterCard(itemId, "bundle");
              await openExternalUrl(url, () => { setOpening(false); onReturned(); });
            } catch (err) {
              toast.error(declutterErrorMessage(err));
              setOpening(false);
            }
          }}
        >
          {opening ? t("offer.opening") : t("offer.addCard")}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={onCancel}>
            {t("offer.notNow")}
          </Button>
        )}
      </div>
    </div>
  );
}
