/**
 * Cancelling an ACCEPTED, charged Shops order (Shops M3, migration
 * 20261019071055_shops_refunds_cancels_strikes; spec O2, O3, L42).
 *
 *   Buyer: "Cancel order". The dialog reads shops_order_cancel_quote first and
 *          says plainly what happens: inside the shop's free-cancel time the
 *          price comes back less the card-processing cost (and the sales tax
 *          on it); after it, nothing comes back and the shop is paid. The tap
 *          sends what the dialog showed ('free' / 'late'); if the window moved
 *          in between, the server refuses (cancel_terms_changed) and the dialog
 *          shows the new answer instead of charging the buyer for a stale one.
 *   Shop:  "Cancel order" (the buyer gets everything back, the card fee comes
 *          out of the shop's payout, a Shops strike), and "Buyer didn't show"
 *          on an in-person order the shop marked ready, once its ready date is
 *          over (O3: a late cancel, the shop is paid, the buyer gets a strike;
 *          the server refuses an order never marked ready: not_ready).
 *
 * Hidden while a problem report is open (Louisiana Helpr decides those) and
 * before the card is charged.
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import {
  buyerCancelOrder,
  cancelPolicyText,
  fetchCancelQuote,
  formatCents,
  orderCancelLine,
  reportNoShow,
  shopCancelOrder,
  type CancelQuote,
  type ShopOrder,
} from "@/lib/shops/orders";
import { fetchHandovers } from "@/lib/shops/handover";
import { isServiceOrder } from "@/lib/shops/handoverWords";
import { cancelPreorder, preorderCancelText } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

const REASON_MAX = 200;

/** Today in Louisiana (ready dates are local dates). */
function louisianaToday(now: number = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** The buyer's words for what a cancel does now. */
function cancelQuoteText(q: CancelQuote): string {
  if (q.unavailable) return "Cancelling a paid order isn't available yet. Please try again in a few minutes.";
  if (!q.can_cancel) return "This order can't be cancelled any more.";
  if (q.free) {
    // Builder 1 lane (11-12): shops_order_cancel_quote's refund_cents is shop_refund_amounts' NET refund (after the card
    // cost and its tax), exactly what shop_write_refund writes, so the screen says that exact amount and no cost words.
    // S2-033 (Shops audit 2): never "free" next to a smaller refund. Both numbers show, and the gap is named.
    const refund = q.refund_cents ?? 0;
    const paid = q.paid_cents ?? 0;
    return paid > refund
      ? `You can still cancel for a refund. You paid ${formatCents(paid)} and get ${formatCents(refund)} back (a small card processing cost isn't refunded). The shop is told not to make it.`
      : `You can still cancel for a refund. You get ${formatCents(refund)} back. The shop is told not to make it.`;
  }
  // A late cancel of a Helpr delivery no Helpr has picked up yet gives the delivery back (refund_cents > 0).
  if ((q.refund_cents ?? 0) > 0) {
    return `The time to cancel for a refund is over. If you cancel now, you get ${formatCents(q.refund_cents ?? 0)} back for the delivery and the shop is paid for the order.`;
  }
  return "The time to cancel for a refund is over. If you cancel now, nothing is refunded and the shop is paid.";
}

/** Area 07 M14: an accepted, non-preorder order whose cancel-for-a-refund time has passed (orderCancelLine's own answer). */
export function refundTimeOver(order: ShopOrder, now: Date = new Date()): boolean {
  if (order.status !== "accepted" || order.preorder_item_id) return false;
  const line = orderCancelLine(order, now);
  return line !== null && line !== `${cancelPolicyText(order.cancel_policy, order.ready_tap_cancel).label}.`;
}

function useOpenOrder(order: ShopOrder): { cancellable: boolean; markedReady: boolean } {
  const open = order.status === "accepted" && !!order.captured_at && !order.handed_over_at;
  const handover = useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: async () => (await fetchHandovers([order.id])).get(order.id) ?? null,
    enabled: open,
  });
  // SHO-260 (12-03): once the shop tapped "Handed over", neither side cancels and the shop can't call it a no-show
  // (the server refuses too: already_marked_handed_over). A problem report is the way from there.
  return {
    cancellable: open && !handover.data?.problem_at && !handover.data?.shop_confirmed_at && !handover.isLoading,
    markedReady: !!handover.data?.ready_at,
  };
}

export function BuyerCancelOrder({ order }: { order: ShopOrder }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [changed, setChanged] = useState(false);
  const { cancellable } = useOpenOrder(order);
  const quote = useQuery({
    queryKey: ["shops", "cancel-quote", order.id],
    queryFn: () => fetchCancelQuote(order.id),
    enabled: asking,
    staleTime: 0,
  });
  const done = () => {
    setAsking(false);
    setChanged(false);
    void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
  };
  const cancel = useMutation({
    mutationFn: (expect: "free" | "late") => buyerCancelOrder(order.id, expect),
    onSuccess: ({ refundCents }) => {
      toast.success(refundCents > 0
        ? `Order cancelled. ${formatCents(refundCents)} is on its way back to your card.`
        : "Order cancelled. Nothing is refunded; the shop is paid.");
      done();
    },
    onError: (err) => {
      if (err instanceof Error && err.message === "cancel_terms_changed") {
        // The window moved since the dialog opened: show the new answer, cancel nothing.
        setChanged(true);
        void quote.refetch();
        return;
      }
      toast.error(shopsErrorMessage(err));
      done();
    },
  });
  if (!cancellable) return null;
  const q = quote.data;
  // Area 07 M14 (design audit 11-18): once the refund time is over the card still showed a plain "Cancel order",
  // a trap. orderCancelLine says the policy itself only while the refund window is open; any other line means it
  // closed, so the button names the consequence (the dialog's quote still says the exact amounts).
  const refundOver = refundTimeOver(order);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => { setChanged(false); setAsking(true); }} data-testid="shop-buyer-cancel">
        {refundOver ? "Cancel order (refund time over)" : "Cancel order"}
      </Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!o) setAsking(false); }}
        title="Cancel this order?"
        description={quote.isLoading || !q ? (quote.isError ? shopsErrorMessage(quote.error) : "Checking the shop's cancel terms…") : cancelQuoteText(q)}
        primaryLabel={cancel.isPending ? "Cancelling…" : q?.can_cancel && !q.free && !(q.refund_cents ?? 0) ? "Cancel without a refund" : "Cancel order"}
        primaryTone="sienna"
        primaryDisabled={cancel.isPending || !q?.can_cancel || quote.isFetching}
        onPrimary={(e) => {
          e.preventDefault();
          if (q?.can_cancel) cancel.mutate(q.free ? "free" : "late");
        }}
        secondaryLabel="Keep it"
      >
        {changed && (
          <p className="text-ds-13 font-semibold" role="alert" data-testid="shop-cancel-terms-changed">
            The cancel terms for this order changed while you were looking. Here's what happens now.
          </p>
        )}
      </BrandConfirmDialog>
    </>
  );
}

/**
 * Preorders (20261108184654): the buyer cancels a paid preorder until the shop marks it ready (shop-checkout
 * 'preorder_cancel', which runs shops_cancel_preorder and sends the refund). The dialog says what comes back: after a
 * pushed date or past the late time, everything; otherwise what they paid less the card-processing cost and its tax.
 */
export function BuyerCancelPreorder({ order }: { order: ShopOrder }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const { cancellable, markedReady } = useOpenOrder(order);
  const cancel = useMutation({
    mutationFn: () => cancelPreorder(order.id),
    onSuccess: ({ refundCents }) => {
      toast(refundCents != null
        ? `Preorder cancelled. ${formatCents(refundCents)} is on its way back to your card.`
        : "Preorder cancelled. Your refund is on its way back to your card.");
      setAsking(false);
      void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      setAsking(false);
      void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
    },
  });
  if (!cancellable || markedReady) return null;
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>Cancel preorder</Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!o) setAsking(false); }}
        title="Cancel this preorder?"
        description={preorderCancelText(order, louisianaToday())}
        primaryLabel={cancel.isPending ? "Cancelling…" : "Cancel preorder"}
        primaryTone="sienna"
        primaryDisabled={cancel.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          cancel.mutate();
        }}
        secondaryLabel="Keep it"
      />
    </>
  );
}

export function ShopCancelOrder({ order }: { order: ShopOrder }) {
  const qc = useQueryClient();
  const reasonId = useId();
  const [asking, setAsking] = useState<"cancel" | "no_show" | null>(null);
  const [reason, setReason] = useState("");
  // SHO-296 (12-03): a refused cancel (a phone number in the reason) stays in the dialog with the reason kept.
  const [refusal, setRefusal] = useState<string | null>(null);
  const { t } = useLanguage();
  const { cancellable, markedReady } = useOpenOrder(order);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["shops", "shop-orders"] });
    void qc.invalidateQueries({ queryKey: ["shops", "payouts"] });
  };
  const done = () => {
    setAsking(null);
    setReason("");
    setRefusal(null);
    refresh();
  };
  const act = useMutation({
    mutationFn: (what: "cancel" | "no_show") => (what === "cancel" ? shopCancelOrder(order.id, reason) : reportNoShow(order.id)),
    onSuccess: (_v, what) => {
      toast.success(what === "cancel" ? "Order cancelled. The buyer is refunded in full." : "No-show recorded. You are paid for the order.");
      done();
    },
    onError: (err, what) => {
      // SHO-296: the cancel dialog stays open and keeps the typed reason; the words show inside it. Only a
      // success closes it. A no-show refusal still closes with a toast (it has nothing typed to lose).
      if (what === "cancel") {
        setRefusal(shopsErrorMessage(err));
        refresh();
        return;
      }
      toast.error(shopsErrorMessage(err));
      done();
    },
  });
  if (!cancellable) return null;
  // SHO-196: work at the buyer's place is the shop's visit, so a no-show is nobody being home, not a buyer who didn't come.
  const atHome = order.shop_order_lines.some((l) => !!l.at_buyer);
  // Only an order the shop marked ready can be a no-show (the server says not_ready otherwise), or a service.
  // S004 (Shops audit 11-12): never on a Helpr-delivered order, unless it fell back to pickup (no Helpr took it).
  // S049 (Shops audit 11-12): a service has no ready tap, so its no-show needs only the day to be over (server agrees).
  const helprDelivers = order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at;
  const noShowOpen = order.handover_mode === "in_person" && !helprDelivers && (markedReady || isServiceOrder(order)) && louisianaToday() > order.ready_date;
  return (
    <div className="flex flex-wrap gap-2" data-testid="shop-cancel-actions">
      {noShowOpen && (
        <Button type="button" size="sm" variant="outline" disabled={act.isPending} onClick={() => setAsking("no_show")}>
          {atHome ? t("sho.noShow.homeButton") : "Buyer didn't show"}
        </Button>
      )}
      {/* Area 07 M1 (design audit 11-18): the shop's cancel is a text link, so the stage's one primary leads. */}
      <InlineTextButton className="text-ds-13 underline" disabled={act.isPending} onClick={() => { setReason(""); setRefusal(null); setAsking("cancel"); }} data-testid="shop-seller-cancel">
        Cancel order
      </InlineTextButton>
      <BrandConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(o) => { if (!o) { setAsking(null); setRefusal(null); } }}
        title="Cancel this accepted order?"
        description="The buyer gets everything back. The card processing cost comes out of your next payout, and it counts as a Shops strike (3 strikes pause Shops for you)."
        primaryLabel={act.isPending ? "Cancelling…" : "Cancel and refund"}
        primaryTone="sienna"
        primaryDisabled={act.isPending || reason.length > REASON_MAX}
        onPrimary={(e) => {
          e.preventDefault();
          act.mutate("cancel");
        }}
        secondaryLabel="Keep the order"
      >
        <div className="space-y-1">
          <Label htmlFor={reasonId}>Tell the buyer why (optional)</Label>
          <Textarea id={reasonId} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="Our oven broke" aria-describedby={`${reasonId}-help`} />
          <p id={`${reasonId}-help`} className="text-ds-12 text-muted-foreground">{t("sho.cancel.reasonHelp")}</p>
          {refusal && <p role="alert" className="text-ds-13 font-semibold" data-testid="shop-cancel-refusal">{refusal}</p>}
        </div>
      </BrandConfirmDialog>
      <BrandConfirmDialog
        open={asking === "no_show"}
        onOpenChange={(o) => { if (!o) setAsking(null); }}
        title={atHome ? t("sho.noShow.homeTitle") : "The buyer didn't come?"}
        description={atHome ? t("sho.noShow.homeBody") : `${isServiceOrder(order) ? "A missed appointment" : "A missed pickup"} counts as a late cancel: you are paid for the order, and the buyer gets a Shops strike. Only report this if they really didn't come.`}
        primaryLabel={act.isPending ? "Saving…" : "Report a no-show"}
        primaryDisabled={act.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          act.mutate("no_show");
        }}
        secondaryLabel="Not now"
      />
    </div>
  );
}
