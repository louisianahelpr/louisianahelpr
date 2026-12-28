/**
 * Declutter slice 3 screens (docs/specs/declutter-auctions.md rows 13, 16-22,
 * 36, 38, 56-59; build decisions B25-B38): the buy/offer panel on an item, the
 * Offers view (offers on your items + your offers, accept / decline / counter),
 * the Cart view (what you must check out, by seller, with the one total), and
 * the strike count. Plain words only.
 *
 * Tabs (owner, 2026-10-18; src/lib/declutter/tabs.ts): Buying (DeclutterBuyingViews) holds the
 * cart, "Your offers" and Purchases; the Selling tab (DeclutterHomeView, DeclutterMineViews) holds
 * the listings, "Offers on your items" (OffersSection side="seller"),
 * SalesWaiting and the paid sales (PaidOrders side="seller"). Every rule is enforced by the server
 * (20261014210518); the app only explains it.
 *
 * Saving a card and paying (slice 3b, B39/B45): "Save a card" opens Stripe's
 * card-saving page (nothing is charged); "Pay" opens Stripe's payment page for
 * one seller's order. Both come back to /declutter; the webhook is the only
 * source of truth for what happened, so the screens just refetch.
 * Row 62: with the switch off, a member with an agreed sale still gets the
 * cart and their sales (FinishSalesView), nothing else.
 */
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchMyCart, fetchPhotos } from "@/lib/declutter/api";
import { waysEveryLineAllows } from "@/lib/declutter/handovers";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { DeclutterNotice } from "./declutterUi";
import { PaidOrders, SectionHeading } from "./DeclutterTabParts";
import { FreeCheckoutForSeller } from "./DeclutterFreeClaim";
import { CartHold } from "./DeclutterReserveSheet";
import { FinishBuyerOrders } from "./FinishBuyerOrders";
import { linesStillPayable, payUntilOf, ranOutLines, useCartClock } from "./payWindow";
import { timeLeft } from "@/lib/declutter/timeLeft";
import { PaySettlingNotice, usePaySettling } from "./DeclutterPaySettling";
import { SalesWaiting } from "./DeclutterSalesWaiting";
import { RemoveFromCart } from "./DeclutterCartRemove";
import { groupCartLines } from "@/lib/declutter/tradeLine";
import { cartLinePriceLabel, cartPriceColumnLabel, cartSectionWords, CheckoutCardHead, isTradeLine, multiSellerNote } from "./DeclutterCartWords";
export { cartLinePriceLabel } from "./DeclutterCartWords";
import { firstPhotos } from "./DeclutterItemCard";
import { CartThumb } from "./CartThumb";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

export { dollarsInputToCents } from "@/lib/declutter/money";
export { PaidOrders, SectionHeading, useDeclutterTodo } from "./DeclutterTabParts";
export { OffersSection } from "./DeclutterOffersSection";

// StrikeCount lives in the leaf DeclutterTabHeads (the /declutter first screen draws it without this module).
export { StrikeCount } from "./DeclutterTabHeads";

import { PayWithBundle } from "./DeclutterPayForSeller";


/** Row 62 (B44): the switch is off for this member, but they agreed a sale: finish it here. */
export function FinishSalesView() {
  const { t } = useLanguage();
  return (
    <AppPage title="Declutter">
      <DeclutterNotice title={t("dbuy.co.closedTitle")}>
        {t("dbuy.co.closedBody")}
      </DeclutterNotice>
      {/* FTU-1156: no "your cart is empty, tap Buy" while nothing new can start; buyer cards look the same as on Buying. */}
      <CartView hideEmpty />
      <FinishBuyerOrders />
      <SalesWaiting />
      <PaidOrders side="seller" />
    </AppPage>
  );
}

/** The buyer's cart (rows 13, 20-22, 24, 38, 59): one checkout per seller. */
export function CartView({ hideEmpty = false }: { hideEmpty?: boolean } = {}) {
  const { t } = useLanguage();
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  // B-1: back from the payment page, the cart is read again until the paid checkout leaves it; its Pay is off meanwhile.
  const settling = usePaySettling();
  // BUY-15: each cart line shows its item's first photo (none at either width before).
  const lineItemIds = useMemo(() => [...new Set((cart.data ?? []).filter((l) => l.my_side === "buyer" && l.status === "in_cart" && l.item_id)
    .map((l) => l.item_id as string))].sort(), [cart.data]);
  const photos = useQuery({ queryKey: ["declutter", "photos", lineItemIds.join(",")], queryFn: () => fetchPhotos(lineItemIds), enabled: lineItemIds.length > 0 });
  const cover = useMemo(() => firstPhotos(photos.data ?? []), [photos.data]);
  // DEC-122 / DEC-131: re-renders when a line's time ends (and reads the cart again) and every 30 s while lines wait.
  useCartClock(cart.data, () => void cart.refetch());
  if (cart.isError) {
    return <ErrorState variant="inline" title={t("dbuy.co.cartFailed")} body={declutterErrorMessage(cart.error)} onRetry={() => void cart.refetch()} />;
  }
  if (cart.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dbuy.co.cartLoading")}</p>;
  const mine = (cart.data ?? []).filter((l) => l.my_side === "buyer");
  // Only lines still inside their hold: checkout drops expired ones (money review #10).
  const now = Date.now();
  const waiting = mine.filter((l) => l.status === "in_cart" && new Date(l.checkout_by).getTime() > now);
  const { bySeller, tradeSellers } = groupCartLines(waiting);
  // DEC-122 (Q1-05 review 3): a paid checkout shows only the lines Pay still covers; a line past its pay_until leaves it
  // while another is payable (declutter_start_checkout leaves it out), and stays only when all are past, so Pay says so.
  const groups = [...bySeller.entries()].map(([key, lines]) => [key, lines.every((l) => l.price_cents === 0) ? lines : linesStillPayable(lines, now)] as const);
  const shown = groups.flatMap(([, lines]) => lines);
  // FTUD-78: a Buy now hold that just ran out says so for a few minutes, instead of the line silently vanishing.
  const ranOut = ranOutLines(mine, now);
  const ranOutNote = ranOut.length > 0 && (
    <p className="text-ds-13 text-muted-foreground" role="status" data-cart-ran-out="">
      {ranOut.length === 1 ? t("dbuy.co.ranOutOne", { title: ranOut[0].item_title }) : t("dbuy.co.ranOutMany", { n: ranOut.length })}
    </p>
  );
  // FTUD-13: the paid checkouts (not free claims or trades), each its own payment with its own fee.
  const multiNote = multiSellerNote(groups.filter(([, lines]) => !lines.every((l) => l.price_cents === 0) && !lines.some(isTradeLine)).length);
  if (hideEmpty && waiting.length === 0) return <><PaySettlingNotice s={settling} />{ranOutNote}</>;
  return (
    <section className="space-y-3" aria-label={cartSectionWords(shown).title /* DA-4: "Claimed" when all free */}>
      <SectionHeading title={cartSectionWords(shown).title} todo={bySeller.size /* DEC-130: one per checkout card, like Home and the dock badge */} todoWords={cartSectionWords(shown).todoWords} />
      {/* FTUD-13: 2+ paid checkouts are 2+ payments, each with its own fee; said once, under the heading. */}
      {multiNote && <p className="text-ds-13 text-muted-foreground" data-cart-multi-seller="">{multiNote}</p>}
      {ranOutNote}
      <PaySettlingNotice s={settling} holdBy={waiting.length > 0 ? groups.map(([, lines]) => lines.every((l) => l.price_cents === 0) ? lines.map((l) => l.checkout_by).sort()[0] : payUntilOf(lines)).sort()[0] : undefined} />
      {waiting.length === 0 ? (
        <DeclutterNotice title={t("dbuy.co.cartEmpty")}>{t("dbuy.co.cartEmptyBody")}</DeclutterNotice>
      ) : (
        groups.map(([key, lines], i) => {
          const sellerId = key.split(":")[0];
          const trade = lines.some(isTradeLine);
          // F350: the paid card of a seller whose trade is still waiting cannot pay yet (the server links the trade
          // line into the order and refuses it); it names the trade and points at its card.
          const tradeWaiting = !trade && tradeSellers.has(sellerId) ? waiting.find((l) => l.seller_id === sellerId && isTradeLine(l))?.item_title ?? null : null;
          const soonest = lines.map((l) => l.checkout_by).sort()[0];
          // DEC-122: a paid checkout's time is when Pay stops working (declutter_my_cart.pay_until).
          const payBy = lines.every((l) => l.price_cents === 0) ? soonest : payUntilOf(lines);
          // The Free section (20261027170717): an all-free group never reaches a payment page.
          const allFree = lines.every((l) => l.price_cents === 0);
          return (
            <section key={key} className={`rounded-2xl border border-border bg-card p-4 space-y-3 scroll-mt-4 max-lg:border-0 max-lg:!shadow-none max-lg:bg-transparent max-lg:p-0${i > 0 ? " max-lg:border-t max-lg:border-border max-lg:pt-4" : ""}`} aria-label={t("dbuy.co.checkoutN", { n: i + 1 })} data-checkout-seller={sellerId} data-checkout-kind={trade ? "trade" : "paid"}>
              {/* Board 161: several items from one seller are one checkout, one pickup and ONE buyer fee on the total. */}
              {/* Said once (lead 2026-10-28: the card read "From one seller · one checkout" then "One checkout, one pickup,
                  one payment."): the heading names the checkout, the line under it (2+ items) what they share. */}
              <CheckoutCardHead allFree={allFree} count={lines.length} trade={trade} sellerName={lines.find((l) => l.seller_name)?.seller_name ?? null} />
              {/* FTUD-315: the line prices are one item with its fee, or (2+ items, one fee on the total) the seller's
                  prices; the column says which, so the figure never changes meaning unlabeled as the cart grows. */}
              {!allFree && !trade && (
                <p className="text-right text-ds-12 font-semibold text-muted-foreground" data-cart-price-col="">{cartPriceColumnLabel(lines.length)}</p>
              )}
              <ul className="space-y-2">
                {lines.map((l) => (
                  <li key={l.line_id} className="flex items-center justify-between gap-3 text-ds-13 min-w-0" data-cart-line="" data-cart-item={l.item_id ?? undefined}>
                    <CartThumb path={l.item_id ? cover.get(l.item_id) : undefined} />
                    {l.item_id ? (
                      // NIGHT-BUYINGpresse-3: the title link was 20 px tall on a phone; it is now a 44 px tap.
                      // Q2636: the title wraps to two lines instead of a one-line cut ("Oak rocking cha…").
                      <Link to={`/declutter/item/${l.item_id}`} className="flex min-h-11 min-w-0 items-center" title={l.item_title}><span className="line-clamp-2 break-words">{l.item_title}</span></Link>
                    ) : (
                      <span className="line-clamp-2 min-w-0 break-words" title={l.item_title}>{l.item_title}</span>
                    )}
                    {/* Audit 12-1 #43: a one-item checkout's line is the buyer's one price, fee included, the same figure as Buy now and
                        Pay. With 2+ items the one service fee is charged once on the total, so each line stays the item price and
                        the breakdown below adds the fee. */}
                    <span className="ml-auto shrink-0 font-semibold tabular-nums text-[hsl(var(--accent-ink))]">{cartLinePriceLabel(l, lines.length, t("dbuy.co.trade"), t("dbuy.co.free"))}</span>
                    <RemoveFromCart line={l} sellerId={l.seller_id} paidCount={lines.filter((x) => x.price_cents > 0 && x.source !== "swap").length} />
                  </li>
                ))}
              </ul>
              <CartHold sellerId={sellerId} checkoutBy={payBy} allFree={allFree} lines={lines} timeLeft={timeLeft(payBy)} />
              {allFree ? (
                <FreeCheckoutForSeller sellerId={sellerId} porchOk={lines.every((l) => l.porch_ok !== false)} ways={waysEveryLineAllows(lines)} onDone={() => void cart.refetch()} trade={lines.every((l) => l.source === "swap")} />
              ) : (
                <PayWithBundle sellerId={sellerId} lines={lines} porchOk={lines.every((l) => l.porch_ok !== false)} onBack={() => void cart.refetch()}
                  held={settling.settling && (settling.sellerId === null || settling.sellerId === sellerId)} tradeFirst={tradeWaiting} payUntil={payBy} />
              )}
            </section>
          );
        })
      )}
    </section>
  );
}
