/**
 * FTUD-62 / FTUD-63 (first-time-user Declutter audit 12-11): what an admin needs before refunding a shipped order, and
 * who else had a share in the sale. On Problems and Find an order: the carrier and service, the tracking code linked to
 * USPS, the latest scan, the ship-by time, when the carrier got it and when it was delivered; and the seller's manager
 * with their share. Read only, from declutter_admin_order_extras (20261212024256, admin only).
 */
import { useQuery } from "@tanstack/react-query";
import { fetchOrderExtras, SERVICE_WORDS, trackingWords, uspsTrackingUrl, type AdminOrderExtras } from "@/lib/declutter/adminShipping";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { orderWhen } from "@/lib/declutter/timeLeft";

export const orderExtrasKey = (ids: string[]) => ["declutter", "admin-order-extras", [...ids].sort().join(",")] as const;

/** The extras for these orders, keyed by order id. Null before the read is on the server. */
export function useOrderExtras(ids: string[]) {
  return useQuery({ queryKey: orderExtrasKey(ids), queryFn: () => fetchOrderExtras(ids), enabled: ids.length > 0, staleTime: 30_000 });
}

/** "Paid, not handed over yet" is wrong for a parcel the carrier already has: say where it is instead. */
export function shippedStatusWords(status: string, handover: string, x: AdminOrderExtras | undefined): string | null {
  if (handover !== "ship" || status !== "paid" || !x) return null;
  if (x.delivered_at) return "Paid, delivered by the carrier";
  if (x.accepted_at) return "Paid, in the mail";
  return "Paid, not shipped yet";
}

export function ShipmentFacts({ handover, x }: { handover: string; x: AdminOrderExtras | undefined }) {
  if (handover !== "ship" || !x) return null;
  const code = x.tracking_code;
  return (
    <div className="space-y-0.5 text-ds-13" data-shipment-facts="">
      <p>Carrier: {x.service ? SERVICE_WORDS[x.service] ?? `USPS (${x.service})` : "USPS"}</p>
      <p>
        Tracking:{" "}
        {code ? (
          <a href={uspsTrackingUrl(code)} target="_blank" rel="noopener noreferrer" className="link-standard break-all" data-tracking-link="">{code}</a>
        ) : x.label_state === "failed" ? "The shipping label couldn't be made" : "No label yet"}
      </p>
      <p data-latest-scan="">
        Latest scan: {trackingWords(x.tracking_status)}{x.last_update_at && x.tracking_status ? `, updated ${orderWhen(x.last_update_at)}` : ""}
      </p>
      {x.ship_by ? <p data-ship-by="">Ship by: {orderWhen(x.ship_by)}{!x.accepted_at && new Date(x.ship_by).getTime() < Date.now() ? " (missed)" : ""}</p> : null}
      {x.accepted_at ? <p>Carrier got it: {orderWhen(x.accepted_at)}</p> : null}
      <p data-delivered-at="">{x.delivered_at ? `Delivered: ${orderWhen(x.delivered_at)}` : "Not delivered yet"}</p>
    </div>
  );
}

export function ManagerShare({ x }: { x: AdminOrderExtras | undefined }) {
  if (!x?.manager_id) return null;
  const share = x.manager_share_cents ?? 0;
  return (
    <p className="text-ds-13" data-manager-share="">
      Manager:{" "}
      <a href={`/admin?view=people&user=${encodeURIComponent(x.manager_id)}`} className="link-standard">{x.manager_name ?? "A member"}</a>
      {share > 0 ? ` gets ${formatPrice(share)} of this sale.` : " has no share in this sale."}
    </p>
  );
}
