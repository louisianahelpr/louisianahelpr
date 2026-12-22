/**
 * The shop owner's dashboard: the Shops section's Shop tab (SHO-250: /shops/dashboard forwards there), M1 skeleton (SH7). Orders
 * waiting for an answer with the time left to answer (the card hold drops
 * after 24 hours), Accept (the buyer's card is charged) and Decline with a
 * reason (the hold drops, nothing is charged), the rest of the shop's orders,
 * and the cancel rule buyers read before paying (O2 presets). Later slices
 * add items and stats. M2 (20261018211820) adds the handover on each accepted
 * order (ShopHandoverActions), the payout line on handed-over ones and the
 * handover choice (ShopHandoverModePicker). No visual pass yet.
 */
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Settings } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useShopsFollowNotices } from "./useShopsFollowNotices";
import { useShopOrdersFollowNotices } from "@/lib/shops/useShopOrdersFollowNotices";
import { useSellerSetupFeeDue } from "@/hooks/useSellerSetupFeeDue";
import { usePayoutSetupBlock } from "@/hooks/usePayoutSetupPaused";
import { formatPriceExact } from "@/lib/format";
import { fetchMyShopId, fetchOwnShopIdWhilePaused } from "@/lib/shops/api";
import { fetchMyShopStrikes, SHOP_STRIKE_LIMIT } from "@/lib/shops/strikes";
import { queryKeys } from "@/lib/queryKeys";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";
import type { PayoutAccountStatus } from "@/lib/payoutSetupQueries";
import { fetchMyCustomRequests } from "@/lib/shops/customRequests";
import {
  acceptOrder,
  declineOrder,
  fetchShopOrders,
  fetchShopOrderBuyerNames,
  shopDashboardOrdersKey,
  formatCents,
  timeLeftText,
  answerByLine,
  byAnswerDeadline,
  byReadyDate,
  type ShopOrder,
} from "@/lib/shops/orders";
import { orderMovedOn, shopAcceptErrorMessage, shopsErrorMessage } from "@/lib/shops/errors";
import { parseLocalDate } from "@/lib/dateUtils";
import { ShopsNotice, ShopsPausedNotice, useShopsPaused } from "./shopsUi";
import { readyDateText, ShopOrderCard } from "./ShopOrderCard";
import { ShopTalkFromLink, ShopTalksDashRow } from "./ShopTalk";
import CancelPolicyPicker from "./ShopCancelPolicyPicker";
import ShopPayoutRow, { useShopPayoutRowSettled } from "./ShopPayoutRow";
import ShopMyStrikes from "./ShopMyStrikes";
import HandoverModePicker from "./ShopHandoverModePicker";
import ShopDeliveryPicker from "./ShopDeliveryPicker";
import CustomOrdersPicker from "./ShopCustomOrdersPicker";
import ShopHomeKitchenCard from "./ShopHomeKitchenCard";
import ShopCustomRequestsList from "./ShopCustomRequestsList";
import { ShopHandoverActions } from "./ShopHandoverActions";
import { fetchHandoverMode, shopPayoutLineShows, type HandoverMode } from "@/lib/shops/handover";
import { fetchDeliveryOffer, type DeliveryOffer } from "@/lib/shops/delivery";
import { prefetchShopSettings } from "@/lib/shops/shopSettings";
import { useShopPayoutsByOrder } from "./useShopPayouts";
import { useOrderFromLink } from "./useOrderFromLink";
import { StatusBoxes, useStatusFilter } from "@/components/sections/StatusBoxes";
import ShopDashboardProducts from "./ShopDashboardProducts";
import { ShopSectionHead } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";

/** The shop's order groups under Shops > Shop (owner, 2026-10-19). */
const SHOP_GROUPS = ["answer", "make", "earlier"] as const;
type ShopGroup = (typeof SHOP_GROUPS)[number];
/** The group one order sits in. SHO-368: a download has nothing to make, so once sold it is with the done ones. */
function shopGroup(o: Pick<ShopOrder, "status" | "is_digital">): ShopGroup {
  if (o.status === "held") return "answer";
  return o.status === "accepted" && !o.is_digital ? "make" : "earlier";
}
const SHOP_GROUP_KEY = { answer: "shb.dash.needsYou", make: "shb.dash.toMake", earlier: "shb.dash.done" } as const satisfies Record<ShopGroup, string>;
import { ShopCancelOrder } from "./ShopOrderCancel";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import ShopSetupCard from "./ShopSetupCard";
import ShopPausedBanner from "./ShopPausedBanner";
import ShopDailyCap from "./ShopDailyCap";
import ShopPauseRow from "./ShopPauseRow";

/**
 * A seller's order card title (Area 07 M3): the buyer's first name and the first item, "Ann · 2 × Pecan pralines",
 * "+ N more" for more lines; just the item when the server gives no name (Q2104: a blocked pair or a deleted buyer).
 */
function orderTitle(o: Pick<ShopOrder, "shop_order_lines">, name: string | null | undefined): string {
  const [first, ...rest] = o.shop_order_lines ?? [];
  const one = first ? tr("shb.dash.item", { qty: first.quantity, title: first.title }) : tr("shb.dash.order");
  const item = rest.length > 0 ? tr("shb.dash.more", { item: one, n: rest.length }) : one;
  return name ? tr("shb.dash.title", { name, item }) : item;
}

const REASON_MAX = 200;

/** Re-renders once a minute so the time left to answer stays current. */
function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/**
 * `embedded`: rendered inside the Shops section's Shop tab (no page frame of
 * its own), with the status boxes on top filtering the three groups below.
 * Standalone (/shops/dashboard) it is unchanged. `header` sits above the
 * boxes (the See my shop / Share my shop row); `footer` below the settings.
 */
export default function ShopDashboardView({ embedded = false, header, footer }: { embedded?: boolean; header?: (shopId: string) => ReactNode; footer?: ReactNode } = {}) {
  const { user } = useCurrentUser();
  // SHO-267: the other side's tap shows here without a reload.
  useShopsFollowNotices(user?.id);
  // SHO-278: the other side's taps show without a reload (a new Shops notice re-reads the orders).
  useShopOrdersFollowNotices(user?.id);
  const { t } = useLanguage();
  const qc = useQueryClient();
  const now = useMinuteTick();
  const [accepting, setAccepting] = useState<ShopOrder | null>(null);
  const [declining, setDeclining] = useState<ShopOrder | null>(null);
  const [reason, setReason] = useState("");
  // SHO-004 (L91): with Shops switched off, ShopsGate lets a shop with an open order in; shops_my_shop_id refuses then,
  // so its id comes from its own shops row, and only the orders show (products, settings and requests need Shops on).
  const paused = useShopsPaused();
  const myId = useQuery({
    queryKey: paused ? ["shops", "mine", "paused", user?.id ?? null] : ["shops", "mine"],
    queryFn: paused ? fetchOwnShopIdWhilePaused : fetchMyShopId,
    enabled: !paused || !!user?.id,
  });
  // SHO-106: the settings pickers' five reads become one, started as soon as the shop's id is known (not after the
  // orders gate), seeding each picker's own key. Not while Shops is paused: the settings don't show then.
  useEffect(() => {
    if (myId.data && !paused) void prefetchShopSettings(qc, myId.data);
  }, [myId.data, paused, qc]);
  const orders = useQuery({
    // S028: its own key; the badge read seeds the shared one with shorter rows (see shopDashboardOrdersKey).
    queryKey: shopDashboardOrdersKey(user?.id ?? null),
    queryFn: () => fetchShopOrders(user!.id),
    // SHO-249: RLS already limits the read to seller_id = me, so it runs alongside the shop id read, not after it.
    enabled: !!user?.id,
  });
  // Q2104: who ordered (first names only). A failed read leaves the headings without a name; the orders still show.
  const orderIds = (orders.data ?? []).map((o) => o.id);
  const buyerNames = useQuery({
    queryKey: ["shops", "shop-orders", user?.id ?? null, "buyer-names", orderIds],
    queryFn: () => fetchShopOrderBuyerNames(orderIds),
    enabled: orderIds.length > 0,
  });
  // Area 07 M3 (design audit 11-18): the card's title is who and what ("Ann · 2 × Pecan pralines"); the stage is the
  // group it sits in and the card's status pill, never the title ("New order from Ann" read as a stage).
  const from = (o: ShopOrder) => orderTitle(o, buyerNames.data?.[o.id]);
  // SHO-258 (review): one payouts read for every Done card (the cards that show a payout line), never one per card.
  const payoutByOrder = useShopPayoutsByOrder(user?.id, orders.data ?? []);
  const [status, toggleStatus] = useStatusFilter(SHOP_GROUPS);
  const show = (g: ShopGroup) => status === null || status === g;
  // S2-017 (Shops audit 2): new custom requests need an answer (they end after 7 days), so they count in "Waiting for
  // your answer" and show at the top. Same query key as ShopCustomRequestsList: one fetch.
  const requests = useQuery({ queryKey: ["shops", "custom-requests"], queryFn: fetchMyCustomRequests, enabled: !paused });
  const newRequests = (requests.data ?? []).filter((r) => r.role === "shop" && r.status === "requested").length;
  // SHO-333: open requests sit under "Waiting for your answer", closed ones under Done.
  const openRequests = (requests.data ?? []).filter((r) => r.role === "shop" && (r.status === "requested" || r.status === "quoted")).length;
  const closedRequests = (requests.data ?? []).filter((r) => r.role === "shop").length - openRequests;
  const Frame = embedded ? EmbeddedFrame : AppPage;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shops", "shop-orders"] });

  // The payout row's "is setup offered" answer joins this screen's loading gate (it renders above the orders).
  const payoutSettled = useShopPayoutRowSettled();
  // SHO-090: at the strike limit shops_accept_order refuses (shop_owner_sell_block_reason), so Accept is not offered;
  // Decline still drops the buyer's hold. Same query as ShopMyStrikes: one read.
  const strikes = useQuery({ queryKey: ["shops", "my-strikes"], queryFn: fetchMyShopStrikes, staleTime: 60_000, retry: false, enabled: !paused });
  const strikeBlocked = (strikes.data?.length ?? 0) >= SHOP_STRIKE_LIMIT;
  // SHO-091: what the shop is really paid. The first payout loses the one-time setup fee when it is due (the same
  // answer the welcome uses, useSellerSetupFeeDue), and a card cost the shop owes comes out first.
  const { due: setupFeeDue, cents: setupFeeCents } = useSellerSetupFeeDue();
  // SHO-084: a first sale with no payout account says where to add one. Known only from answers already on the
  // device (no Stripe call here): setup offered and the account's last status said payouts are off, or no sale has
  // been captured yet (setup opens with the first one) and nothing says payouts already work.
  const setupBlock = usePayoutSetupBlock();
  const hire = usePayoutSetupHireStatus();
  const connect = user?.id ? qc.getQueryData<PayoutAccountStatus | null>(queryKeys.payoutSetup.status(user.id)) : undefined;
  const payoutsOff = setupBlock !== "paused" && (connect ? connect.payouts_enabled !== true : hire.settled && !hire.allowed);
  const accept = useMutation({
    mutationFn: (id: string) => acceptOrder(id),
    onSuccess: ({ charged }, id) => {
      // SHO-248: say where the order went (To do) and for when; it leaves "Needs you", which a lit chip would hide.
      const done = (orders.data ?? []).find((o) => o.id === id);
      const name = buyerNames.data?.[id];
      const date = done ? parseLocalDate(done.ready_date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : null;
      toast.success(!charged ? t("shb.dash.acceptedSoon") : date ? (name ? t("shb.dash.acceptedNamed", { name, date }) : t("shb.dash.acceptedTo", { date })) : t("shb.dash.accepted"));
      setAccepting(null);
      const othersWaiting = (orders.data ?? []).some((o) => o.status === "held" && o.id !== id) || newRequests > 0;
      if (status === "answer" && !othersWaiting) toggleStatus("answer");
      refresh();
      // SHO-077: the first capture opens payout setup (payout_setup_hire_allowed), so the payout row is asked again
      // now, not after its 60 s staleTime or the next focus.
      if (user?.id) {
        void qc.invalidateQueries({ queryKey: queryKeys.activity.payoutSetupHire(user.id) });
        void qc.invalidateQueries({ queryKey: queryKeys.payoutSetup.status(user.id) });
      }
    },
    onError: (err) => {
      // SHO-229: the shop's own words for what it can do (decline, add stock, raise the daily limit).
      toast.error(shopAcceptErrorMessage(err));
      setAccepting(null);
      refresh();
    },
  });
  const decline = useMutation({
    mutationFn: ({ id, why }: { id: string; why: string }) => declineOrder(id, why),
    onSuccess: () => {
      toast.success(t("shb.dash.declined"));
      setDeclining(null);
      setReason("");
      refresh();
    },
    onError: (err) => {
      toast.error(shopsErrorMessage(err));
      // SHO-247: an order that already moved on (answered, dropped, gone) closes the dialog; tapping again only fails.
      if (orderMovedOn(err)) {
        setDeclining(null);
        setReason("");
      }
      refresh();
    },
  });

  // SHO-249: the names join the gate, so a title never grows from "2 × Pecan pralines" to "Ann · 2 × ..." after paint.
  // SHO-104: the strikes note sits above the orders, so its first read joins the gate too (it popped in and pushed them
  // down). Only the first: a failed read refetches on ShopMyStrikes' mount and goes back to pending (no data), which
  // must not put the gate back up (it would loop).
  const strikesFirstRead = strikes.isLoading && strikes.errorUpdateCount === 0;
  // SHO-347: the custom requests too, so a new one never pushes the orders down after they are drawn.
  const requestsFirstRead = requests.isLoading && requests.errorUpdateCount === 0;
  const firstLoad = myId.isLoading || (!!myId.data && (orders.isLoading || !payoutSettled || strikesFirstRead || (orderIds.length > 0 && buyerNames.isLoading) || requestsFirstRead));
  // SHO-488: a notice's link opens its own order.
  useOrderFromLink({
    rows: orders.data,
    ready: !firstLoad && !!myId.data && !orders.isError,
    settled: !orders.isFetching,
    groupOf: embedded ? shopGroup : null,
  });
  if (firstLoad) {
    return (
      <Frame title={t("shb.dash.pageTitle")} backTo="/shops">
        {/* Q2558: the placeholder IS the "You don't have a shop yet." card (the shorter case), invisible under one
            bone, so it is that card's height at every width (154px measured 2026-11-02 went stale with its words).
            A shop's order list grows below. */}
        <div className="relative" role="status" aria-label={t("shb.dash.loading")}>
          <div className="invisible" aria-hidden>
            <NoShopYet embedded={embedded} placeholder />
          </div>
          <Skeleton className="absolute inset-0 rounded-2xl" />
        </div>
      </Frame>
    );
  }
  if (myId.isError) {
    return (
      <Frame title={t("shb.dash.pageTitle")} backTo="/shops">
        <ErrorState variant="inline" title={t("shb.dash.loadShopFailed")} body={shopsErrorMessage(myId.error)} onRetry={() => void myId.refetch()} />
      </Frame>
    );
  }
  if (!myId.data) {
    return (
      <Frame title={t("shb.dash.pageTitle")} backTo="/shops">
        <NoShopYet embedded={embedded} />
      </Frame>
    );
  }

  const all = orders.data ?? [];
  // SHO-237: the order with the least time left first, and the soonest ready date first (Home's to-do order).
  const waiting = all.filter((o) => o.status === "held").sort(byAnswerDeadline);
  // SHO-368: a download has nothing to make or hand over; once sold it sits with the done orders, not "To make".
  const toMake = (o: (typeof all)[number]) => shopGroup(o) === "make";
  const accepted = all.filter(toMake).sort(byReadyDate);
  const earlier = all.filter((o) => o.status !== "held" && !toMake(o));

  // SHO-234 / SHO-098: no " · 0" on an empty group's head (the chips' truth rule: "Done", never "Done · 0").
  const head = (g: ShopGroup, n: number) => ({ id: `shop-group-${g}`, label: t(SHOP_GROUP_KEY[g]), count: n > 0 ? n : undefined });
  const toSettings = () => document.getElementById("shop-settings")?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <Frame title={t("shb.dash.pageTitle")} backTo={`/shops/${myId.data}`}>
      {/* Area 07 M13 (design audit 11-18: 1440 was a stretched phone column): from lg the orders take the left column
          and Products + Shop settings sit beside them; below lg it is the one column, orders first. */}
      <div className={paused ? "space-y-6 pb-6" : "space-y-6 pb-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start lg:gap-8 lg:space-y-0"} data-testid="shop-dashboard-columns">
      <div className="min-w-0 space-y-6">
        {/* SHO-004: "Shops is paused for now" while the switch is off and this shop still has an open order. */}
        <ShopsPausedNotice />
        {/* SHO-038 (deep audit 12-03): the owner's setup steps, pickup address first, until each is done. */}
        {/* SHO-069 (12-03): the shop's own pause (not the Shops switch above) says so here, with Open again. */}
        {!paused && <ShopPausedBanner shopId={myId.data} />}
        {!paused && <ShopSetupCard shopId={myId.data} />}
        {!paused && header?.(myId.data)}
        {/* Area 07 M5: the settings sat under every order with no way to them from the top; one link jumps there
            (from lg they are already in view in the side column). */}
        {!paused && <InlineTextButton onClick={toSettings} className="btn-press inline-flex min-h-11 items-center gap-1.5 text-ds-13 font-semibold text-primary no-underline lg:hidden" data-testid="shop-settings-jump">
          <Settings className="h-4 w-4" aria-hidden /> {t("shb.dash.toSettings")}
        </InlineTextButton>}
        {embedded && !orders.isError && (
          <StatusBoxes
            boxes={[
              { key: "answer", label: t(SHOP_GROUP_KEY.answer), count: waiting.length + newRequests, hot: true },
              { key: "make", label: t(SHOP_GROUP_KEY.make), count: accepted.length },
              { key: "earlier", label: t(SHOP_GROUP_KEY.earlier), count: earlier.length },
            ]}
            value={status}
            onToggle={toggleStatus}
            // Area 07 M4: a chip cut at a phone's edge reads as "more to scroll" (the Jobs/Declutter fade).
            fade
            // SHO-242: each group says its own empty line below, in the member's language; no second line here.
            emptyLine={false}
          />
        )}
        {/* Only while payouts are not set up (SH12): an accepted order pays out to this account. */}
        <ShopPayoutRow />
        {/* Q2110: the member's own Shops strikes and when each ends (nothing when there are none). */}
        <ShopMyStrikes />
        {/* SHO-403: the shop's chats, one row to Messages -> Shops (not while the Shops switch is off: the list refuses). */}
        {!paused && <ShopTalksDashRow />}
        {/* Q1947: the chat an order card's Message opens (?talk=). */}
        <ShopTalkFromLink />
        {/* Area 07 M4: every group's head is one style, the chip's own words with its count ("Done · 7"). */}
        {show("answer") && (
          <section className="space-y-2" aria-labelledby="shop-group-answer">
            <ShopSectionHead {...head("answer", waiting.length + newRequests)} />
            {!paused && <ShopCustomRequestsList side="shop" part="open" />}
            {orders.isError ? (
              <ErrorState variant="inline" title={t("shb.dash.loadOrdersFailed")} body={shopsErrorMessage(orders.error)} onRetry={() => void orders.refetch()} />
            ) : all.length === 0 && newRequests === 0 ? (
              // SHO-234: a first-time shop learns how orders work here, on its first screen.
              <div data-testid="shop-no-orders-yet">
                <ShopsNotice title={t("shb.dash.noOrdersTitle")}>{t("shb.dash.noOrdersBody")}</ShopsNotice>
              </div>
            ) : waiting.length === 0 ? (
              openRequests === 0 ? <p className="text-ds-13 text-muted-foreground">{t("shb.dash.noNew")}</p> : null
            ) : (
              <ul className="space-y-3">
                {waiting.map((o) => {
                  // SHO-233: the deadline sits under the status pill at 13px ("Answer by Fri 9:12 AM · 23h 12m left"),
                  // in the alert ink with ", or it drops" in the last 2 hours; Decline / Accept come before Message.
                  const by = answerByLine(o.accept_by, now);
                  return (
                  <ShopOrderCard key={o.id} order={o} side="shop" heading={from(o)}
                    deadline={
                      <p className="text-ds-13 font-semibold" data-testid="shop-order-time-left" data-urgent={by?.urgent ? "" : undefined}
                        style={by?.urgent ? { color: "hsl(var(--alert-ink))" } : undefined}>
                        {by?.text ?? t("shb.dash.closing")}
                      </p>
                    }
                    actions={
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="w-full sm:w-auto"
                        disabled={accept.isPending || decline.isPending}
                        onClick={() => { setReason(""); setDeclining(o); }}
                      >
                        {t("shb.dash.decline")}
                      </Button>
                      {/* SHO-004 review: shops_accept_order needs Shops on (require_feature), so while it is paused
                          Accept could only fail; Decline still works. */}
                      {!paused && !strikeBlocked && (
                        <Button
                          type="button"
                          size="sm"
                          className="btn-grad-primary w-full sm:w-auto"
                          disabled={accept.isPending || decline.isPending || !timeLeftText(o.accept_by, now)}
                          onClick={() => setAccepting(o)}
                        >
                          {t("shb.dash.accept")}
                        </Button>
                      )}
                    </div>
                    }>
                    {paused && (
                      <p className="text-ds-13 text-muted-foreground" data-testid="shop-paused-held-order">{t("shb.paused.heldOrder")}</p>
                    )}
                    {!paused && strikeBlocked && (
                      <p className="text-ds-13 text-muted-foreground" data-testid="shop-strikes-held-order">{t("shb.dash.strikesHeldOrder")}</p>
                    )}
                  </ShopOrderCard>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {orders.isError && !show("answer") && (
          <ErrorState variant="inline" title={t("shb.dash.loadOrdersFailed")} body={shopsErrorMessage(orders.error)} onRetry={() => void orders.refetch()} />
        )}
        {/* SHO-242: a selected empty group says so in its own words. */}
        {!orders.isError && status === "make" && accepted.length === 0 && (
          <section className="space-y-2" aria-labelledby="shop-group-make">
            <ShopSectionHead {...head("make", 0)} />
            <p className="text-ds-13 text-muted-foreground" data-testid="shop-group-empty">{t("shb.dash.noMake")}</p>
          </section>
        )}
        {!orders.isError && status === "earlier" && earlier.length === 0 && (
          <section className="space-y-2" aria-labelledby="shop-group-earlier">
            <ShopSectionHead {...head("earlier", 0)} />
            <p className="text-ds-13 text-muted-foreground" data-testid="shop-group-empty">{t("shb.dash.noDone")}</p>
          </section>
        )}
        {!orders.isError && accepted.length > 0 && show("make") && (
          <section className="space-y-2" aria-labelledby="shop-group-make">
            <ShopSectionHead {...head("make", accepted.length)} />
            <ul className="space-y-3">
              {accepted.map((o) => (
                <ShopOrderCard key={o.id} order={o} side="shop" heading={from(o)}>
                  {user && <ShopHandoverActions order={o} side="shop" userId={user.id} />}
                  <ShopCancelOrder order={o} />
                </ShopOrderCard>
              ))}
            </ul>
          </section>
        )}
        {!orders.isError && (earlier.length > 0 || (!paused && closedRequests > 0)) && show("earlier") && (
          <section className="space-y-2" aria-labelledby="shop-group-earlier">
            <ShopSectionHead {...head("earlier", earlier.length)} />
            {!paused && <ShopCustomRequestsList side="shop" part="closed" />}
            <ul className="space-y-3">
              {earlier.map((o) => (
                <ShopOrderCard key={o.id} order={o} side="shop" heading={from(o)}>
                  {user && shopPayoutLineShows(o) && <ShopHandoverActions order={o} side="shop" userId={user.id} payout={payoutByOrder.get(o.id) ?? null} />}
                </ShopOrderCard>
              ))}
            </ul>
          </section>
        )}
      </div>
      {!paused && <div className="min-w-0 space-y-6">
        {/* Area 07 M8: the shop's products on its dashboard, not only at the bottom of Edit my shop. */}
        <ShopDashboardProducts shopId={myId.data} />
        {/* Area 07 M5: every setting under one "Shop settings" head, one radio-card look and one save line. */}
        <section className="scroll-mt-4 space-y-6" id="shop-settings" aria-labelledby="shop-settings-head" data-testid="shop-settings">
          <ShopSectionHead id="shop-settings-head" label={t("shb.dash.toSettings")} />
          {/* Shops audit 11-10 F12: a shop with no order yet sees one closed "Pickup and delivery" row, not two
              long pickers before anything has happened; the first order opens them for good. */}
          {all.length > 0 ? (
            <>
              <HandoverModePicker shopId={myId.data} />
              <ShopDeliveryPicker shopId={myId.data} />
            </>
          ) : (
            <HandoverSettingsRow shopId={myId.data} />
          )}
          <CancelPolicyPicker shopId={myId.data} />
          <CustomOrdersPicker shopId={myId.data} />
          {/* SHO-070: the home-kitchen yearly limit and confirmation, for a shop selling home-kitchen food. */}
          <ShopHomeKitchenCard shopId={myId.data} />
          {/* SHO-069: the daily order limit lived only under the items list on Edit my shop; the hours and pickup
              address are one link away. */}
          <ShopDailyCap shopId={myId.data} />
          {/* SHO-069 review: pause the shop from Shop settings ("Take a break"), not only from the shop page. */}
          <ShopPauseRow shopId={myId.data} />
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <Link to="/shops/mine" data-testid="shop-settings-hours-link">{t("shb.dash.hoursLink")}</Link>
          </Button>
          {footer}
        </section>
      </div>}
      </div>
      <BrandConfirmDialog
        open={!!accepting}
        onOpenChange={(open) => { if (!open) setAccepting(null); }}
        // SHO-239: the title names who ordered (first name, when the read has it).
        title={accepting && buyerNames.data?.[accepting.id] ? t("shb.dash.acceptTitleName", { name: buyerNames.data[accepting.id] }) : t("shb.dash.acceptTitle")}
        description={
          accepting
            // S047 (Shops audit 11-12): a shop-delivered order also pays the shop its delivery fee (the order card's amount).
            // Area 07 H1: the words come from the dictionary; the amount is the same expression as before.
            ? [
                t(accepting.fulfillment === "shop_delivers" ? "shb.dash.acceptBodyDelivery" : "shb.dash.acceptBody", { amount: formatCents(accepting.items_cents + (accepting.fulfillment === "shop_delivers" ? accepting.delivery_cents ?? 0 : 0)), date: readyDateText(accepting.ready_date) }),
                setupFeeDue ? t("shb.dash.welcomeSetupFee", { fee: `$${formatPriceExact(setupFeeCents / 100)}` }) : null,
                t("shb.dash.acceptDebt"),
                payoutsOff ? t("shb.dash.acceptPayoutSetup") : null,
              ].filter(Boolean).join(" ")
            : ""
        }
        primaryLabel={accept.isPending ? t("shb.dash.accepting") : t("shb.dash.acceptCharge")}
        primaryDisabled={accept.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (accepting) accept.mutate(accepting.id);
        }}
        // Area 07 M12: dismiss says "Not now", never a "Cancel" beside order words.
        secondaryLabel={t("shb.dash.notNow")}
      />
      <BrandConfirmDialog
        open={!!declining}
        onOpenChange={(open) => { if (!open) setDeclining(null); }}
        title={t("shb.dash.declineTitle")}
        // Area 07 M12: declining a buyer's order cannot be undone, so it wears the destructive tone.
        primaryTone="sienna"
        description={t("shb.dash.declineBody")}
        primaryLabel={decline.isPending ? t("shb.dash.declining") : t("shb.dash.declineOrder")}
        primaryDisabled={decline.isPending}
        onPrimary={(e) => {
          e.preventDefault();
          if (declining) decline.mutate({ id: declining.id, why: reason });
        }}
        secondaryLabel={t("shb.dash.keepIt")}
      >
        <div className="space-y-1">
          <Label htmlFor="shop-decline-reason">{t("shb.dash.reason")}</Label>
          <Textarea id="shop-decline-reason" value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder={t("shb.dash.reasonExample")} />
        </div>
      </BrandConfirmDialog>
    </Frame>
  );
}

/** No shop yet. `placeholder`: the loading copy, which must not hide the floating "Open a shop" meanwhile. */
function NoShopYet({ embedded, placeholder = false }: { embedded: boolean; placeholder?: boolean }) {
  const navigate = useNavigate();
  // V-458 / V-461: a short welcome that says what sells here, what it costs, how buyers get it and how the shop gets
  // paid, on the Shop tab and on /shops/dashboard alike, with one large "Open a shop". The fee words follow
  // shop_complete_handover: the shop keeps its full price (the buyer pays the service fee, S3-F2); the one-time setup
  // fee is named only once it is known to be due (useSellerSetupFeeDue), at the platform's live amount, and only while the identity_check
  // switch is on (declutter_setup_fee_from_payout_cents is 0 while it is off); a cancelled accepted order's card fee is
  // a debt taken from the next payout (declutter_consume_fee_debt).
  const { due: setupFeeDue, cents: setupFeeCents } = useSellerSetupFeeDue();
  // While payout setup is paused for everyone (owner ruling 2026-10-23), "you set up payouts once in Settings" would
  // send the owner to a setup that is not there: the line says setup is paused instead (payoutSetupPausedEntryPoints).
  const setupPaused = usePayoutSetupBlock() === "paused";
  return (
    <ShopsNotice title={tr("shb.dash.welcomeTitle")} empty>
      <ul className="list-disc space-y-1 pl-5" data-testid="shop-welcome-points">
        <li>{tr("shb.dash.welcomeWhat")}</li>
        <li data-testid="shop-welcome-fees">
          {tr("shb.dash.welcomeKeep")}
          {setupFeeDue && ` ${tr("shb.dash.welcomeSetupFee", { fee: `$${formatPriceExact(setupFeeCents / 100)}` })}`}
          {` ${tr("shb.dash.welcomeCardFee")}`}
        </li>
        <li>{tr("shb.dash.welcomeHow")}</li>
        <li>{tr(setupPaused ? "shb.dash.welcomePaidPaused" : "shb.dash.welcomePaid")}</li>
      </ul>
      <p className="mt-2">{tr("shb.dash.noShopBody")}</p>
      {/* Its own "Open a shop" is here: the floating one steps aside (owner via the lead, 11-08). */}
      {embedded && !placeholder && <HideSectionCreateFab />}
      <SectionActionPill className="mt-3 w-full" onClick={() => navigate("/shops/mine")}>{tr("shb.openShop")}</SectionActionPill>
    </ShopsNotice>
  );
}

/** SHO-103: the closed row's second line, from the saved handover mode and delivery offer. */
export function handoverSummary(mode: HandoverMode, offer: DeliveryOffer): string {
  const helpr = offer.helpr_delivery === true;
  if (mode === "in_person" && !offer.delivers && !helpr) return tr("shb.set.sumDefault");
  const parts = [tr(mode === "porch" ? "shb.set.sumPorch" : "shb.set.sumInPerson")];
  if (offer.delivers) {
    parts.push(offer.fee_cents > 0
      ? tr("shb.set.sumDeliverFee", { n: offer.radius_miles, fee: `$${Math.round(offer.fee_cents / 100)}` })
      : tr("shb.set.sumDeliverFree", { n: offer.radius_miles }));
  }
  if (helpr) parts.push(tr("shb.set.sumHelpr"));
  return parts.join(" · ");
}

/** Before the first order: the handover and delivery choices behind one closed row (the defaults hold meanwhile). */
function HandoverSettingsRow({ shopId }: { shopId: string }) {
  const [open, setOpen] = useState(false);
  // SHO-103: the closed row says what is set (the pickers' own reads, so opening them is instant), never "Buyers pick
  // up from you" after the owner turned delivery on. Until both reads are in (or if one fails) it keeps the default line.
  const mode = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId) });
  const offer = useQuery({ queryKey: ["shops", "delivery-offer", shopId], queryFn: () => fetchDeliveryOffer(shopId) });
  const summary = mode.isSuccess && offer.isSuccess ? handoverSummary(mode.data, offer.data) : tr("shb.set.handoverSub");
  return (
    <section className="space-y-3" aria-label={tr("shb.set.handover")}>
      <button
        type="button"
        className="btn-press flex w-full items-center gap-3 rounded-2xl border border-border/60 px-4 py-3 text-left"
        aria-expanded={open}
        aria-controls="shop-handover-settings"
        onClick={() => setOpen((v) => !v)}
        data-testid="shop-handover-settings-toggle"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-ds-13 font-semibold">{tr("shb.set.handover")}</span>
          <span className="block text-ds-11 text-muted-foreground" data-testid="shop-handover-summary">{summary}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform${open ? " rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div id="shop-handover-settings" className="space-y-6">
          <HandoverModePicker shopId={shopId} />
          <ShopDeliveryPicker shopId={shopId} />
        </div>
      )}
    </section>
  );
}

/** The Shop tab's frame: no page header (the section's top bar is above it). */
function EmbeddedFrame({ children }: { title: string; backTo?: string; children: ReactNode }) {
  return <div className="flex flex-col gap-4" data-testid="shops-shop-tab">{children}</div>;
}
