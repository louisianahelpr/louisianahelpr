/**
 * Custom orders (20261106205852): the buyer orders the shop's price. They pick a ready date (from tomorrow to 90 days
 * out, on a day the shop fills orders and not a full day: the same rules shops_order_custom_quote applies), read the
 * shop's cancel rule BEFORE paying, and are sent to Stripe's page (shop-checkout 'order' with custom_request_id).
 * SHO-328/329: work the shop does at the buyer's place asks for that address, and goods can be picked up, brought by
 * the shop or brought by a Helpr, like any other order. The server re-checks every rule; nothing here is the protection.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DatePickerField } from "@/components/DatePickerField";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { shopWords } from "@/lib/shops/shopWords";
import "@/lib/i18n/enShopOrders";
import { deliveryAddressProblem, fetchDeliveryOffer, fetchHelprDeliveryQuote, type HelprQuote } from "@/lib/shops/delivery";
import { hasNothingToDeliver, type ShopItemKind } from "@/lib/shops/items";
import { customDayText, type CustomRequest } from "@/lib/shops/customRequests";
import {
  buyerFeeCents,
  cancelPolicyText,
  CUSTOM_ORDER_LEAD_DAYS,
  earliestReadyDate,
  fetchOrderTerms,
  firstOpenReadyDate,
  formatCents,
  readyDateProblem,
  type OrderTerms,
  requestCustomOrder,
  SHOP_SERVICE_FEE_INCLUDED,
} from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { usePageRestored } from "@/hooks/usePageRestored";
import { fetchHandoverMode } from "@/lib/shops/handover";
import { HandoverModeNote } from "./ShopHandoverModePicker";
import { refundTimeLine } from "./shopOrderSheetWords";
import { DeliveryHowNote, dropoffSent, EMPTY_DROPOFF, EMPTY_WORK_ADDRESS, ShopDeliveryChoice, ShopWorkAddressFields, workAddressOk, type FulfillmentHow } from "./ShopFulfillmentFields";
import { useFirstPayoutFeeCents } from "@/hooks/useFirstPayoutFee";

/** The payment line for the request's plan: today's card hold, or half now and the rest on the ready date.
 * SHO-343: the shop already set the price, so what it confirms is the buyer's ready date (the same 24-hour or
 * ready-date-ends window as ORDER_HOLD_TEXT, SHO-191). */
export const CUSTOM_ORDER_PAY_TEXT: Record<CustomRequest["payment_plan"], string> = {
  full_hold:
    "Your card is held, not charged. The shop confirms your ready date within 24 hours, or before it closes that day if that's sooner. Your card is charged only then.",
  deposit_50: "Half is charged when the shop accepts, and the rest on the ready date to the same card.",
};

export default function ShopCustomOrderForm({ request, onDone }: { request: CustomRequest; onDone: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const shopId = request.shop_id;
  const terms = useQuery({ queryKey: ["shops", "order-terms", shopId], queryFn: () => fetchOrderTerms(shopId) });
  // A failed read of the shop's delivery offer just leaves pickup, as on the order sheet.
  const offer = useQuery({ queryKey: ["shops", "delivery-offer", shopId], queryFn: () => fetchDeliveryOffer(shopId) });
  const { t: words } = useLanguage();
  const [picked, setPicked] = useState<FulfillmentHow>("pickup");
  const [addr, setAddr] = useState(EMPTY_DROPOFF);
  const [svc, setSvc] = useState(EMPTY_WORK_ADDRESS);
  const [quote, setQuote] = useState<{ for: string; q: HelprQuote } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [pickedDate, setReadyDate] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  // SSH-03: Back from the payment page can bring this page back as it was left, stuck on "Opening…".
  usePageRestored(() => setOpening(false));
  // SSH-09: the shop's pickup rule, as the pickup box below read it, goes with the terms (SHO-074, custom orders too).
  const handover = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId) });
  const t = terms.data;
  const lead = CUSTOM_ORDER_LEAD_DAYS;
  // SHO-323: never before the day the shop said it can have it ready (an older price has none: from tomorrow).
  const readyFrom = request.ready_from ?? null;
  const problemOn = (iso: string, terms: OrderTerms) => (readyFrom && iso < readyFrom ? "too_soon" : readyDateProblem(iso, terms, lead));
  const firstDate = t ? firstOpenReadyDate(t, lead, readyFrom) : null;
  // Starts on the buyer's own need-by day when the shop can make it, else on the shop's first open day.
  const wanted = request.wanted_date;
  const readyDate = pickedDate ?? (t && wanted && problemOn(wanted, t) === null ? wanted : readyFrom ? firstDate ?? "" : "");
  const dateProblem = t && readyDate ? problemOn(readyDate, t) : null;
  const refundLine = t && dateProblem === null ? refundTimeLine(t, readyDate) : null;
  const price = request.quote_cents ?? 0;
  // S2-015 (Shops audit 2): the first-time setup fee shop-checkout adds, shown the order sheet's way.
  const setupFeeCents = useFirstPayoutFeeCents();
  const id = (s: string) => `custom-order-${request.id}-${s}`;

  // SHO-343: the date field's own height while the shop's days load, not a text line.
  if (terms.isLoading || offer.isLoading || (handover.isLoading && handover.errorUpdateCount === 0)) return <Skeleton className="h-11 w-full rounded-2xl" role="status" aria-label={words("shb.co.loading")} />;
  if (terms.isError || !t) {
    return (
      <div className="space-y-2" role="alert">
        <p className="text-ds-13">{shopsErrorMessage(terms.error)}</p>
        <Button type="button" size="sm" variant="outline" disabled={terms.isFetching} onClick={() => void terms.refetch()}>{words("shb.custom.tryAgain")}</Button>
      </div>
    );
  }
  const policy = cancelPolicyText(t.cancel_policy, t.ready_tap_cancel);
  // SHO-328: work at the buyer's place needs its address (the server refuses the order without one).
  const atHome = request.at_buyer === true;
  // SHO-329: a service that hands nothing back, or done at the buyer's place, has nothing to bring.
  const nothingToBring = !request.kind || hasNothingToDeliver({ kind: request.kind as ShopItemKind, subtype: request.subtype ?? "", at_buyer: atHome });
  const delivers = offer.data?.delivers === true && !nothingToBring;
  const helprOffered = offer.data?.helpr_delivery === true && offer.data.helpr_ready !== false && !nothingToBring;
  const how: FulfillmentHow = (picked === "shop" && delivers) || (picked === "helpr" && helprOffered) ? picked : "pickup";
  const addrProblem = how === "pickup" ? null : deliveryAddressProblem(addr);
  const dropoff = dropoffSent(addr);
  const addrKey = JSON.stringify(dropoff);
  // The price shown is the price sent: only a quote for the address as typed now counts.
  const helprCents = how === "helpr" && quote?.for === addrKey ? quote.q.delivery_cents : null;
  const deliveryCents = how === "shop" ? offer.data?.fee_cents ?? 0 : helprCents ?? 0;
  // SHO-201 (owner 12-22): the buyer's fee is on the price plus the shop's own delivery fee; never a Helpr's.
  const feeCents = buyerFeeCents(price + (how === "shop" ? deliveryCents : 0));
  const canSend = !!readyDate && dateProblem === null && !opening && price > 0 && addrProblem === null
    && (!atHome || workAddressOk(svc)) && (how !== "helpr" || helprCents !== null);

  const seeHelprPrice = async () => {
    setQuoting(true);
    try {
      const q = await fetchHelprDeliveryQuote(shopId, dropoff);
      setQuote({ for: addrKey, q });
    } catch (err) {
      toast.error(shopsErrorMessage(err));
    } finally {
      setQuoting(false);
    }
  };

  const send = async () => {
    setOpening(true);
    try {
      const url = await requestCustomOrder({
        requestId: request.id, shopId, readyDate, note: "",
        // The cancel terms shown below: shop-checkout refuses (terms_changed) if the shop changed them since.
        terms: { cancel_policy: t.cancel_policy, ready_tap_cancel: t.ready_tap_cancel, handover_mode: handover.data },
        ...(atHome ? { serviceAddress: { line1: svc.line1.trim(), city: svc.city.trim(), postal_code: svc.postal_code.trim() } } : {}),
        ...(how === "shop" ? { delivery: dropoff, shopDeliveryCents: deliveryCents } : {}),
        ...(how === "helpr" && helprCents !== null ? { delivery: dropoff, helprCents } : {}),
      });
      await openExternalUrl(url, (how) => {
        setOpening(false);
        void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
        void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
        // Stripe's own way back opens the right page itself (IPH-01), as in ShopOrderSheet.
        if (how === "link") return;
        onDone();
        navigate("/shops/orders");
      });
    } catch (err) {
      toast.error(shopsErrorMessage(err));
      setOpening(false);
      // The delivery price moved: the buyer sees the new one before sending again.
      if ((err as { message?: unknown } | null)?.message === "delivery_rate_changed") {
        setQuote(null);
        void qc.invalidateQueries({ queryKey: ["shops", "delivery-offer", shopId] });
      }
      void qc.invalidateQueries({ queryKey: ["shops", "order-terms", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "handover-mode", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="shop-custom-order-form">
      {/* SHO-343: the form opens under the card, so it says what it is. */}
      <p className="text-ds-13 font-semibold">{request.shop_name ? words("shb.co.title", { shop: request.shop_name }) : words("shb.co.titleNoName")}</p>
      <ShopDeliveryChoice idPrefix={id("to")} offer={offer.data} delivers={delivers} helprOffered={helprOffered} how={how} onHow={setPicked}
        addr={addr} onAddr={setAddr} addrProblem={addrProblem} helprCents={helprCents} quote={quote?.q ?? null} quoting={quoting}
        onSeePrice={() => void seeHelprPrice()} />
      {atHome ? <ShopWorkAddressFields idPrefix={id("at")} value={svc} onValue={setSvc} /> : null}
      <div className="space-y-1">
        <Label htmlFor={id("date")}>{words("shb.co.date")}</Label>
        <DatePickerField
          id={id("date")}
          value={readyDate}
          onChange={setReadyDate}
          min={[earliestReadyDate(t, lead), readyFrom ?? ""].sort()[1]}
          isDateDisabled={(iso) => problemOn(iso, t) !== null}
          // Launch pass 1: a custom order can be a service, so the prompt doesn't assume a pickup.
          placeholder={words(firstDate ? "shb.co.pick" : "shb.co.noDays")}
          aria-invalid={dateProblem !== null}
          aria-describedby={id("date-help")}
        />
        <p id={id("date-help")} className="text-ds-11 text-muted-foreground">
          {dateProblem === "too_soon"
            ? (readyFrom ? words("shb.custom.tooSoon", { date: customDayText(readyFrom) }) : words("shb.co.fromTomorrow"))
            : dateProblem === "closed"
              ? words("shb.co.closed")
              : dateProblem === "full"
                ? words("shb.co.full")
                : dateProblem === "too_far"
                  ? words("shb.co.tooFar")
                  : readyFrom
                    ? words("shb.custom.shopReadyFrom", { date: customDayText(readyFrom) })
                    : words("shb.co.greyed")}
        </p>
      </div>
      <dl className="space-y-1 text-ds-13">
        <div className="flex justify-between gap-2"><dt>{words("shb.co.price")}</dt><dd>{formatCents(price)}</dd></div>
        {how === "shop" || helprCents !== null ? (
          <div className="flex justify-between gap-2" data-testid="shop-custom-order-delivery">
            <dt>{words(how === "helpr" ? "sho.sheet.helpr" : "sho.sheet.shopDelivery")}</dt>
            <dd>{deliveryCents > 0 ? formatCents(deliveryCents) : words("sho.sheet.free")}</dd>
          </div>
        ) : null}
        {setupFeeCents > 0 ? <div className="flex justify-between gap-2"><dt>{words("shb.co.setupFee")}</dt><dd data-testid="shop-custom-order-setup-fee">{formatCents(setupFeeCents)}</dd></div> : null}
        <div className="flex justify-between gap-2 font-semibold"><dt>{words("shb.co.total")}</dt><dd data-testid="shop-custom-order-total">{formatCents(price + feeCents + setupFeeCents + deliveryCents)}</dd></div>
        <p className="text-ds-11 text-muted-foreground">{`${shopWords(SHOP_SERVICE_FEE_INCLUDED)} ${words("shb.co.tax")}`}</p>
      </dl>
      <div className="space-y-1">
        <p className="text-ds-13 font-semibold">{words("shb.co.rule", { rule: policy.label })}</p>
        {/* SSH-09: the order sheet's own lines: withdrawing is free until the shop answers, and the refund time as a day. */}
        <p className="text-ds-11 text-muted-foreground">
          {t.cancel_policy === "until_accept" ? policy.detail : `${words("sho.sheet.withdrawFree")} ${policy.detail}`}
        </p>
        {refundLine ? <p className="text-ds-11 font-semibold" data-testid="shop-custom-order-refund-time">{refundLine}</p> : null}
      </div>
      {how !== "pickup" ? <DeliveryHowNote by={how} />
        : request.kind && request.kind !== "service" && !atHome ? <HandoverModeNote shopId={shopId} inPerson={request.kind === "rental"} /> : null}
      <p className="text-ds-11 text-muted-foreground">{shopWords(CUSTOM_ORDER_PAY_TEXT[request.payment_plan])}</p>
      {/* SHO-343: a service is done where the shop says, so only goods being picked up say so. */}
      {request.kind && request.kind !== "service" && how === "pickup" ? (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-custom-order-pickup">
          {words(delivers || helprOffered ? "shb.co.pickupHere" : "shb.co.pickup")}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={opening} onClick={onDone}>{words("shb.cr.cancel")}</Button>
        <Button type="button" className="btn-grad-primary" disabled={!canSend} onClick={() => void send()}>
          {words(opening ? "shb.co.opening" : "shb.co.go")}
        </Button>
      </div>
    </div>
  );
}
