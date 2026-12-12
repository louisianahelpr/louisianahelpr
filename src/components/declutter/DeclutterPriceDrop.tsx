/**
 * Board 4's price-drop banner on a Declutter item: when the real nightly rule
 * (src/lib/declutter/priceDrop.ts) can next lower this listing, and the lowest
 * it could reach then. "may drop to", never "drops to": the seller's
 * stop is private, so only the server knows whether the drop happens. Not "as low as" either (deep audit
 * 2026-10-28 #19): that read as the item's lowest price, when it is only the next step.
 * Money tint, money ink (HELPR-DESIGN-SPEC v2 §1.1: rust is for money).
 * DEC-043 (deep audit 12-03): a buyer reads the drop in their one price, fee included (oneItemTotalDollars, the
 * figure the page shows above it: $23 -> "$24.85"); only the seller reads their own item price.
 * FTUD-253: "Price may drop to $24.85 tomorrow at 7:00 PM." (still "may": the seller's stop is private), and a buyer
 * who can make an offer is invited to one now instead of only waiting (onMakeOffer opens the same box as the page's).
 */
import { ArrowDown } from "lucide-react";
import { formatPrice } from "@/lib/declutter/distance";
import { oneItemTotalDollars } from "./BuyerPrice";
import { dropWhenLabel } from "@/lib/declutter/priceDrop";
import "@/lib/i18n/enDeclPanels";
import { useLanguage } from "@/lib/i18n/language";
import { Button } from "@/components/ui/button";

export function PriceDropBanner({ lowestCents, at, pct = 5, mine = false, onMakeOffer }: { lowestCents: number; at: Date; pct?: number; mine?: boolean; onMakeOffer?: () => void }) {
  const { t } = useLanguage();
  return (
    <div
      data-price-drop=""
      className="flex items-start gap-3 rounded-[20px] bg-[hsl(var(--burnt-sienna)/0.10)] px-4 py-3 text-[hsl(var(--sienna-ink))]"
    >
      <ArrowDown className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="text-ds-15 font-bold leading-snug">
          {t("dp.nextDrop", { price: mine ? formatPrice(lowestCents) : oneItemTotalDollars(lowestCents), when: dropWhenLabel(at) })}
        </p>
        <p className="text-ds-13 leading-snug">
          {/* The seller reads about their own rule; never "the seller chose" (lead, 2026-10-20). */}
          {/* DEC-043: "rounded down to a whole dollar" is true only of the seller's price, so a buyer reads dp.dropRuleBuyer. */}
          {t(mine ? "dp.dropRuleMine" : "dp.dropRuleBuyer", { pct })}
        </p>
        {!mine && onMakeOffer && (
          <Button type="button" variant="ghost" size="inlineTap" onClick={onMakeOffer} data-price-drop-offer=""
            className="mt-1 text-ds-14 font-semibold underline underline-offset-2">
            {t("dp.orOffer")}
          </Button>
        )}
      </div>
    </div>
  );
}
