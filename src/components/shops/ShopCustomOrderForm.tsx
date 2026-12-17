/**
 * Custom orders (20261106205852): the buyer orders the shop's price. They pick a ready date (from tomorrow to 90 days
 * out, on a day the shop fills orders and not a full day: the same rules shops_order_custom_quote applies), read the
 * shop's cancel rule BEFORE paying, and are sent to Stripe's page (shop-checkout 'order' with custom_request_id).
 * Pickup only for now. The server re-checks every rule; nothing here is the protection.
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
import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";

/** The payment line for the request's plan: today's card hold, or half now and the rest on the ready date.
 * SHO-343: the shop already set the price, so what it confirms is the buyer's ready date (the same 24-hour or
 * ready-date-ends window as ORDER_HOLD_TEXT, SHO-191). */
export const CUSTOM_ORDER_PAY_TEXT: Record<CustomRequest["payment_plan"], string> = {
  full_hold:
    "Your card is held, not charged. The shop confirms your ready date within 24 hours, or before that day ends if that's sooner. Your card is charged only then.",
  deposit_50: "Half is charged when the shop accepts, and the rest on the ready date to the same card.",
};

export default function ShopCustomOrderForm({ request, onDone }: { request: CustomRequest; onDone: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const shopId = request.shop_id;
  const terms = useQuery({ queryKey: ["shops", "order-terms", shopId], queryFn: () => fetchOrderTerms(shopId) });
  const { t: words } = useLanguage();
  const [pickedDate, setReadyDate] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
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
  const price = request.quote_cents ?? 0;
  // S2-015 (Shops audit 2): the first-time setup fee shop-checkout adds, shown the order sheet's way.
  const setupFeeCents = useFirstPayoutFeeCents();
  const setupFeeKnown = useFirstPayoutFeeKnown();
  const id = (s: string) => `custom-order-${request.id}-${s}`;

  // SHO-343: the date field's own height while the shop's days load, not a text line.
  if (terms.isLoading) return <Skeleton className="h-11 w-full rounded-2xl" role="status" aria-label="Loading the shop's days" />;
  if (terms.isError || !t) {
    return (
      <div className="space-y-2" role="alert">
        <p className="text-ds-13">{shopsErrorMessage(terms.error)}</p>
        <Button type="button" size="sm" variant="outline" disabled={terms.isFetching} onClick={() => void terms.refetch()}>Try again</Button>
      </div>
    );
  }
  const policy = cancelPolicyText(t.cancel_policy, t.ready_tap_cancel);
  const canSend = !!readyDate && dateProblem === null && !opening && price > 0;

  const send = async () => {
    setOpening(true);
    try {
      const url = await requestCustomOrder({
        requestId: request.id, shopId, readyDate, note: "",
        // The cancel terms shown below: shop-checkout refuses (terms_changed) if the shop changed them since.
        terms: { cancel_policy: t.cancel_policy, ready_tap_cancel: t.ready_tap_cancel },
      });
      await openExternalUrl(url, () => {
        setOpening(false);
        void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
        void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
        onDone();
        navigate("/shops/orders");
      });
    } catch (err) {
      toast.error(shopsErrorMessage(err));
      setOpening(false);
      void qc.invalidateQueries({ queryKey: ["shops", "order-terms", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-3" data-testid="shop-custom-order-form">
      {/* SHO-343: the form opens under the card, so it says what it is. */}
      <p className="text-ds-13 font-semibold">{request.shop_name ? `Order ${request.shop_name}'s price` : "Order the shop's price"}</p>
      <div className="space-y-1">
        <Label htmlFor={id("date")}>Ready date</Label>
        <DatePickerField
          id={id("date")}
          value={readyDate}
          onChange={setReadyDate}
          min={[earliestReadyDate(t, lead), readyFrom ?? ""].sort()[1]}
          isDateDisabled={(iso) => problemOn(iso, t) !== null}
          // Launch pass 1: a custom order can be a service, so the prompt doesn't assume a pickup.
          placeholder={firstDate ? "Pick the day it's ready" : "No open days in the next 90 days"}
          aria-invalid={dateProblem !== null}
          aria-describedby={id("date-help")}
        />
        <p id={id("date-help")} className="text-ds-11 text-muted-foreground">
          {dateProblem === "too_soon"
            ? (readyFrom ? words("shb.custom.tooSoon", { date: customDayText(readyFrom) }) : "Pick a day from tomorrow on.")
            : dateProblem === "closed"
              ? "The shop doesn't fill orders on that day."
              : dateProblem === "full"
                ? "That day is full. Pick another day."
                : dateProblem === "too_far"
                  ? "Pick a day in the next 90 days."
                  : readyFrom
                    ? words("shb.custom.shopReadyFrom", { date: customDayText(readyFrom) })
                    : "Greyed-out days are closed or full."}
        </p>
      </div>
      <dl className="space-y-1 text-ds-13">
        <div className="flex justify-between gap-2"><dt>Price</dt><dd>{formatCents(price)}</dd></div>
        {setupFeeCents > 0 ? <div className="flex justify-between gap-2"><dt>One-time account setup fee</dt><dd data-testid="shop-custom-order-setup-fee">{formatCents(setupFeeCents)}</dd></div> : null}
        <div className="flex justify-between gap-2 font-semibold"><dt>You pay before tax</dt><dd data-testid="shop-custom-order-total">{formatCents(price + buyerFeeCents(price) + setupFeeCents)}</dd></div>
        <p className="text-ds-11 text-muted-foreground">{`${SHOP_SERVICE_FEE_INCLUDED} ${setupFeeKnown ? "Any sales tax is added on the payment page." : "Any sales tax and one-time setup fee are added on the payment page."}`}</p>
      </dl>
      <div className="space-y-1">
        <p className="text-ds-13 font-semibold">{`Cancel rule: ${policy.label}`}</p>
        <p className="text-ds-11 text-muted-foreground">{policy.detail}</p>
      </div>
      <p className="text-ds-11 text-muted-foreground">{CUSTOM_ORDER_PAY_TEXT[request.payment_plan]}</p>
      {/* SHO-343: a custom order has no delivery; a service is done where the shop says, so only goods say pickup. */}
      {request.kind && request.kind !== "service" ? (
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-custom-order-pickup">
          Pickup only: you collect it from the shop. You see the pickup address once the shop confirms.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={opening} onClick={onDone}>Cancel</Button>
        <Button type="button" className="btn-grad-primary" disabled={!canSend} onClick={() => void send()}>
          {opening ? "Opening the payment page…" : "Go to payment"}
        </Button>
      </div>
    </div>
  );
}
