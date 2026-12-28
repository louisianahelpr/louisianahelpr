/**
 * The listings for sale now that match a Wanted post, each a link to its item. DBR-06 (audit 2026-12-27): a long title
 * ends in dots with its price still showing; it was one unbroken line that pushed the card and its buttons off a phone.
 */
import { Link } from "react-router-dom";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import type { WantedPost } from "@/lib/declutter/wanted";
import { buyerPriceLabel } from "./BuyerPrice";

export function WantedMatchLinks({ matches }: { matches: WantedPost["matches"] }) {
  return (
    <div className="space-y-1">
      <p className="text-ds-14 font-semibold">{t("dsl.wv.forSaleNow")}</p>
      <ul className="space-y-1">
        {matches.map((m) => (
          <li key={m.id} className="min-w-0">
            <Link to={`/declutter/item/${m.id}`} className="link-standard flex min-h-11 min-w-0 items-center text-ds-13" title={`${m.title}, ${buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}`}>
              <span className="min-w-0 truncate">{m.title}</span>
              <span className="shrink-0 whitespace-pre"> · {buyerPriceLabel(m.price_cents, t("dsl.wv.free"))}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
