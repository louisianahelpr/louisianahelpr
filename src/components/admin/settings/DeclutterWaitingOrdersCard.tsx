/**
 * DEC-160 (fix queue 12-03 Q1-06 review): Admin > Declutter "Waiting orders". A paid pickup whose time has passed with
 * nobody saying anything holds the money (owner 10-30: nudged at 24 hours, then weekly, an admin problem at 60 days).
 * The 72-hour staff alert for a quiet porch order (owner Q2151 b) names the order and links here
 * (/admin?view=declutter&order=<id>), so staff can find it: that row is marked and scrolled to. Read only: nothing
 * here moves money or changes an order. Rows come from declutter_admin_waiting_orders (admin only, 20261203201745).
 * Guard: src/test/fixQueue1203/q1-06.test.tsx.
 */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchWaitingOrders, type WaitingOrder } from "@/lib/declutter/adminProblemCase";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { endSentence } from "@/lib/utils";
import { AdminCard } from "../AdminViewShell";
import { OrderFindLink } from "./DeclutterOrderFindLink";

const KIND: Record<string, string> = { porch: "Porch pickup", pickup_home: "Door pickup", meetup: "Meetup" };

/** The order the admin was sent to (the staff alert's link), if any. */
function linkedOrder(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("order");
}

function WaitingRow({ o, linked }: { o: WaitingOrder; linked: boolean }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (linked) ref.current?.scrollIntoView?.({ block: "center" });
  }, [linked]);
  return (
    <li ref={ref} data-waiting-order={o.order_id} aria-current={linked ? "true" : undefined}
      className={`space-y-1 rounded-lg border p-3 text-sm ${linked ? "border-primary ring-2 ring-primary" : ""}`}>
      <p className="font-semibold">{o.items}</p>
      <p className="text-muted-foreground">{KIND[o.handover] ?? o.handover}. <OrderFindLink orderId={o.order_id} label={`Order ${o.order_id.slice(0, 8)}`} />.</p>
      <p>Buyer: {endSentence(o.buyer_name ?? ADMIN_DELETED_ACCOUNT_LABEL)} Seller: {endSentence(o.seller_name ?? ADMIN_DELETED_ACCOUNT_LABEL)}</p>
      <p>
        {o.booked_for ? `Booked for ${orderWhen(o.booked_for)}. ` : ""}
        {o.total_cents != null ? `Paid ${formatPrice(o.total_cents)}. The money is held.` : "The money is held."}
      </p>
      {o.held_nudged_at && <p className="text-muted-foreground">Both sides last nudged {orderWhen(o.held_nudged_at)}.</p>}
      {o.porch_quiet_alerted_at && <p className="text-muted-foreground">Staff alerted {orderWhen(o.porch_quiet_alerted_at)}: no porch photo after 72 hours.</p>}
    </li>
  );
}

export function DeclutterWaitingOrdersCard({ includeTest = false }: { includeTest?: boolean }) {
  const q = useQuery({
    queryKey: ["declutter", "admin-waiting-orders", includeTest ? "with-test" : "real-only"],
    queryFn: () => fetchWaitingOrders(includeTest),
  });
  // Before the read is on the server the card stays hidden.
  if (q.data === null) return null;
  const linked = linkedOrder();
  return (
    <AdminCard title="Waiting orders" subtitle="Paid pickups more than a day past their time where nobody has tapped anything yet. The money is held until someone does. At 60 days each one becomes a problem for you to decide.">
      {q.isError ? (
        <p className="text-sm" role="alert">{declutterErrorMessage(q.error)}</p>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No orders waiting.</p>
      ) : (
        <ul className="space-y-3">
          {(q.data ?? []).map((o) => <WaitingRow key={o.order_id} o={o} linked={o.order_id === linked} />)}
        </ul>
      )}
    </AdminCard>
  );
}
