/**
 * The item page's one delivery line (V-215; price by the owner 2026-12-11): what a Helpr delivery of THIS item costs,
 * "for $5", or "for $50" when it is large or extra large, at any distance. The whole price list sits behind "How
 * delivery pricing works". Checkout still prices the real cart on the server.
 */
import { ChevronDown } from "lucide-react";
import type { DeliverySize } from "@/lib/declutter/api";
import { deliveryPriceCents } from "@/lib/declutter/delivery";
import { formatPrice } from "@/lib/declutter/distance";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclPanels";
import { DeliveryPriceList } from "./DeliveryPriceList";

export function DeliveryEstimateLine({ size }: { size: DeliverySize }) {
  const { t } = useLanguage();
  return (
    <div data-item-delivered="">
      <p className="text-ds-13 text-muted-foreground">{t("decl.item.deliveredAlone", { price: formatPrice(deliveryPriceCents([size])) })}</p>
      <details className="group" data-delivery-how="">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-ds-13 font-semibold text-[hsl(var(--olivewood))] [&::-webkit-details-marker]:hidden">
          {t("dp.how")}
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <DeliveryPriceList quote={null} size={size} />
      </details>
    </div>
  );
}
