/**
 * The item page's one delivery line (V-215; price by the owner 2026-12-11): what a Helpr delivery of THIS item costs,
 * "for about $16.50" once we know how far it is, else "from $5" (a large or extra large item: its own starting price).
 * The whole price list sits behind "How delivery pricing works". Checkout still prices the real address on the server.
 */
import { ChevronDown } from "lucide-react";
import type { DeliverySize } from "@/lib/declutter/api";
import { deliveryPriceCents, estimatedRoadMiles } from "@/lib/declutter/delivery";
import { formatPrice } from "@/lib/declutter/distance";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclPanels";
import { DeliveryPriceList } from "./DeliveryPriceList";

/** `miles`: the straight-line miles the page shows, or null when it shows none. */
export function DeliveryEstimateLine({ size, miles }: { size: DeliverySize; miles: number | null }) {
  const { t } = useLanguage();
  const road = miles === null ? null : estimatedRoadMiles(miles);
  const price = formatPrice(deliveryPriceCents(road ?? 1, [size]));
  return (
    <div data-item-delivered="">
      <p className="text-ds-13 text-muted-foreground">{t(road === null ? "decl.item.deliveredAlone" : "decl.item.deliveredAbout", { price })}</p>
      <details className="group" data-delivery-how="">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-ds-13 font-semibold text-[hsl(var(--olivewood))] [&::-webkit-details-marker]:hidden">
          {t("dp.how")}
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <DeliveryPriceList quote={null} size={size} miles={road} />
      </details>
    </div>
  );
}
