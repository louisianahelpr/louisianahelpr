/**
 * Helpr delivery's whole price list (owner 2026-12-11): $5 for small or medium items within 5 road miles, else $6 +
 * $1.50 a mile, with $20 or $40 more for a large or extra large item. Each row says the whole price (V-215: "+$20" never
 * said what it was added to). This checkout's row is marked, then the total once the server has priced it ("About 7
 * miles · $16.50"). Every number from lib/declutter/delivery.ts, which mirrors the SQL (declutter_helpr_delivery_cents,
 * 20261211164915).
 */
import type { DeliverySize } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/distance";
import { DELIVERY_BASE_CENTS, DELIVERY_NEAR_CENTS, DELIVERY_NEAR_MILES, DELIVERY_PER_MILE_CENTS, DELIVERY_SIZE_CENTS, type DeliveryQuote } from "@/lib/declutter/delivery";
import "@/lib/i18n/enDeclPanels";
import { useLanguage } from "@/lib/i18n/language";

/** "$6", "$1.50": whole dollars without cents. */
const money = (cents: number) => formatPrice(cents);

/**
 * `size` marks a size before any quote (A3-48, the item page: the item's own size, owner 11-01 11:49 AM); a quote's
 * size wins once the server has priced it. `miles`: the road miles we think it is, to mark the near or the far row of a
 * small item; with none, both are its rows.
 */
export function DeliveryPriceList({ quote, size = null, miles = null }: { quote: DeliveryQuote | null; size?: DeliverySize | null; miles?: number | null }) {
  const { t } = useLanguage();
  const perMile = t("dp.perMile", { base: money(DELIVERY_BASE_CENTS), mile: money(DELIVERY_PER_MILE_CENTS) });
  const road = quote?.road_miles ?? miles;
  const near = road === null ? null : road <= DELIVERY_NEAR_MILES;
  const rows: { size: DeliverySize; near?: boolean; label: string; words: string }[] = [
    { size: "small", near: true, label: t("dp.smallNear", { n: DELIVERY_NEAR_MILES }), words: money(DELIVERY_NEAR_CENTS) },
    { size: "small", near: false, label: t("dp.smallFar", { n: DELIVERY_NEAR_MILES }), words: perMile },
    { size: "large", label: t("dp.sizeLarge"), words: `${perMile} + ${money(DELIVERY_SIZE_CENTS.large)}` },
    { size: "xl", label: t("dp.sizeXl"), words: `${perMile} + ${money(DELIVERY_SIZE_CENTS.xl)}` },
  ];
  return (
    <div className="space-y-1" data-delivery-price-list="">
      <ul className="space-y-0.5 text-ds-13">
        {rows.map((r) => {
          const mine = (quote?.size ?? size) === r.size && (r.near === undefined || near === null || r.near === near);
          return (
            <li key={r.label} className={`flex justify-between gap-3 rounded-md px-2 py-0.5 ${mine ? "bg-muted font-semibold text-foreground" : "text-muted-foreground"}`}
              data-delivery-size={r.size} aria-current={mine ? "true" : undefined}>
              <span>{r.label}</span><span className="tabular-nums">{r.words}</span>
            </li>
          );
        })}
      </ul>
      <p className="px-2 text-ds-11 text-muted-foreground" data-delivery-price-note="">
        {t("dp.note", { large: money(DELIVERY_SIZE_CENTS.large), xl: money(DELIVERY_SIZE_CENTS.xl) })}
      </p>
      {quote && (
        <p className="text-ds-14 font-semibold text-foreground" data-delivery-total="">
          {quote.road_miles === 1
            ? t("dp.aboutMile", { price: money(quote.delivery_cents) })
            : t("dp.aboutMiles", { n: quote.road_miles, price: money(quote.delivery_cents) })}
        </p>
      )}
    </div>
  );
}
