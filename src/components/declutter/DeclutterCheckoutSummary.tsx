/**
 * The checkout's price summary (owner 11-07, item 2 of the Vinted-inspired buyer money changes): every line the
 * buyer pays for, each with a small info tip, then the Total. Lines: the item(s), a bundle discount, the service fee
 * (owner 11-07 ~5:10 PM: Declutter shows its fee like Vinted, named "Service fee", replacing the 10-25 no-fee-words
 * rule for Declutter only), how they get it (pickup is Free), and sales tax. Every figure comes
 * from PayForSeller, which computes the total exactly as declutter_start_checkout and declutter-checkout charge it;
 * the service fee is the total less every other line, so the lines always add up to the Total.
 *
 * Kept apart from DeclutterTradeViews (the component-size ratchet). Guard: src/test/declutterCheckoutSummary.test.tsx.
 */
import { forwardRef, lazy, Suspense, useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Info } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import type { Handover } from "@/lib/declutter/api";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclBuy";
import type { MsgKey } from "@/lib/i18n/en";
import { loadModule, untilReload } from "@/lib/loadModule";

/** Area 05 #1: a tip in the member's language (dbuy.tip.<key>; the English is SUMMARY_TIPS word for word). */
const tipWords = (k: keyof typeof SUMMARY_TIPS) => t(`dbuy.tip.${k}` as MsgKey);

/** Exact cents with two decimals, as a receipt prints them ("$0.85", "$12.00"). */
export const exact = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The words each info tip holds, in the buyer's words. */
export const SUMMARY_TIPS = {
  items: "What the seller asked. The seller keeps all of it, after any bundle discount.", // FTUD-316
  discount: "The seller's bundle discount for buying more than one item.",
  // Audit 11-10 F354: how the fee is worked out, as declutter_start_checkout charges it (declutter_buyer_fee_cents:
  // 5% of the items after any bundle discount, plus 70c; the seller's delivery rate or the shipping counts too).
  serviceFee: "$0.70 plus 5% of the items, once per checkout, however many items you buy from this seller. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.",
  serviceFeeSellerDelivery: "$0.70 plus 5% of the items and the seller's delivery, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.",
  serviceFeeShip: "$0.70 plus 5% of the items and the shipping, once per checkout. It pays for card processing and keeps Declutter running. The seller gets the full item price, after any bundle discount.",
  pickup: "Picking it up yourself is always free.",
  delivery: "A local Helpr picks it up and brings it to you. It's $5, or $50 if any item is large, at any distance. If no Helpr takes it within 48 hours, what you paid for delivery comes back.",
  sellerDelivery: "The seller brings it to you at the time you picked.",
  ship: "The postage for the carrier you picked.",
  tax: "No sales tax is charged on Declutter items.",
  gift: "Your gift card pays first. Anything left on it stays yours.",
} as const;

// Radix's popover (~12 KB gz with its popper) loads beside Buying's first screen, not on it (Q178; SummaryInfoPopover.tsx).
const loadTipPopover = () => loadModule(() => import("./SummaryInfoPopover"));
const SummaryInfoPopover = lazy(async () => (await loadTipPopover()) ?? untilReload());

/** The (i) button. A 44 px tap, drawn small. */
const TipButton = forwardRef<HTMLButtonElement, { label: string } & ComponentPropsWithoutRef<"button">>(({ label, ...rest }, ref) => (
  <Button ref={ref} type="button" variant="ghost" size="iconCompact" aria-label={t("dbuy.sum.about", { label })} data-summary-tip={label}
    className="-my-3 -ml-1.5 text-muted-foreground [&_svg]:size-3.5" {...rest}>
    <Info aria-hidden />
  </Button>
));
TipButton.displayName = "TipButton";

/** A small (i) that opens one sentence about a line. Until the popover's chunk is in, the same button stands in, and a
 *  tap on it opens the tip once it arrives. */
function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [wantOpen, setWantOpen] = useState(false);
  useEffect(() => { void loadTipPopover(); }, []);
  return (
    <Suspense fallback={<TipButton label={label} onClick={() => setWantOpen(true)} />}>
      <SummaryInfoPopover label={label} defaultOpen={wantOpen} trigger={<TipButton label={label} />}>{children}</SummaryInfoPopover>
    </Suspense>
  );
}

function Line({ label, tip, more, value, data }: { label: string; tip: string; more?: ReactNode; value: ReactNode; data: string }) {
  return (
    <div className="flex items-center justify-between gap-3" data-summary-line={data}>
      <dt className="flex min-w-0 items-center gap-0.5">
        <span>{label}</span>
        <InfoTip label={label}>{tip}{more}</InfoTip>
      </dt>
      <dd className="shrink-0 font-semibold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

/** FTU-0801 (audit 12-3): the fee tip ends with the way to the Fees page, where every fee is listed. */
const FeesLink = () => (
  <Link to="/fees" className="mt-1 flex min-h-11 items-center font-semibold text-foreground underline underline-offset-2" data-summary-fees-link="">{t("dbuy.tip.allFees")}</Link>
);

const PICKUP_WAYS: Handover[] = ["porch", "pickup_home", "meetup"];

export function CheckoutPriceSummary({
  itemCount, itemsCents, discountCents, way, wayCents, serviceFeeCents, taxCents, payCents, gift = null,
}: {
  itemCount: number;
  itemsCents: number;
  discountCents: number;
  /** The way chosen; undefined when none is open (no line then). */
  way: Handover | undefined;
  /** What that way costs: 0 for a pickup or a free seller delivery, null while a delivery or postage is not priced yet. */
  wayCents: number | null;
  serviceFeeCents: number;
  taxCents: number;
  payCents: number;
  /**
   * The lead's money review (11-07): a picked gift card (giftSplit, only once the total is whole): a "Gift card" line
   * takes its part off, and "Pay by card" ends the summary with what goes on the card (the Pay button's figure).
   */
  gift?: { fromGiftCents: number; onCardCents: number } | null;
}) {
  useLanguage();
  const pickup = way !== undefined && PICKUP_WAYS.includes(way);
  const wayTip = !way ? "" : pickup ? tipWords("pickup") : way === "delivery" ? tipWords("delivery") : way === "ship" ? tipWords("ship") : tipWords("sellerDelivery");
  const unpriced = way !== undefined && !pickup && wayCents === null;
  return (
    <dl className="space-y-2.5" data-checkout-price-summary="">
      <Line data="items" label={itemCount > 1 ? t("dbuy.sum.items", { n: itemCount }) : t("dbuy.sum.item")} tip={tipWords("items")} value={exact(itemsCents)} />
      {discountCents > 0 && <Line data="discount" label={t("dbuy.sum.discount")} tip={tipWords("discount")} value={`−${exact(discountCents)}`} />}
      <Line data="service-fee" label={t("dbuy.sum.serviceFee")} value={exact(serviceFeeCents)} more={<FeesLink />}
        tip={way === "seller_delivery" ? tipWords("serviceFeeSellerDelivery") : way === "ship" ? tipWords("serviceFeeShip") : tipWords("serviceFee")} />
      {/* A delivery or postage not priced yet has no line: the Total says "+ delivery" until it is. */}
      {way && !unpriced && (
        <Line data="way" label={pickup ? t("dbuy.sum.pickup") : way === "delivery" ? t("dbuy.sum.helprDelivery") : way === "ship" ? t("dbuy.sum.shipping") : t("dbuy.sum.sellerDelivery")} tip={wayTip}
          value={wayCents === 0 || pickup ? <span className="font-bold text-primary" data-summary-free="">{t("dbuy.sum.free")}</span> : exact(wayCents as number)} />
      )}
      {/* FTUD-235: no sales tax is charged on Declutter, so no "Sales tax $0.00" row; only a real tax gets a line. */}
      {taxCents > 0 && <Line data="tax" label={t("dbuy.sum.tax")} tip={tipWords("tax")} value={exact(taxCents)} />}
      <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2.5" data-summary-line="total">
        <dt className="text-ds-16 font-bold text-foreground">{t("dbuy.sum.total")}</dt>
        <dd className="text-right text-ds-24 font-bold tabular-nums text-foreground">
          {exact(payCents)}
          {/* Delivery chosen but not priced yet: the total is not complete, so say so (money review #4). */}
          {unpriced && <span className="ml-1 text-ds-14 font-semibold text-muted-foreground">{way === "ship" ? t("dbuy.sum.plusShipping") : t("dbuy.sum.plusDelivery")}</span>}
        </dd>
      </div>
      {gift && gift.fromGiftCents > 0 && (
        <>
          <Line data="gift" label={t("dbuy.sum.gift")} tip={tipWords("gift")} value={`−${exact(gift.fromGiftCents)}`} />
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2.5" data-summary-line="pay-by-card">
            <dt className="text-ds-16 font-bold text-foreground">{t("dbuy.sum.payByCard")}</dt>
            <dd className="text-right text-ds-24 font-bold tabular-nums text-foreground">{exact(gift.onCardCents)}</dd>
          </div>
        </>
      )}
    </dl>
  );
}
