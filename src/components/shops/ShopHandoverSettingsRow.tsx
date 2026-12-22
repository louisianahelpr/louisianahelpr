import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import HandoverModePicker from "./ShopHandoverModePicker";
import ShopDeliveryPicker from "./ShopDeliveryPicker";
import { fetchHandoverMode, type HandoverMode } from "@/lib/shops/handover";
import { fetchDeliveryOffer, type DeliveryOffer } from "@/lib/shops/delivery";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** SHO-103: the closed row's second line, from the saved handover mode and delivery offer. */
export function handoverSummary(mode: HandoverMode, offer: DeliveryOffer): string {
  const helpr = offer.helpr_delivery === true;
  if (mode === "in_person" && !offer.delivers && !helpr) return tr("shb.set.sumDefault");
  const parts = [tr(mode === "porch" ? "shb.set.sumPorch" : "shb.set.sumInPerson")];
  if (offer.delivers) {
    parts.push(offer.fee_cents > 0
      ? tr("shb.set.sumDeliverFee", { n: offer.radius_miles, fee: `$${Math.round(offer.fee_cents / 100)}` })
      : tr("shb.set.sumDeliverFree", { n: offer.radius_miles }));
  }
  if (helpr) parts.push(tr("shb.set.sumHelpr"));
  return parts.join(" · ");
}

/** Before the first order: the handover and delivery choices behind one closed row (the defaults hold meanwhile). */
export function HandoverSettingsRow({ shopId }: { shopId: string }) {
  const [open, setOpen] = useState(false);
  // SHO-103: the closed row says what is set (the pickers' own reads, so opening them is instant), never "Buyers pick
  // up from you" after the owner turned delivery on. Until both reads are in (or if one fails) it keeps the default line.
  const mode = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId) });
  const offer = useQuery({ queryKey: ["shops", "delivery-offer", shopId], queryFn: () => fetchDeliveryOffer(shopId) });
  const summary = mode.isSuccess && offer.isSuccess ? handoverSummary(mode.data, offer.data) : tr("shb.set.handoverSub");
  return (
    <section className="space-y-3" aria-label={tr("shb.set.handover")}>
      <button
        type="button"
        className="btn-press flex w-full items-center gap-3 rounded-2xl border border-border/60 px-4 py-3 text-left"
        aria-expanded={open}
        aria-controls="shop-handover-settings"
        onClick={() => setOpen((v) => !v)}
        data-testid="shop-handover-settings-toggle"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-ds-13 font-semibold">{tr("shb.set.handover")}</span>
          <span className="block text-ds-11 text-muted-foreground" data-testid="shop-handover-summary">{summary}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform${open ? " rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div id="shop-handover-settings" className="space-y-6">
          <HandoverModePicker shopId={shopId} />
          <ShopDeliveryPicker shopId={shopId} />
        </div>
      )}
    </section>
  );
}
