/**
 * DEC-570 (fix queue 12-03, Q1-05): Admin > Declutter "Find an order". Before this no admin screen could look up a
 * Declutter order, so "where's my refund?" or "where's my payout?" had no answer, and the shipping-claim forms asked for
 * a full order id no screen showed. Search by a member's name or email, an item title, or the start of the order id.
 * Each row says what was paid, refunded and paid out, any problem, both people (linked to People) and has Copy order
 * id. The Problems card's "Order 3f2a9c1d" opens this card filtered to that order (/admin?view=declutter&find=<id>).
 * Read only. Rows come from declutter_admin_orders (admin only, 20261207103238).
 * Guard: src/test/fixQueue1203/q1-05.orderLookup.test.tsx.
 */
import { useEffect, useState, type FormEvent } from "react";
import { FIND_ORDER_EVENT } from "./DeclutterOrderFindLink";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { searchDeclutterOrders, type AdminDeclutterOrder } from "@/lib/declutter/adminOrders";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { copyToClipboard } from "@/lib/nativeShare";
import { AdminCard } from "../AdminViewShell";
import { AdminUserSearchField } from "./AdminUserSearchField";
import { ManagerShare, ShipmentFacts, shippedStatusWords, useOrderExtras } from "./DeclutterShipmentFacts";
import type { AdminOrderExtras } from "@/lib/declutter/adminShipping";

const STATUS: Record<string, string> = {
  paid: "Paid, not handed over yet",
  handed_over: "Handed over",
  refunded: "Refunded",
  // FTUD-298: a checkout the buyer never paid for (replaced by a newer one, or timed out) says so, not "Closed".
  superseded: "Checkout not finished",
  expired: "Checkout not finished",
};
const UNFINISHED = new Set(["superseded", "expired"]);
/** FTUD-298: a payout opens in Stripe by its link, never as a raw "tr_..." id. */
function stripeTransferUrl(id: string): string {
  return `https://dashboard.stripe.com/connect/transfers/${encodeURIComponent(id)}`;
}
const HANDOVER: Record<string, string> = {
  porch: "Porch pickup", pickup_home: "Door pickup", meetup: "Meetup", ship: "Shipped",
  delivery: "Helpr delivery", seller_delivery: "Seller delivers",
};
const PAYOUT: Record<string, string> = {
  pending: "waiting to send", succeeded: "sent", failed: "failed, it tries again", nothing_due: "nothing due",
  held_for_review: "held for review", settled_by_hand: "settled by hand",
};
const REFUND: Record<string, string> = { pending: "on its way", succeeded: "sent", failed: "failed" };
const DECISION: Record<string, string> = { refund_buyer: "refund the buyer", pay_seller: "pay the seller", refund_part: "part refund" };

/** The order the admin was sent to (the Problems card's link), if any. */
function linkedFind(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("find") ?? "";
}

function Person({ label, id, name }: { label: string; id: string | null; name: string | null }) {
  const shown = name ?? ADMIN_DELETED_ACCOUNT_LABEL;
  return (
    <span>
      {label}:{" "}
      {id ? <a href={`/admin?view=people&user=${encodeURIComponent(id)}`} className="link-standard">{shown}</a> : shown}
    </span>
  );
}

function OrderRow({ o, x }: { o: AdminDeclutterOrder; x?: AdminOrderExtras }) {
  const copy = async () => {
    if (await copyToClipboard(o.order_id)) toast("Order id copied.");
    else toast.error("Couldn't copy. Select the id and copy it by hand.");
  };
  const unfinished = UNFINISHED.has(o.status);
  return (
    <li data-admin-order={o.order_id} className="space-y-1 rounded-lg border p-3 text-sm">
      <p className="font-semibold [overflow-wrap:anywhere]">{o.items}</p>
      <p className="text-muted-foreground">
        {shippedStatusWords(o.status, o.handover, x) ?? STATUS[o.status] ?? o.status}. {HANDOVER[o.handover] ?? o.handover}. {o.paid_at ? `Paid ${formatPrice(o.total_cents)} ${orderWhen(o.paid_at)}.` : `Total ${formatPrice(o.total_cents)}.`}
      </p>
      <p className="flex flex-wrap gap-x-3"><Person label="Buyer" id={o.buyer_id} name={o.buyer_name} /><Person label="Seller" id={o.seller_id} name={o.seller_name} /></p>
      {/* FTUD-63: the seller's manager and their share; FTUD-62: tracking and delivery proof on a shipped order. */}
      <ManagerShare x={x} />
      <ShipmentFacts handover={o.handover} x={x} />
      {unfinished && !o.refunded_cents && !o.payout_status ? (
        <p className="text-muted-foreground" data-admin-order-unfinished="">The buyer didn't pay, so there's nothing to refund or pay out.</p>
      ) : (
        <>
          <p>
            {o.refunded_cents
              ? `Refunded ${formatPrice(o.refunded_cents)}, ${REFUND[o.refund_status ?? ""] ?? o.refund_status}${o.refunded_at ? ` ${orderWhen(o.refunded_at)}` : ""}.`
              : "No refund."}
          </p>
          <p>
            {o.payout_status
              ? `Payout ${o.payout_cents != null ? `${formatPrice(o.payout_cents)} ` : ""}${PAYOUT[o.payout_status] ?? o.payout_status}${o.payout_sent_at ? ` ${orderWhen(o.payout_sent_at)}` : ""}.`
              : "No payout yet."}
            {o.payout_transfer_id ? (
              <>
                {" "}<a href={stripeTransferUrl(o.payout_transfer_id)} target="_blank" rel="noreferrer" className="link-standard" data-admin-order-payout-link="">Open the payout in Stripe</a>
              </>
            ) : null}
            {o.payout_status === "held_for_review" ? (
              <>
                {" "}<a href="/admin?view=payouts" className="link-standard" data-admin-order-held-link="">See it in Payout batches</a>
              </>
            ) : null}
          </p>
        </>
      )}
      {o.problem_status && (
        <p>{o.problem_status === "open" ? "A problem is open." : `A problem was decided: ${DECISION[o.problem_decision ?? ""] ?? o.problem_decision}.`}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <code className="break-all text-ds-11 text-muted-foreground">{o.order_id}</code>
        <Button size="sm" variant="outline" onClick={() => void copy()}>Copy order id</Button>
      </div>
    </li>
  );
}

export function DeclutterOrderLookupCard({ includeTest = false }: { includeTest?: boolean }) {
  const [text, setText] = useState(linkedFind);
  const [query, setQuery] = useState(() => linkedFind().trim());
  const q = useQuery({
    queryKey: ["declutter", "admin-orders", query, includeTest ? "with-test" : "real-only"],
    queryFn: () => searchDeclutterOrders(query, includeTest),
    enabled: query.length >= 2,
  });
  const extras = useOrderExtras((q.data ?? []).map((o) => o.order_id));
  // FTUD-214: an order link elsewhere on the page fills this in, with no reload.
  useEffect(() => {
    const take = (e: Event) => {
      const id = String((e as CustomEvent<string>).detail ?? "").trim();
      if (!id) return;
      setText(id);
      setQuery(id);
    };
    window.addEventListener(FIND_ORDER_EVENT, take);
    return () => window.removeEventListener(FIND_ORDER_EVENT, take);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setQuery(text.trim());
  };
  // Before the read is on the server the card stays hidden.
  if (q.data === null) return null;
  return (
    <AdminCard title="Find an order" subtitle="Search by the buyer's or seller's name or email, an item, or the start of the order id. Each order says what was paid, refunded and paid out.">
      <form onSubmit={submit} className="flex gap-2" role="search">
        {/* The shared admin search box, with the "Clear search" ✕ every search field has (Q913; searchFieldsAllChecked).
            Enter submits the form, so onEnter has nothing more to do. */}
        <AdminUserSearchField value={text} onChange={setText} onEnter={() => undefined} label="Search Declutter orders" placeholder="Name, email, item or order id" />
        <Button type="submit" variant="outline" disabled={text.trim().length < 2}>Search</Button>
      </form>
      {query.length < 2 ? null : q.isError ? (
        <p className="text-sm" role="alert">{declutterErrorMessage(q.error)}</p>
      ) : q.isLoading ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No orders match that.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {(q.data ?? []).map((o) => <OrderRow key={o.order_id} o={o} x={extras.data?.[o.order_id]} />)}
        </ul>
      )}
    </AdminCard>
  );
}
