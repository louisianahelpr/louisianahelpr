import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startCardSave } from "@/lib/declutter/api";
import { rememberAfterCard } from "@/lib/declutter/afterCard";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { openExternalUrl } from "@/lib/openExternalUrl";
import "@/lib/i18n/enDeclOffers";
import { t } from "@/lib/i18n/language";

/**
 * FTU-0769 (fix queue 1203): a bundle ask needs a saved card before the seller can accept it (declutter_answer_bundle
 * returns -1 and asks the buyer to save one). Buying had no way to save a card, so a first-time buyer could never get
 * the bundle the seller wanted to give them. This is the card step for a bundle: on the item page before the ask goes
 * (with `itemId`, so the ask opens again after Stripe's page: afterCard.ts "bundle"), and on Buying for an open ask
 * with no card on file (no `itemId`: the member stays on Declutter). Nothing is charged by saving a card.
 */
export function BundleCardStep({ body, itemId, bundleIds, offerId, note, onReturned, onCancel }: {
  body: string;
  itemId?: string;
  /**
   * DEC-077: Accept on a seller's offer in Buying uses this same step. With `itemId` and `offerId`, the offer is
   * remembered (afterCard.ts "answer") so Stripe's page brings the member back to that offer's card, Accept open again.
   */
  offerId?: string;
  /** The items ticked in the ask, remembered with it so they are ticked again after Stripe's page. */
  bundleIds?: string[];
  /** Said above the step's words (back from the card page with none saved). */
  note?: string;
  onReturned: () => void;
  onCancel?: () => void;
}) {
  const [opening, setOpening] = useState(false);
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2" role="group" aria-label={t("dof.card.add")} data-bundle-card-step="">
      {note && <p className="text-ds-13 text-foreground" role="status">{note}</p>}
      <p className="text-ds-13">{body}</p>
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
              if (itemId && offerId) rememberAfterCard(itemId, "answer", undefined, undefined, undefined, offerId);
              else if (itemId) rememberAfterCard(itemId, "bundle", undefined, undefined, bundleIds);
              await openExternalUrl(url, () => { setOpening(false); onReturned(); });
            } catch (err) {
              toast.error(declutterErrorMessage(err));
              setOpening(false);
            }
          }}
        >
          {opening ? t("dof.card.opening") : t("dof.card.add")}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={onCancel}>
            {t("dof.card.notNow")}
          </Button>
        )}
      </div>
    </div>
  );
}
