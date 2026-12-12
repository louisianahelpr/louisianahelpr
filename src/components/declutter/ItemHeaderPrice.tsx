/**
 * The item page's price for a paid item that is still for sale (or reserved), pulled out of DeclutterItemView.
 * DEC-051 (fix queue 1203, Q4-44): a buyer holding the item at an accepted lower offer saw the full list price here
 * ($26.95) and "Your price: $21.70" in Reserved for you just below. The header now shows the price they hold it at,
 * with the list price struck beside it. The hold is the same my-cart read OfferPanel uses (one cached query).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchMyCart, type DeclutterItem } from "@/lib/declutter/api";
import { formatPrice, itemPriceLabel } from "@/lib/declutter/distance";
import { PRICE_PAID, TYPE } from "@/components/ui/designScale";
import { useLanguage } from "@/lib/i18n/language";
import { buyerPriceLabel, oneItemTotalDollars } from "./BuyerPrice";
import { myHoldOn } from "./DeclutterYourOffer";
import "@/lib/i18n/enDeclutter";

export function ItemHeaderPrice({ it, isSeller, dropped, signedIn }: { it: DeclutterItem; isSeller: boolean; dropped: boolean; signedIn: boolean }) {
  const { t } = useLanguage();
  const holdRead = !isSeller && signedIn && it.status === "reserved";
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: holdRead });
  const hold = holdRead ? myHoldOn(cart.data, it.id) : null;
  const heldCents = hold && hold.price_cents > 0 && hold.price_cents !== it.current_price_cents ? hold.price_cents : null;
  if (heldCents !== null) {
    return (
      <span data-item-base-price="" data-item-held-price="" className={`${TYPE.xl} ${PRICE_PAID}`}>
        {oneItemTotalDollars(heldCents)}
        <span className="ml-2 text-ds-13 font-medium tabular-nums text-muted-foreground">
          <span className="sr-only">{t("decl.item.heldListPrice")}</span>
          <s aria-hidden data-item-held-list-price="">{buyerPriceLabel(it.current_price_cents)}</s>
        </span>
      </span>
    );
  }
  return (
    <span data-item-base-price="" className={`${TYPE.xl} ${PRICE_PAID}`}>
      {isSeller ? itemPriceLabel(it.current_price_cents) : buyerPriceLabel(it.current_price_cents)}
      {dropped && (
        <span className="ml-2 text-ds-13 font-medium tabular-nums text-muted-foreground">
          <span className="sr-only">{t("decl.card.wasPrice", { price: isSeller ? formatPrice(it.price_cents) : buyerPriceLabel(it.price_cents) })}</span>
          <s aria-hidden>{isSeller ? formatPrice(it.price_cents) : buyerPriceLabel(it.price_cents)}</s>
        </span>
      )}
    </span>
  );
}
