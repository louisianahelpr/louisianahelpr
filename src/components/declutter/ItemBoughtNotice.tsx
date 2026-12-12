/**
 * The notice on an item the viewer bought or claimed (DEC-066, FTU-0788). It says what they paid (their own paid
 * line, not the list price), links to their order, and says "Picked up" with the review link once it is handed over.
 * The moderation "Report this listing" is replaced by the order's own way to report a problem (FTU-0788).
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { fetchMyCart } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";
// Its words (enItemPage) come with its one parent, DeclutterItemView, which loads it lazily.
import { DeclutterNotice } from "./declutterUi";
import { useMyPaidCents } from "./useMyPaidCents";

const LINK = "font-semibold underline underline-offset-2";

export function ItemBoughtNotice({ itemId, free }: { itemId: string; free: boolean }) {
  const { t } = useLanguage();
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const line = cart.data?.find((l) => l.item_id === itemId && l.my_side === "buyer" && l.status === "paid") ?? null;
  const orderId = line?.order_id ?? null;
  const paid = useMyPaidCents(orderId ? [orderId] : []);
  const paidCents = orderId ? paid?.get(orderId) ?? null : null;
  const buying = orderId ? `/declutter?tab=buying&order=${encodeURIComponent(orderId)}` : "/declutter?tab=buying";
  const pickedUp = line?.order_status === "handed_over";
  return (
    <div data-item-bought="">
      <DeclutterNotice title={free ? t("decl.item.claimed") : t("decl.item.bought")}>
        {!free && paidCents !== null && <span data-item-you-paid="" className="block font-semibold text-foreground">{t("ip.youPaid", { price: formatPrice(paidCents) })}</span>}
        {pickedUp ? (
          <span data-item-picked-up="">{t("ip.pickedUp")}{" "}<Link to={`${buying}&review=1`} className={LINK}>{t("ip.leaveReview")}</Link></span>
        ) : (
          <>
            {free ? t("decl.item.pickupIn") : t("ip.paidPickupIn")}{" "}
            <Link to={buying} className={LINK}>{t("decl.tab.buying")}</Link>.
          </>
        )}
      </DeclutterNotice>
    </div>
  );
}

/** FTU-0788: in place of "Report this listing" on an item the viewer bought. */
export function ItemOrderProblemLink() {
  const { t } = useLanguage();
  return (
    <p className="pt-2 text-center text-ds-13 text-muted-foreground" data-order-problem="">
      <Link to="/declutter?tab=buying" className={LINK}>{t("ip.orderProblem")}</Link>
    </p>
  );
}
