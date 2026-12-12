/**
 * A shipped order's card body (docs/specs/shipping-draft.md section 6; Q2259; B134). Before this a ship order fell
 * into the pickup branch of the order card: "Pickup at the seller's home", a pickup booking panel and door tips.
 *
 * Seller: the tracker (Paid -> Packed -> Shipped -> Delivered), ONE next-step line with the Ship-by day
 *   - before Packed: "Next: print the label and pack it · Ship by Wed, Nov 4"
 *   - after Packed:  "Next: drop it off at USPS · by Wed, Nov 4" (or UPS: the label's own carrier)
 *   - after the carrier's acceptance scan: "On its way." with the carrier's status; delivered: when the payout comes,
 * the tracking number, and the buttons: "Print label" (outline; the label file in the browser) and "Packed" (green
 * primary, on the RIGHT). Nothing to print until the label is bought and the payment taken (the server says so).
 * Buyer: the tracking number and "Track" (the carrier's own page). The buyer's tracker and line sit in the card head
 * (BuyingOrders buyerNextStep), so this part only adds the number.
 * Every rule is the server's: declutter_my_ship_label / declutter_mark_packed (20261102023246),
 * declutter_my_ship_tracking (20261102025148).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HelprSpinner } from "@/components/ui/HelprSpinner";
import { ErrorState } from "@/components/ui/ErrorState";
import { NextStep, type NextStepValue } from "@/components/ui/NextStep";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  fetchMyShipLabel,
  fetchMyShipTracking,
  markPacked,
  shipByWords,
  shipLabelKey,
  shipTrackingKey,
  shipCarrier,
  trackingStatusWords,
  trackingUrl,
  type ShipLabel,
} from "@/lib/declutter/shipOrder";
import { OrderSteps } from "./OrderSteps";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclShip";


/** A label being cancelled, cancelled, or refused a refund by the carrier: the sale is off, so nothing to print or ship. */
const isVoided = (state: string | null | undefined) => state === "void_requested" || state === "voided" || state === "void_rejected";

/** The seller's next-step line for a shipped order. Pure: tested apart from the screen. */
export function sellerShipNext(l: Pick<ShipLabel, "label_url" | "label_state" | "service" | "ship_by" | "packed_at" | "accepted_at" | "delivered_at" | "tracking_status"> | null): NextStepValue {
  if (!l) return { who: "info", text: t("ship.loadingLabel") };
  if (l.delivered_at) return { who: "info", text: t("ship.delivered") };
  if (l.accepted_at) return { who: "info", text: t("ship.onItsWay", { status: trackingStatusWords(l.tracking_status) ?? t("ship.inTransit") }) };
  if (isVoided(l.label_state)) {
    return { who: "info", text: t("ship.voided") };
  }
  if (!l.label_url) return { who: "info", text: t("ship.making") };
  const by = shipByWords(l.ship_by);
  return l.packed_at
    ? { who: "you", text: t("ship.dropOff", { carrier: shipCarrier(l.service) }), by: by ? t("ship.by", { day: by }) : null }
    : { who: "you", text: t("ship.printPack"), by: by ? t("ship.shipBy", { day: by }) : null };
}

export function ShipOrderPanel({ orderId, side }: { orderId: string; side: "buyer" | "seller" }) {
  return side === "seller" ? <SellerShip orderId={orderId} /> : <BuyerShip orderId={orderId} />;
}

function SellerShip({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const label = useQuery({ queryKey: shipLabelKey(orderId), queryFn: () => fetchMyShipLabel(orderId) });
  const pack = useMutation({
    mutationFn: () => markPacked(orderId),
    onSuccess: () => {
      toast(t("ship.markedPacked"));
      void qc.invalidateQueries({ queryKey: shipLabelKey(orderId) });
    },
    onError: (e) => toast.error(declutterErrorMessage(e)),
  });
  if (label.isPending) return <HelprSpinner />;
  if (label.isError) {
    return <ErrorState variant="inline" title={t("ship.labelLoadFail")} body={declutterErrorMessage(label.error)} onRetry={() => void label.refetch()} />;
  }
  const l = label.data;
  const voided = isVoided(l.label_state);
  const canPack = !!l.label_url && !l.packed_at && !l.accepted_at && !voided;
  return (
    <div className="space-y-2" data-ship-panel="seller">
      <OrderSteps facts={{ handover: "ship", side: "seller", booked: false, packed: !!l.packed_at, pickedUp: !!l.accepted_at, delivered: !!l.delivered_at, done: l.order_status === "handed_over" }} />
      <NextStep value={sellerShipNext(l)} className="!text-ds-14" />
      {/* FTUD-240: the seller can follow the parcel too (the buyer's Track, the same carrier page); none once the label is cancelled. */}
      {l.tracking_code && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-ds-13 text-muted-foreground">{t("ship.tracking")} <span className="font-mono">{l.tracking_code}</span></p>
          {!voided && (
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => void openExternalUrl(trackingUrl(l.service, l.tracking_code as string))} data-seller-track="">
              {t("ship.track")}
            </Button>
          )}
        </div>
      )}
      {l.label_url && !l.accepted_at && !voided && (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button type="button" variant="outline" size="sm" onClick={() => void openExternalUrl(l.label_url as string)} data-print-label="">
            {t("ship.printLabel")}
          </Button>
          {canPack && (
            <Button type="button" size="sm" disabled={pack.isPending} onClick={() => pack.mutate()} data-packed="">
              {t("ship.packed")}
            </Button>
          )}
          {/* FTUD-113: "Print label" assumes a printer; this says where to print without one. */}
          <p className="w-full text-right text-ds-12 text-muted-foreground" data-no-printer="">{t("ship.noPrinter")}</p>
        </div>
      )}
    </div>
  );
}

function BuyerShip({ orderId }: { orderId: string }) {
  // The card head reads the same key (useBuyingTracker), so this is no second read.
  const tr = useQuery({ queryKey: shipTrackingKey(orderId), queryFn: () => fetchMyShipTracking(orderId) });
  if (tr.isPending) return null;
  if (tr.isError) {
    return <ErrorState variant="inline" title={t("ship.trackLoadFail")} body={declutterErrorMessage(tr.error)} onRetry={() => void tr.refetch()} />;
  }
  const code = tr.data.tracking_code;
  if (!code) return <p className="text-ds-13 text-muted-foreground" data-ship-panel="buyer">{t("ship.trackingLater")}</p>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3" data-ship-panel="buyer">
      <p className="text-ds-13 text-muted-foreground">{t("ship.carrierTracking", { carrier: shipCarrier(tr.data.service) })} <span className="font-mono">{code}</span></p>
      <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => void openExternalUrl(trackingUrl(tr.data.service, code))} data-track="">
        {t("ship.track")}
      </Button>
    </div>
  );
}
