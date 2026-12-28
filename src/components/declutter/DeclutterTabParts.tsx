/**
 * The Buying / Selling tab pieces shared by DeclutterTradeViews and
 * DeclutterHomeView (owner, 2026-10-18; src/lib/declutter/tabs.ts): the to-do
 * counts behind the tab badges, a section heading with its count, and the paid
 * orders on one side. Split out of DeclutterTradeViews to keep it under the
 * component size threshold; DeclutterTradeViews re-exports all three.
 */
import { lazy, Suspense, useState, type ReactNode } from "react";
import { useOpenProblems } from "./useOpenProblems";
import { paidOrderIds, salesToHandOverIds } from "./useSalesToHandOver";
import { useSellerReportsToAnswer } from "./useSellerReportsToAnswer";
import { useFoldableSales } from "./useFoldableSales";
import { HandCoins, PackageCheck, type LucideIcon } from "lucide-react";
import { declutterTodo } from "@/lib/declutter/tabs";
import { SectionHeading } from "./DeclutterTabHeads";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSellTabs";
import type { BuyerOrderView } from "./BuyingOrders";
import { useLinkedOrder, useLinkedOrderOutcome } from "./useLinkedOrder";
import { useCartWithOlder } from "./useCartWithOlder";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

// Q178 (11-11): the paid-order cards (DeclutterHandoverViews and the booking, porch, payout and refund panels it
// imports) load on their own, only when the member has a paid order: statically they sat on the Selling first screen's
// critical path, over its budget. The section's own heading draws at once with a card-sized placeholder (no jump).
const PaidOrdersSection = lazy(() => import("./DeclutterHandoverViews").then((m) => ({ default: m.PaidOrdersSection })));

/** The placeholder while the paid-order cards load: the same heading and one card's height. */
// F409 (whole-app audit 11-10, measured B3g 11-12): the fallback was ONE 112px box however many sales were coming, so a
// seller's Offers drew under it and were pushed off screen when the cards came (Selling CLS 0.42 at 375 on a seeded
// seller). It now holds one card-height box per card it is waiting for (up to 4, a screen and more), the same h-64 as
// PaidOrdersSection's own bones while its pickup and payout reads answer. Guard: paidOrdersWaitForBookings.
function PaidOrdersLoading({ heading, label, cards = 1 }: { heading: ReactNode; label: string; cards?: number }) {
  return (
    <section className="space-y-3" aria-label={label} aria-busy="true" data-paid-orders-loading="">
      {heading}
      {/* Deep audit 11-22 #46: the same grid as the cards it stands in for (two to a row from lg). */}
      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
      {Array.from({ length: Math.min(4, Math.max(1, cards)) }, (_, i) => (
        <div key={i} className="h-64 rounded-[20px] border border-border bg-card" />
      ))}
      </div>
    </section>
  );
}

// useDeclutterTodo and SectionHeading live in the leaf DeclutterTabHeads (the /declutter first screen loads them without
// this module's order views); re-exported so every import of them from here still works.
export { SectionHeading, useDeclutterTodo } from "./DeclutterTabHeads";

/** A Selling list with nothing in it yet: the shared Declutter empty card (DeclutterEmptyCard). */
function SellerEmpty({ icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return <DeclutterEmptyCard icon={icon} title={title} data-seller-empty="">{children}</DeclutterEmptyCard>;
}

/** "Offers on your items" with none yet (OffersSection side="seller"), from the real offer rules (half the price, 48 hours). */
export function NoSellerOffers() {
  return (
    <SellerEmpty icon={HandCoins} title={t("dsl.noOffers")}>
      {t("dsl.noOffersBody")}
    </SellerEmpty>
  );
}

/**
 * Paid orders on one side (slice 4: book the pickup, hand over, porch photos,
 * no-shows, problems, payout, reviews): Purchases on Buying, the paid sales on Selling.
 */
export function PaidOrders({ side, views, show: showProp, scope, ended = false, handOverOnly = false, title, quietWhenEmpty = false }: {
  side: "buyer" | "seller"; views?: Map<string, BuyerOrderView>; show?: (orderId: string) => boolean;
  /** Deep audit 11-22 #50: the "To hand over" chip: only the sales its count counts (salesToHandOverIds), no fold. */
  handOverOnly?: boolean;
  /** Deep audit 11-22 #50: a chip's own list is headed after the chip ("Problem reports to answer"), with no count. */
  title?: string;
  /** Q2630: the only orders this list may draw, before the chip and the linked order (Buying's Your orders vs Ended). */
  scope?: (orderId: string) => boolean;
  /** Q2630: drawn inside Buying's Ended section, under its heading: no heading or empty card of its own. */
  ended?: boolean;
  /** FTU-0844 / FTU-1185: Selling's whole tab leaves out the empty "Nothing sold yet" card (the To hand over chip keeps it). */
  quietWhenEmpty?: boolean;
}) {
  const cart = useCartWithOlder();
  const lines = (cart.data ?? []).filter((l) => l.my_side === side && (!scope || !l.order_id || scope(l.order_id)));
  const todo = declutterTodo(lines, []);
  const [unfolded, setShowDone] = useState(false);
  const showDone = unfolded || cart.olderShown; // DBU-01: "Show older orders" is about finished sales, so they are not folded
  const linked = useLinkedOrder(); // BUY-30: the order a notice opened is never folded away or hidden by a chip
  useLinkedOrderOutcome(side, cart.settled ? cart.data : undefined); // F403: a bad or wrong-side link says so instead of a silent empty tab
  // Q2631 (audit 1102c R6): an order on hold for a problem is not "to hand over" (its card says "On hold until the
  // problem is decided."). The same read and key the order cards make (useOpenProblems), so it adds no request.
  // 11-20 #6: the one count (useSalesToHandOver.ts) the Selling to-do and the Pickups chip read too.
  const problems = useOpenProblems(paidOrderIds(lines), side === "seller");
  const handOverIds = salesToHandOverIds(lines, problems);
  const toHandOver = handOverIds.size;
  const show = handOverOnly ? (id: string) => handOverIds.has(id) : showProp;
  // A3-78: a finished sale still waiting on the seller (a refund request to answer, the item back to confirm) is never
  // folded away: the seller's one deadline on the tab stays in the list.
  const awaiting = useSellerReportsToAnswer();
  // Area 06 H2 (11-18): a handed-over sale folds only once reviewed and paid out (its review and payout line stay seen).
  const foldable = useFoldableSales(side === "seller" ? lines.filter((l) => l.status === "paid" && l.order_status === "handed_over" && l.order_id).map((l) => l.order_id as string) : []);
  // CartView / SalesWaiting on the same tab show this read's loading and error.
  if (!cart.data) return null;
  // Buying's tracker says "Nothing bought yet." once for the whole tab, and a chip shows only its own orders.
  if (views && !lines.some((l) => l.status === "paid" && l.order_id && (!show || show(l.order_id) || l.order_id === linked))) return null;
  if (!lines.some((l) => l.status === "paid" && l.order_id)) {
    if (ended || quietWhenEmpty) return null;
    const buyer = side === "buyer";
    // Q2629 (audit 1102c R4): a sale waiting for the buyer to pay (SalesWaiting, right above) read "Sold, waiting for the
    // buyer to pay" over "Nothing sold yet". While one waits, the empty card is left out.
    if (!buyer && lines.some((l) => l.status === "in_cart")) return null;
    return (
      <section className="space-y-2" aria-label={buyer ? t("dsl.purchases") : t("dsl.soldTitle")}>
        <SectionHeading title={buyer ? t("dsl.purchases") : t("dsl.soldTitle")} />
        {buyer ? (
          <p className="text-ds-13 text-muted-foreground">{t("dsl.nothingBought")}</p>
        ) : (
          <SellerEmpty icon={PackageCheck} title={t("dsl.nothingSold")}>
            {t("dsl.nothingSoldBody")}
          </SellerEmpty>
        )}
      </section>
    );
  }
  // DA-3: a giver whose orders are all free items sold nothing and is paid nothing.
  const sold = lines.filter((l) => l.status === "paid" && l.order_id);
  // Lead 11-08: sales that are all trades are "Traded", never "Given away" (a trade line is $0 too).
  const sellerTitle = title ?? (handOverOnly ? t("dsl.handOverTitle") : null) ?? (sold.length > 0 && sold.every((l) => l.source === "swap") ? t("dsl.tradedTitle")
    : sold.every((l) => l.price_cents === 0) ? t("dsl.givenTitle") : t("dsl.soldTitle"));
  // The To hand over chip with sales, none of them the seller's to hand over (the one paid sale waits on the buyer): it
  // says so, never a blank screen. A sale a notice opened is still shown below.
  if (handOverOnly && toHandOver === 0 && !(linked && sold.some((l) => l.order_id === linked))) {
    return (
      <section className="space-y-2" aria-label={sellerTitle}>
        <SectionHeading title={sellerTitle} />
        <SellerEmpty icon={PackageCheck} title={t("dsl.nothingToHandOver")}>{null}</SellerEmpty>
      </section>
    );
  }
  // A chip's own heading names the list, so it carries no second count ("To hand over · 3 to hand over").
  const headingTodo = title || handOverOnly ? 0 : toHandOver;
  // NIGHT-SELL-soldstates-2: Selling's finished sales (handed over, refunded) fold under one button, as Buying folds
  // Done, so the sales still to hand over are the list. A chip's own `show` (To answer's reports) is never folded.
  const done = new Set(side === "seller" && !show ? sold.filter((l) => ((l.order_status === "handed_over" && foldable.has(l.order_id as string)) || l.order_status === "refunded") && !awaiting.has(l.order_id as string)).map((l) => l.order_id as string) : []);
  const allDone = done.size > 0 && sold.every((l) => done.has(l.order_id as string));
  // Q2630 (audit 1102c R5): a refunded sale did not go ahead, so the fold never calls it a "finished sale".
  const refundedDone = new Set(sold.filter((l) => l.order_status === "refunded" && done.has(l.order_id as string)).map((l) => l.order_id as string)).size;
  const finishedDone = done.size - refundedDone;
  // Area 06b H1 (design audit 11-18): the fold's words in the member's language.
  const doneCounts = [finishedDone > 0 ? t("dsl.fold.finished", { n: finishedDone }) : null, refundedDone > 0 ? t("dsl.fold.refunded", { n: refundedDone }) : null].filter(Boolean).join(t("dsl.fold.and"));
  const doneKinds = [finishedDone > 0 ? t("dsl.fold.finishedKind") : null, refundedDone > 0 ? t("dsl.fold.refundedKind") : null].filter(Boolean).join(t("dsl.fold.and"));
  const doneToggle = done.size > 0 && !cart.olderShown && (
    <InlineTextButton className="text-ds-13 font-medium underline underline-offset-2" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} data-done-sales-toggle="">
      {showDone ? t("dsl.fold.hide", { kinds: doneKinds }) : t(done.size === 1 ? "dsl.fold.showOne" : "dsl.fold.showMany", { counts: doneCounts })}
    </InlineTextButton>
  );
  if (allDone && !showDone && !(linked && done.has(linked))) {
    return (
      <section className="space-y-2" aria-label={sellerTitle}>
        <SectionHeading title={sellerTitle} todo={toHandOver} todoWords={t("dsl.toHandOver")} />
        {/* Area 06 M15 (design audit 11-18): the same iconed empty card as "Nothing sold yet". */}
        <SellerEmpty icon={PackageCheck} title={t("dsl.nothingToHandOver")}>{null}</SellerEmpty>
        {doneToggle}
      </section>
    );
  }
  const paidLabel = ended ? t("dsl.endedOrders") : side === "buyer" ? t("dsl.purchases") : sellerTitle;
  const paidHeading = ended ? <></>
    : side === "buyer"
      ? views ? <SectionHeading title={t("dbuy.order.yours")} /> : <SectionHeading title={t("dsl.purchases")} todo={todo.purchasesOpen} todoWords={t("dsl.toPickUp")} />
      : <SectionHeading title={sellerTitle} todo={headingTodo} todoWords={t("dsl.toHandOver")} />;
  return (
    <>
    <Suspense fallback={<PaidOrdersLoading heading={paidHeading} label={paidLabel} cards={new Set(sold.map((l) => l.order_id as string).filter((id) => showDone || !done.has(id) || id === linked)).size} />}>
    <PaidOrdersSection
      cart={lines}
      views={views}
      show={done.size > 0 && !showDone ? (id) => !done.has(id) || id === linked : show}
      label={paidLabel}
      heading={paidHeading}
    />
    </Suspense>
    {doneToggle}
    </>
  );
}
