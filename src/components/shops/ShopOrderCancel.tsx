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
import { confirmConsequential } from "@/lib/toastPolicy";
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
  refundUntilPhrase,
  reportNoShow,
  shopCancelOrder,
  type CancelQuote,
  type ShopOrder,
} from "@/lib/shops/orders";
import { loadHandover } from "@/lib/shops/handoverBatch";
import { isServiceOrder } from "@/lib/shops/handoverWords";
import { cancelPreorder, preorderCancelText } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopOrders";

const REASON_MAX = 200;

/** Today in Louisiana (ready dates are local dates). */
function louisianaToday(now: number = Date.now()): string {
  return new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** The buyer's words for what a cancel does now (SHO-511: in the member's language). */
function cancelQuoteText(q: CancelQuote, order?: Pick<ShopOrder, "fulfillment">): string {
  if (q.unavailable) return tr("sho.cx.unavailable");
  if (!q.can_cancel) return tr("sho.cx.cannot");
  // SHO-304 (deep audit 12-03): the quote's free_until says until when, so the dialog names it.
  const until = q.free && q.free_until ? Date.parse(q.free_until) : Number.NaN;
  if (q.free && Number.isFinite(until)) {
    const refund = q.refund_cents ?? 0;
    const paid = q.paid_cents ?? 0;
    return paid > refund
      ? tr("sho.cx.freeLessUntil", { until: refundUntilPhrase(until), paid: formatCents(paid), refund: formatCents(refund) })
      : tr("sho.cx.freeUntil", { until: refundUntilPhrase(until), refund: formatCents(refund) });
  }
  if (q.free) {
    // Builder 1 lane (11-12): shops_order_cancel_quote's refund_cents is shop_refund_amounts' NET refund (after the card
    // cost and its tax), exactly what shop_write_refund writes, so the screen says that exact amount and no cost words.
    // S2-033 (Shops audit 2): never "free" next to a smaller refund. Both numbers show, and the gap is named.
    const refund = q.refund_cents ?? 0;
    const paid = q.paid_cents ?? 0;
    return paid > refund
      ? tr("sho.cx.freeLess", { paid: formatCents(paid), refund: formatCents(refund) })
      : tr("sho.cx.free", { refund: formatCents(refund) });
  }
  // A late cancel of a Helpr delivery no Helpr has picked up yet gives the delivery back (refund_cents > 0).
  if ((q.refund_cents ?? 0) > 0) {
    return tr("sho.cx.lateDelivery", { refund: formatCents(q.refund_cents ?? 0) });
  }
  // SHO-321 (deep audit 12-03, owner rule "go with the recommendation", option b): a shop that delivers keeps its
  // delivery fee on a late cancel (shop_order_shop_cents), so the buyer reads that before tapping. No money changes.
  if (order?.fulfillment === "shop_delivers") return tr("sho.cx.lateShopDelivers");
  return tr("sho.cx.late");
}

/** Area 07 M14: an accepted, non-preorder order whose cancel-for-a-refund time has passed (orderCancelLine's own answer). */
export function refundTimeOver(order: ShopOrder, now: Date = new Date(), readyAt?: string | null): boolean {
  if (order.status !== "accepted" || order.preorder_item_id) return false;
  // SHO-308: the shop's early ready tap can end the window before the date does.
  const line = orderCancelLine(order, now, readyAt);
  return line !== null && line !== `${cancelPolicyText(order.cancel_policy, order.ready_tap_cancel).label}.`;
}

function useOpenOrder(order: ShopOrder): { cancellable: boolean; markedReady: boolean; readyAt: string | null; loading: boolean } {
  const open = order.status === "accepted" && !!order.captured_at && !order.handed_over_at;
  const handover = useQuery({
    queryKey: ["shops", "handover", order.id],
    queryFn: () => loadHandover(order.id),
    enabled: open,
  });
  // SHO-260 (12-03): once the shop tapped "Handed over", neither side cancels and the shop can't call it a no-show
  // (the server refuses too: already_marked_handed_over). A problem report is the way from there.
  return {
    cancellable: open && !handover.data?.problem_at && !handover.data?.shop_confirmed_at && !handover.isLoading,
    markedReady: !!handover.data?.ready_at,
    readyAt: handover.data?.ready_at ?? null,
    // SHO-319: while the handover read is out, the control holds its place (disabled) instead of popping in later.
    loading: open && handover.isLoading,
  };
}

export function BuyerCancelOrder({ order }: { order: ShopOrder }) {
  const qc = useQueryClient();
  useLanguage();
  const [asking, setAsking] = useState(false);
  const [changed, setChanged] = useState(false);
  const { cancellable, readyAt, loading } = useOpenOrder(order);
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
    onSuccess: ({ refundCents, refund }, expect) => {
      // SHO-309: a late cancel of a Helpr delivery still gives the delivery back (the trigger writes it, the cron
      // sends it), so the answer's 0 is not "nothing": the quote the buyer just read holds the delivery amount.
      const deliveryBack = expect === "late" && refundCents === 0 ? (quote.data?.refund_cents ?? 0) : 0;
      // SHO-316: money leaves for the buyer's card, which nothing on screen shows, so the toast renders
      // (confirmConsequential; toast.success is suppressed app-wide by toastPolicy).
      // SHO-320: a refund that could not go out at once (held for our team, or Stripe retrying) never reads as sent.
      if (refundCents > 0 && refund === "pending") confirmConsequential(tr("sho.cx.donePending", { amount: formatCents(refundCents) }));
      else if (refundCents > 0) confirmConsequential(tr("sho.cx.doneBack", { amount: formatCents(refundCents) }));
      else if (deliveryBack > 0) confirmConsequential(tr("sho.cx.doneDeliveryBack", { amount: formatCents(deliveryBack) }));
      else confirmConsequential(tr("sho.cx.doneNone"));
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
  if (loading) {
    return <Button type="button" size="sm" variant="outline" disabled data-testid="shop-buyer-cancel">{tr("sho.cx.button")}</Button>;
  }
  if (!cancellable) return null;
  const q = quote.data;
  // Area 07 M14 (design audit 11-18): once the refund time is over the card still showed a plain "Cancel order",
  // a trap. orderCancelLine says the policy itself only while the refund window is open; any other line means it
  // closed, so the button names the consequence (the dialog's quote still says the exact amounts).
  const refundOver = refundTimeOver(order, new Date(), readyAt);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => { setChanged(false); setAsking(true); }} data-testid="shop-buyer-cancel">
        {refundOver ? tr("sho.cx.buttonOver") : tr("sho.cx.button")}
      </Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!o) setAsking(false); }}
        title={tr("sho.cx.title")}
        description={quote.isLoading || !q ? (quote.isError ? shopsErrorMessage(quote.error) : tr("sho.cx.checking")) : cancelQuoteText(q, order)}
        primaryLabel={cancel.isPending ? tr("sho.cx.cancelling") : q?.can_cancel && !q.free && !(q.refund_cents ?? 0) ? tr("sho.cx.noRefund") : tr("sho.cx.button")}
        primaryTone="sienna"
        primaryDisabled={cancel.isPending || !q?.can_cancel || quote.isFetching}
        onPrimary={(e) => {
          e.preventDefault();
          if (q?.can_cancel) cancel.mutate(q.free ? "free" : "late");
        }}
        secondaryLabel={tr("sho.cx.keepMine")}
      >
        {/* SHO-316 (deep audit 12-03): the two numbers the buyer decides on, large, with their height kept while the
            quote loads, and a failed quote can be tried again. */}
        {q?.can_cancel ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-ds-15 font-semibold tabular-nums" data-testid="shop-cancel-summary">
            <dt>{tr("sho.cx.youPaid")}</dt><dd className="text-right">{formatCents(q.paid_cents ?? 0)}</dd>
            <dt>{tr("sho.cx.youGetBack")}</dt><dd className="text-right">{formatCents(q.free || (q.refund_cents ?? 0) > 0 ? (q.refund_cents ?? 0) : 0)}</dd>
          </dl>
        ) : quote.isError ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void quote.refetch()} data-testid="shop-cancel-quote-retry">
            {tr("sho.cx.tryAgain")}
          </Button>
        ) : quote.isLoading ? (
          <div className="space-y-1" aria-hidden data-testid="shop-cancel-summary-loading">
            <div className="h-5 animate-pulse rounded bg-muted" />
            <div className="h-5 animate-pulse rounded bg-muted" />
          </div>
        ) : null}
        {changed && (
          <p className="text-ds-13 font-semibold" role="alert" data-testid="shop-cancel-terms-changed">
            {tr("sho.cx.changed")}
          </p>
        )}
      </BrandConfirmDialog>
    </>
  );
}

/**
 * Preorders (20261108184654): the buyer cancels a paid preorder until the shop marks it ready (shop-checkout
 * 'preorder_cancel', which runs shops_cancel_preorder and sends the refund). SHO-313: since S2-019 (20261112220952)
 * every buyer preorder cancel is a full refund (a claimed setup fee too); the card fee is charged to the shop as fee
 * debt, never kept from the buyer. preorderCancelText says so.
 */
export function BuyerCancelPreorder({ order }: { order: ShopOrder }) {
  const qc = useQueryClient();
  useLanguage();
  const [asking, setAsking] = useState(false);
  const { cancellable, markedReady } = useOpenOrder(order);
  const cancel = useMutation({
    mutationFn: () => cancelPreorder(order.id),
    onSuccess: ({ refundCents }) => {
      confirmConsequential(refundCents != null ? tr("sho.cx.preDoneBack", { amount: formatCents(refundCents) }) : tr("sho.cx.preDone"));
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
      <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>{tr("sho.cx.preButton")}</Button>
      <BrandConfirmDialog
        open={asking}
        onOpenChange={(o) => { if (!o) setAsking(false); }}
        title={tr("sho.cx.preTitle")}
        description={preorderCancelText(order, louisianaToday())}
        primaryLabel={cancel.isPending ? tr("sho.cx.cancelling") : tr("sho.cx.preButton")}
        primaryTone="sienna"
        primaryDisabled={cancel.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          cancel.mutate();
        }}
        secondaryLabel={tr("sho.cx.keep")}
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
  const { cancellable, markedReady, loading } = useOpenOrder(order);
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
      // The buyer's refund (or the shop's pay) moves where this screen can't show it.
      confirmConsequential(what === "cancel" ? t("sho.cx.shopDone") : t("sho.cx.noShowDone"));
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
  if (loading) {
    return (
      <div className="flex flex-wrap gap-2" data-testid="shop-cancel-actions">
        <InlineTextButton className="text-ds-13 underline" disabled data-testid="shop-seller-cancel">{t("sho.cx.button")}</InlineTextButton>
      </div>
    );
  }
  if (!cancellable) return null;
  // SHO-196: work at the buyer's place is the shop's visit, so a no-show is nobody being home, not a buyer who didn't come.
  const atHome = order.shop_order_lines.some((l) => !!l.at_buyer);
  // Only an order the shop marked ready can be a no-show (the server says not_ready otherwise), or a service.
  // S004 (Shops audit 11-12): never on a Helpr-delivered order, unless it fell back to pickup (no Helpr took it).
  // S049 (Shops audit 11-12): a service has no ready tap, so its no-show needs only the day to be over (server agrees).
  const helprDelivers = order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at;
  const noShowOpen = order.handover_mode === "in_person" && !helprDelivers && (markedReady || isServiceOrder(order)) && louisianaToday() > order.ready_date;
  // SHO-305 (deep audit 12-03): on the ready day itself the only exit was "Cancel order" (a full refund and a strike
  // for the shop), so the shop is told the no-show comes tomorrow, or that it must mark the order ready first.
  const readyDay = order.handover_mode === "in_person" && !helprDelivers && !noShowOpen && louisianaToday() >= order.ready_date.slice(0, 10);
  const readyDayHint = readyDay ? (markedReady || isServiceOrder(order) ? t("sho.cx.readyDayHint") : t("sho.cx.readyDayHintNotReady")) : null;
  // SHO-317: a shop that drove to the buyer reports a missed delivery, not a missed pickup.
  const shopDrove = order.fulfillment === "shop_delivers" && !atHome && !isServiceOrder(order);
  return (
    <div className="flex flex-wrap gap-2" data-testid="shop-cancel-actions">
      {readyDayHint && <p className="w-full text-ds-13 text-muted-foreground" data-testid="shop-no-show-hint">{readyDayHint}</p>}
      {noShowOpen && (
        <Button type="button" size="sm" variant="outline" disabled={act.isPending} onClick={() => setAsking("no_show")}>
          {atHome ? t("sho.noShow.homeButton") : shopDrove ? t("sho.cx.noShowDeliverButton") : t("sho.cx.noShowButton")}
        </Button>
      )}
      {/* Area 07 M1 (design audit 11-18): the shop's cancel is a text link, so the stage's one primary leads. */}
      <InlineTextButton className="text-ds-13 underline" disabled={act.isPending} onClick={() => { setReason(""); setRefusal(null); setAsking("cancel"); }} data-testid="shop-seller-cancel">
        {t("sho.cx.button")}
      </InlineTextButton>
      <BrandConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(o) => { if (!o) { setAsking(null); setRefusal(null); } }}
        title={t("sho.cx.shopTitle")}
        description={t("sho.cx.shopBody")}
        primaryLabel={act.isPending ? t("sho.cx.cancelling") : t("sho.cx.shopPrimary")}
        primaryTone="sienna"
        primaryDisabled={act.isPending || reason.length > REASON_MAX}
        onPrimary={(e) => {
          e.preventDefault();
          act.mutate("cancel");
        }}
        secondaryLabel={t("sho.cx.keepOrder")}
      >
        <div className="space-y-1">
          <Label htmlFor={reasonId}>{t("sho.cx.reasonLabel")}</Label>
          <Textarea id={reasonId} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder={t("sho.cx.reasonPh")} aria-describedby={`${reasonId}-help`} />
          <p id={`${reasonId}-help`} className="text-ds-12 text-muted-foreground">{t("sho.cancel.reasonHelp")}</p>
          {readyDay && <p className="text-ds-13" data-testid="shop-cancel-no-show-note">{t("sho.cx.shopNoShowNote")}</p>}
          {refusal && <p role="alert" className="text-ds-13 font-semibold" data-testid="shop-cancel-refusal">{refusal}</p>}
        </div>
      </BrandConfirmDialog>
      <BrandConfirmDialog
        open={asking === "no_show"}
        onOpenChange={(o) => { if (!o) setAsking(null); }}
        title={atHome ? t("sho.noShow.homeTitle") : shopDrove ? t("sho.cx.noShowDeliverTitle") : t("sho.cx.noShowTitle")}
        description={atHome ? t("sho.noShow.homeBody") : shopDrove ? t("sho.cx.noShowDeliverBody") : t(isServiceOrder(order) ? "sho.cx.noShowBodyService" : "sho.cx.noShowBody")}
        primaryLabel={act.isPending ? t("sho.cx.saving") : t("sho.cx.report")}
        primaryDisabled={act.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          act.mutate("no_show");
        }}
        secondaryLabel={t("sho.cx.notNow")}
      />
    </div>
  );
}
