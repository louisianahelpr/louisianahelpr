/**
 * /shops/orders: the member's Shops orders as a buyer (Shops M1). Stripe's
 * success_url lands here with ?sent=1 (shop-checkout), which says the order
 * went to the shop and drops the flag. While the shop has not answered
 * ('held') the buyer can withdraw: the hold drops and nothing is charged.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useShopsFollowNotices } from "./useShopsFollowNotices";
import { useShopOrdersFollowNotices } from "@/lib/shops/useShopOrdersFollowNotices";
import { cancelOrderRequest, fetchMyOrders, type ShopOrder } from "@/lib/shops/orders";
import { orderMovedOn, shopsErrorMessage } from "@/lib/shops/errors";
import { ShopsNotice, ShopsPausedNotice, useShopsPaused } from "./shopsUi";
import { ShopOrderCard } from "./ShopOrderCard";
import { ShopTalkFromLink } from "./ShopTalk";
import { ShopHandoverActions } from "./ShopHandoverActions";
import { useOrderFromLink } from "./useOrderFromLink";
import { StatusBoxes, useStatusFilter } from "@/components/sections/StatusBoxes";
import { OrderGroup } from "./shopsUi";
import { BuyerCancelOrder, BuyerCancelPreorder } from "./ShopOrderCancel";
import { fetchMyCustomRequests } from "@/lib/shops/customRequests";
import ShopCustomRequestsList from "./ShopCustomRequestsList";
import ShopMyStrikes from "./ShopMyStrikes";
import { ensureLangLoaded, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import { clearSentShopCart } from "./shopCart";

/** The buyer's order groups under Shops > Orders (owner, 2026-10-19). */
const BUYER_GROUPS = ["waiting", "accepted", "done"] as const;
type BuyerGroup = (typeof BUYER_GROUPS)[number];
const BUYER_GROUP_LABEL: Record<BuyerGroup, MsgKey> = { waiting: "shb.ord.waiting", accepted: "shb.ord.accepted", done: "shb.ord.done" };
const BUYER_GROUP_TITLE: Record<BuyerGroup, MsgKey> = { waiting: "shb.ord.waitingTitle", accepted: "shb.ord.accepted", done: "shb.ord.done" };
function buyerGroup(o: Pick<ShopOrder, "status">): BuyerGroup {
  if (o.status === "held") return "waiting";
  // S012 (Shops audit 11-12): a handed-over order is final (picked up, closed_at set), so it is Done, not Accepted.
  if (o.status === "accepted") return "accepted";
  return "done";
}

/**
 * What Stripe's return to /shops/orders says (shop-checkout's success_url): an order sent for the shop to accept
 * (the card is only held), a preorder (charged in full now), a digital download, or a custom order's rest paid.
 * Launch pass 1: only sent=1 was read, so a download or a paid balance came back with no word at all, and a
 * preorder was told its card was only held. The words are dictionary keys (enShopsBrowse.ts shb.ord.*Toast), so a
 * Spanish-speaking buyer reads them in Spanish (polish 12-02; they were English literals).
 */
function checkoutReturnToast(params: URLSearchParams): { param: "sent" | "bought" | "paid"; words: MsgKey } | null {
  const sent = params.get("sent");
  if (sent === "1") return { param: "sent", words: "shb.ord.sentToast" };
  if (sent === "preorder") return { param: "sent", words: "shb.ord.preorderToast" };
  if (params.get("bought") === "1") return { param: "bought", words: "shb.ord.boughtToast" };
  if (params.get("paid") === "1") return { param: "paid", words: "shb.ord.paidToast" };
  return null;
}

/** SHO-198: an order made in the last 10 minutes is in the list (the one the buyer just paid for has arrived). */
function hasRecentOrder(rows: ShopOrder[] | undefined, now: number = Date.now()): boolean {
  return (rows ?? []).some((o) => now - Date.parse(o.created_at) < 10 * 60_000);
}

/** SHO-361: a just-paid download or preorder shows as accepted before stripe-webhook records the capture, and its
 * Download button needs captured_at. Until then the list keeps re-reading (still within SHO-198's 30 s). */
export function recentOrderStillFinishing(rows: ShopOrder[] | undefined, now: number = Date.now()): boolean {
  return (rows ?? []).some((o) => now - Date.parse(o.created_at) < 10 * 60_000 && o.status === "accepted"
    && !o.captured_at && (!!o.is_digital || !!o.preorder_item_id));
}

/**
 * The buyer's empty Orders (shops audit 11-10 F16: "Browse shops" is a button, as on Jobs and Declutter, not a
 * plain underlined link). The loading placeholder is this same card, hidden (Q2558).
 */
function NoOrdersYet() {
  const { t } = useLanguage();
  return (
    <ShopsNotice title={t("shb.ord.none")} empty>
      <p>{t("shb.ord.noneBody")}</p>
      {/* V-478 (audit 12-16): the only action is solid, as "Open a shop" is on the Shop tab. */}
      <Button asChild size="sm" className="btn-grad-primary mt-3 rounded-full">
        <Link to="/shops">{t("shb.ord.browse")}</Link>
      </Button>
    </ShopsNotice>
  );
}

/**
 * `embedded`: rendered inside the Shops section's Orders tab (no page frame of
 * its own), with the status boxes on top and the orders grouped. Standalone
 * (/shops/orders) it is unchanged.
 */
export default function ShopMyOrdersView({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  // SHO-267: the other side's tap shows here without a reload.
  useShopsFollowNotices(user?.id);
  // SHO-278: the other side's taps show without a reload (a new Shops notice re-reads the orders).
  useShopOrdersFollowNotices(user?.id);
  const qc = useQueryClient();
  const paused = useShopsPaused();
  const [params, setParams] = useSearchParams();
  const [withdrawing, setWithdrawing] = useState<ShopOrder | null>(null);
  // SHO-198 (12-03): Stripe sends the buyer back as soon as they pay, but the order only shows once the webhook marks
  // it held. For 30 s after that return the list re-reads every 2 s until an order from the last 10 minutes is in it,
  // and an empty list says the order is on its way instead of "No orders yet". After 30 s: it's taking longer.
  const [stripeWait, setStripeWait] = useState<"off" | "waiting" | "slow">("off");
  // Q2-02 review: only an order sent for the shop to accept (?sent=1) puts a hold on the card. A preorder or a
  // download is charged in full, so its wait never says "card hold" or "only charged if the shop accepts".
  const [waitIsHold, setWaitIsHold] = useState(true);
  const orders = useQuery({
    queryKey: ["shops", "my-orders", user?.id ?? null],
    queryFn: () => fetchMyOrders(user!.id),
    enabled: !!user?.id,
    refetchInterval: (q) => (stripeWait === "waiting" && (!hasRecentOrder(q.state.data) || recentOrderStillFinishing(q.state.data)) ? 2000 : false),
  });
  // SHO-347: the custom requests above the orders arrive with them, not after (same key as the list, one fetch).
  const requests = useQuery({
    queryKey: ["shops", "custom-requests"],
    queryFn: fetchMyCustomRequests,
    enabled: !!user?.id && !paused,
  });
  const requestsFirstRead = requests.isLoading && requests.errorUpdateCount === 0;
  // SHO-326: an ordered custom price only reads Ordered once the hold lands, so while waiting the requests re-read
  // with the orders (the buyer never sees "Order at this price" on a price they just paid for).
  useEffect(() => {
    if (stripeWait !== "waiting") return;
    void qc.invalidateQueries({ queryKey: ["shops", "custom-requests"] });
  }, [stripeWait, orders.dataUpdatedAt, qc]);
  useEffect(() => {
    if (stripeWait !== "waiting") return;
    const id = window.setTimeout(() => setStripeWait("slow"), 30_000);
    return () => window.clearTimeout(id);
  }, [stripeWait]);

  useEffect(() => {
    const said = checkoutReturnToast(params);
    if (!said) return;
    // SHO-212: the order just sent is not waiting on the shop's page next time.
    if (said.param === "sent") clearSentShopCart();
    // Stripe's return is a fresh page load: wait for the Spanish words if Spanish is on (resolves at once in English,
    // and falls back to English if they can't load), so the toast never fires in English ahead of them.
    // SHO-326: the bare toast renders (toast.success is silent app-wide), so the buyer reads it.
    void ensureLangLoaded().then(() => toast(t(said.words)));
    if (said.param !== "paid") {
      setWaitIsHold(said.words === "shb.ord.sentToast");
      setStripeWait("waiting");
    }
    const next = new URLSearchParams(params);
    next.delete(said.param);
    setParams(next, { replace: true });
  }, [params, setParams, t]);

  const [status, toggleStatus] = useStatusFilter(BUYER_GROUPS);
  // SHO-488: a notice's link opens its own order.
  useOrderFromLink({
    rows: orders.data,
    ready: !orders.isError && !orders.isLoading && !requestsFirstRead && !!user,
    settled: !orders.isFetching,
    groupOf: embedded ? buyerGroup : null,
  });
  const withdraw = useMutation({
    mutationFn: (id: string) => cancelOrderRequest(id),
    onSuccess: () => {
      toast.success(t("shb.ord.withdrawn"));
      setWithdrawing(null);
      void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      // SHO-247: the shop already answered (or the order dropped): close the dialog, tapping again only fails.
      if (orderMovedOn(err)) setWithdrawing(null);
      void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
    },
  });

  const renderOrder = (o: ShopOrder, uid: string) => (
    <ShopOrderCard key={o.id} order={o} side="buyer" heading={o.shops?.name ?? t("shb.ord.aShop")}>
      {o.status === "held" && (
        <Button type="button" size="sm" variant="outline" disabled={withdraw.isPending} onClick={() => setWithdrawing(o)}>
          {t("shb.ord.withdraw")}
        </Button>
      )}
      {(o.status === "accepted" || o.status === "handed_over") && (
        // SHO-290: "I got it" moves the order to Done; a status box that would hide it is cleared, so the review shows.
        <ShopHandoverActions order={o} side="buyer" userId={uid} onFinished={() => { if (status !== null && status !== buyerGroup({ status: "handed_over" })) toggleStatus(status); }} />
      )}
      {o.status === "accepted" && (o.preorder_item_id ? <BuyerCancelPreorder order={o} /> : <BuyerCancelOrder order={o} />)}
    </ShopOrderCard>
  );
  const Frame = embedded ? EmbeddedFrame : StandaloneFrame;
  // SSH-06: back from paying, the new order is not in the list yet. A buyer with older orders is told too, above them.
  const finishing = (
    <div data-testid="shop-orders-finishing">
      <ShopsNotice title={t(stripeWait === "waiting" ? "shb.ord.finishingTitle" : "shb.ord.slowTitle")}>
        <p>{t(stripeWait === "waiting" ? (waitIsHold ? "shb.ord.finishingBody" : "shb.ord.finishingPaidBody") : (waitIsHold ? "shb.ord.slowBody" : "shb.ord.slowPaidBody"))}</p>
      </ShopsNotice>
    </div>
  );
  const finishingAbove = stripeWait !== "off" && (orders.data ?? []).length > 0 && !hasRecentOrder(orders.data);

  return (
    <Frame>
      {/* Custom orders: the member's asks to shops (shown only when there are some). S2-017: on top, so a price
          waiting to be ordered is not buried under the orders or "No orders yet.". */}
      {/* SHO-004: "Shops is paused for now" while the switch is off and this member still has an open order. */}
      <ShopsPausedNotice />
      {/* SHO-418: a buyer's strikes (the strike notice links here); nothing shows without one. */}
      <ShopMyStrikes />
      {/* Custom requests need Shops on (shops_my_custom_requests refuses while it is off), so a paused list skips them. */}
      {finishingAbove ? finishing : null}
      {!paused && <ShopCustomRequestsList side="buyer" />}
      {orders.isError ? (
        <ErrorState variant="inline" title={t("shb.ord.loadFailed")} body={shopsErrorMessage(orders.error)} onRetry={() => void orders.refetch()} />
      ) : orders.isLoading || requestsFirstRead || !user ? (
        // Q2558: the placeholder is the "No orders yet." card itself, hidden under one bone, so it is exactly
        // that card's height at every width and theme (two 144px order bones once collapsed 202px into it;
        // a fixed 98px went stale with the card's words). A list of orders grows below.
        <div className="relative" role="status" aria-label={t("shb.ord.loading")}>
          <div className="invisible" aria-hidden>
            <NoOrdersYet />
          </div>
          <Skeleton className="absolute inset-0 rounded-2xl" />
        </div>
      ) : (orders.data ?? []).length === 0 && stripeWait !== "off" ? (
        finishing
      ) : (orders.data ?? []).length === 0 ? (
        <NoOrdersYet />
      ) : (
        embedded ? (
          <>
            <StatusBoxes
              boxes={BUYER_GROUPS.map((g) => ({ key: g, label: t(BUYER_GROUP_LABEL[g]), count: (orders.data ?? []).filter((o) => buyerGroup(o) === g).length, hot: g === "accepted" }))}
              value={status}
              onToggle={toggleStatus}
              // Every order falls in exactly one buyer group, so All is the whole list.
              allCount={(orders.data ?? []).length}
            />
            {BUYER_GROUPS.filter((g) => status === null || status === g).map((g) => {
              const rows = (orders.data ?? []).filter((o) => buyerGroup(o) === g);
              return (
                <OrderGroup key={g} title={t(BUYER_GROUP_TITLE[g])} count={rows.length} empty={t("shb.ord.nothingHere")}>
                  {rows.map((o) => renderOrder(o, user.id))}
                </OrderGroup>
              );
            })}
          </>
        ) : (
          <ul className="space-y-3">{(orders.data ?? []).map((o) => renderOrder(o, user.id))}</ul>
        )
      )}
      {/* Q1947: the chat an order card's Message opens (?talk=). */}
      <ShopTalkFromLink />
      <BrandConfirmDialog
        open={!!withdrawing}
        onOpenChange={(open) => { if (!open) setWithdrawing(null); }}
        title={t("shb.ord.withdrawQ")}
        description={t("shb.ord.withdrawBody")}
        primaryLabel={withdraw.isPending ? t("shb.ord.withdrawing") : t("shb.ord.withdraw")}
        primaryDisabled={withdraw.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (withdrawing) withdraw.mutate(withdrawing.id);
        }}
        secondaryLabel={t("shb.ord.keep")}
      />
    </Frame>
  );
}

function StandaloneFrame({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return <AppPage title={t("shb.ord.myOrders")} backTo="/shops">{children}</AppPage>;
}
function EmbeddedFrame({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4" data-testid="shops-orders-tab">{children}</div>;
}
