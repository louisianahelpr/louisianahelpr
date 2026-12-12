/**
 * Shown under an address when the lookup found the area but not the house (useExactAddressPoint). FTU-0850 (owner
 * 2026-12-11): the seller can post or save anyway and confirms the spot before the first pickup (ConfirmPickupSpot).
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import "@/lib/i18n/enDeclSell";
import { t, useLanguage } from "@/lib/i18n/language";

export function AddressNeedsExactSpot({ typedAddress, inexact, locating, shareMyLocation, saving = false }: {
  typedAddress: string;
  inexact: { address: string } | null;
  locating: boolean;
  shareMyLocation: () => Promise<unknown>;
  /** Set up selling and Pickup places save an address, they don't post an item. */
  saving?: boolean;
}) {
  useLanguage();
  // Said on the page: toast.success renders nothing (src/lib/toastPolicy.ts). Only for the address it was pressed on.
  const [usedFor, setUsedFor] = useState<string | null>(null);
  const typed = typedAddress.trim();
  if (usedFor === typed && !inexact) return <p role="status" className="text-ds-13 font-semibold text-foreground" data-address-spot-used="">{t("dsl.exactSpot.used")}</p>;
  // Editing the address hides this: the next lookup is about the new text.
  if (!inexact || inexact.address !== typed) return null;
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-muted/40 p-3 text-ds-13 text-foreground" role="status" data-address-needs-exact-spot="">
      <p className="font-semibold">{t("dsl.exactSpot.head")}</p>
      <p>{t(saving ? "dsl.exactSpot.saveNow" : "dsl.exactSpot.postNow")}</p>
      <p>{t("dsl.exactSpot.noDelivery")}</p>
      <p>{t("dsl.exactSpot.hereNow")}</p>
      <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={locating} aria-label={locating ? undefined : t("dsl.exactSpot.btnAria")}
        onClick={() => { shareMyLocation().then(() => setUsedFor(inexact.address), (err: unknown) => toast.error(declutterErrorMessage(err))); }}>
        {locating ? t("dsl.exactSpot.finding") : t("dsl.exactSpot.btn")}
      </Button>
    </div>
  );
}
