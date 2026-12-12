/**
 * Helpr delivery's whole price list (owner 2026-12-11): $5 a checkout, $50 when any item is large or extra large, at any
 * distance. This checkout's row is marked, then its price once the server has priced it ("Delivery: $5"). Every number
 * from lib/declutter/delivery.ts, which mirrors the SQL (declutter_helpr_delivery_cents, 20261211182617).
 */
import type { DeliverySize } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { DELIVERY_PRICE_CENTS, type DeliveryQuote } from "@/lib/declutter/delivery";
import "@/lib/i18n/enDeclPanels";
import { useLanguage } from "@/lib/i18n/language";

/**
 * `size` marks a size before any quote (A3-48, the item page: the item's own size, owner 11-01 11:49 AM); a quote's
 * size wins once the server has priced it.
 */
export function DeliveryPriceList({ quote, size = null }: { quote: DeliveryQuote | null; size?: DeliverySize | null }) {
  const { t } = useLanguage();
  const rows: { size: DeliverySize; label: string }[] = [
    { size: "small", label: t("dp.sizeSmall") },
    { size: "large", label: t("dp.sizeLarge") },
    { size: "xl", label: t("dp.sizeXl") },
  ];
  return (
    <div className="space-y-1" data-delivery-price-list="">
      <ul className="space-y-0.5 text-ds-13">
        {rows.map((r) => {
          const mine = (quote?.size ?? size) === r.size;
          return (
            <li key={r.size} className={`flex justify-between gap-3 rounded-md px-2 py-0.5 ${mine ? "bg-muted font-semibold text-foreground" : "text-muted-foreground"}`}
              data-delivery-size={r.size} aria-current={mine ? "true" : undefined}>
              <span>{r.label}</span><span className="tabular-nums">{formatPrice(DELIVERY_PRICE_CENTS[r.size])}</span>
            </li>
          );
        })}
      </ul>
      <p className="px-2 text-ds-11 text-muted-foreground" data-delivery-price-note="">
        {t("dp.note")}
      </p>
      {quote && (
        <p className="text-ds-14 font-semibold text-foreground" data-delivery-total="">
          {t("dp.total", { price: formatPrice(quote.delivery_cents) })}
        </p>
      )}
    </div>
  );
}
