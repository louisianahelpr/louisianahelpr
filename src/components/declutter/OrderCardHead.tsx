/**
 * The top of a Declutter order card (board 47 / 26): the title, the money in ink, ONE line on how it's coming; no
 * "You're buying" (lead 2026-10-28). Lead 11-08: an order from a trade says "Trade" where the money goes, drops the
 * "You're giving / selling" words, and names what the viewer gets ("Your trade: <item>"): the other side's listing on a
 * buyer's card, the item offered for theirs on a seller's card (from the trade read; nothing when it hasn't answered).
 * Moved out of DeclutterHandoverViews.tsx (component size limit).
 * Audit 11-10 F372: the order's first item photo sits at the left, like a cart line (BUY-15 CartThumb), so a list of
 * orders scans by picture, not only by title. The order read carries it (declutter_my_cart.photo_path, 20261112054500),
 * so no extra request. A grey square while it loads, when there is none (or before that deploy), or when it fails.
 */
import { useState } from "react";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { formatPrice, itemPriceLabel } from "@/lib/declutter/distance";
import { oneItemTotalDollars } from "./BuyerPrice";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl, THUMB_PHOTO_PX } from "@/lib/declutter/photoSizes";
import { isTradeOrder, type PaidOrder } from "./paidOrders";
import { useTradeOtherItems } from "./useMyTrades";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclSellTabs";

function howItComes(order: Pick<PaidOrder, "handover" | "side">): string {
  switch (order.handover) {
    case "ship": return order.side === "buyer" ? t("dbuy.how.shippedToYou") : t("dbuy.how.youShip");
    case "porch": return t("ho.title.porch");
    case "delivery": return t("ho.title.delivery");
    // DSE-17: on their own sale card a seller read "Meet at the seller's home" and "Seller delivers".
    case "seller_delivery": return t(order.side === "seller" ? "ho.title.sellerDeliversYou" : "ho.title.seller_delivery");
    // FTU-0829 / FTU-1170: the card names the way to get it exactly as checkout did (ho.title.*), one name per way.
    case "meetup": return t("ho.title.meetup");
    default: return t(order.side === "seller" ? "ho.title.sellerHomeYou" : "ho.title.pickup_home");
  }
}

/** F372: the order's item photo; the 160 px square first (B77), the original if that fails, then grey. */
function OrderThumb({ path }: { path?: string }) {
  const [stage, setStage] = useState<"thumb" | "full" | "failed">("thumb");
  return (
    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-photo-empty" data-order-thumb="" aria-hidden="true">
      {/* Area 06 L3 (11-18): no photo was a blank grey square; the same icon placeholder as the listing rows. */}
      {(!path || stage === "failed") && <PhotoPlaceholder icon={categoryIcon(null)} seed="order" className="absolute inset-0 h-full w-full" iconClassName="h-5 w-5" />}
      {path && stage !== "failed" && <img loading="lazy" src={stage === "thumb" ? squarePhotoUrl(photoPublicUrl(path), THUMB_PHOTO_PX) ?? photoPublicUrl(path) : photoPublicUrl(path)} width={THUMB_PHOTO_PX} height={THUMB_PHOTO_PX} alt="" decoding="async" onError={() => setStage((s) => (s === "thumb" ? "full" : "failed"))} className="h-full w-full object-cover" />}
    </span>
  );
}

/**
 * Audit 11-30 #38 (owner 11-27, "One price, fee included"): the buyer's card head said the pre-fee $35 over "You paid
 * $37.45". The buyer's head is what they paid (the card charge, `paidCents`), or before that read answers, the items with
 * the buyer fee in it (one seller's checkout shares one fee); the seller's head stays the item price they keep.
 */
function headPrice(order: PaidOrder, items: number, paidCents: number | null | undefined): string {
  if (order.side !== "buyer" || items === 0) return itemPriceLabel(items);
  return paidCents != null ? formatPrice(paidCents) : oneItemTotalDollars(items);
}

export function OrderCardHead({ order, userId, paidCents, sellerOut = false }: { order: PaidOrder; userId: string; paidCents?: number | null;
  /**
   * DEC-173 (fix queue 12-03 Q4-95, small call S1): the seller can't sell right now (banned, paused:
   * declutter_my_handover.seller_out, the card's own handover read). The buyer of a paid pickup hears it ends with their
   * money back and no strike.
   */
  sellerOut?: boolean }) {
  useLanguage();
  const title = order.lines.map((l) => l.item_title).join(", ");
  const items = order.lines.reduce((sum, l) => sum + l.price_cents, 0);
  const trade = isTradeOrder(order);
  const { gets: tradedFor, gave } = useTradeOtherItems(trade ? userId : null);
  // SELL-08: the buyer's card already names what they get (its own title), so the trade line names what they gave: their
  // listing whose trade brought this one. The seller's card names what they get for theirs.
  const mine = order.lines[0]?.item_id ?? "";
  const tradeGave = trade && order.side === "buyer" ? gave.get(mine) ?? null : null;
  const tradeGets = trade && order.side === "seller" ? tradedFor.get(mine) ?? null : null;
  return (
    <div className="flex items-start justify-between gap-3 min-w-0" data-order-head="">
      <OrderThumb path={order.lines.find((l) => l.photo_path)?.photo_path ?? undefined} />
      <div className="min-w-0 flex-1">
        {/* Audit 1110 F408: an order title wraps to two lines (break-words) instead of an ellipsis at 375 / Bigger text. */}
        <p className="line-clamp-2 break-words text-ds-15 font-semibold leading-snug" title={title}>{title}</p>
        <p className="text-ds-13 text-muted-foreground">
          {howItComes(order)}{trade ? "" : order.side === "seller" && items === 0 ? t("dsl.giving") : ""}
        </p>
        {order.side === "buyer" && order.status === "paid" && items > 0 && ["porch", "pickup_home", "meetup"].includes(order.handover ?? "") && sellerOut && <p role="status" className="text-ds-13 font-semibold text-foreground" data-seller-out="">{t("dns.sellerOut")}</p>}
        {tradeGave && <p data-order-trade-gave="" className="break-words text-ds-13 font-semibold text-foreground" title={tradeGave}>{t("dsl.youGave", { title: tradeGave })}</p>}
        {tradeGets && <p data-order-trade="" className="break-words text-ds-13 font-semibold text-foreground" title={tradeGets}>{t("dsl.yourTrade", { title: tradeGets })}</p>}
      </div>
      {/* FTU-0833: a refunded order's price is struck through and muted, so it never reads as a live order. */}
      <span className={`shrink-0 text-ds-15 font-bold tabular-nums ${order.status === "refunded" ? "text-muted-foreground line-through" : "text-[hsl(var(--accent-ink))]"}`} data-order-head-price="">{trade ? t("dsl.trade") : headPrice(order, items, paidCents)}</span>
    </div>
  );
}
