/**
 * The Free section (20261027170717, owner 2026-10-27 for the launch): on someone else's FREE item, one
 * button in place of Buy now / Make an offer. No card is asked and nothing is charged.
 * The Free change (Q2487, owner 2026-10-29): the button ASKS for the item; the item stays
 * up and the giver picks who gets it (FreeRequestsForGiver below). The picked person's asked time is booked at the
 * pick (20261101181129); an ask with no time (an older app build) still gets the 48 hours to choose in the cart. At most 3 at a time (asks
 * plus free items waiting); the server says so in plain words when a fourth is tried.
 * Owner 11-01 (Mockup 3): the button opens FreeAskSheet, where the asker picks the pickup time from the giver's
 * times (declutter_request_free_at); the giver's list shows each asker's time.
 */
import { NextStep } from "@/components/ui/NextStep";
import { PorchPlacePicker, useSellerPorchPlaces } from "./DeclutterPorchPlaces";
import { lazy, Suspense, useEffect, useState } from "react";
import { StickyActionBar } from "@/components/ui/StickyActionBar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import {
  checkoutFree, fetchFreeRequestsForItem, fetchSellerCard, fetchItemHandovers, fetchMyCart, fetchMyFreePause, fetchMyFreeRequests, fetchPhotos, pickFreeRequest,
  pickupsLabel, withdrawFreeRequest, fetchMySales, fetchFreePickedForItem, type CartLine, type DeclutterItem, type Handover, type MyFreeRequest,
} from "@/lib/declutter/api";
import { fetchMyBookings } from "@/lib/declutter/handover";
import { fetchOrderOtherFirstName } from "@/lib/declutter/reviews";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { ListingThumb } from "./ListingThumb";
import { firstPhotos } from "./DeclutterItemCard";
import { wayAllowed } from "@/lib/declutter/handovers";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { DeclutterNotice } from "./declutterUi";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { HoldChecking, myHoldOn, ReservedForYou } from "./DeclutterYourOffer";
import { cn, formatName } from "@/lib/utils";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import { pickupTimeLabel } from "@/lib/declutter/freePickupTime";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enFree";

// Owner 11-01 (Mockup 3): the "Ask for it" sheet loads when the button is pressed, never with the item page.
const FreeAskSheet = lazy(() => import("./FreeAskSheet"));
// "None of the ways works" shows only when the giver offers no way this item can use: its chat module (2.7 KB gz) loads
// then, not with every cold item page (critical-path budget, 11-11).
const NoWayWorks = lazy(() => import("./DeclutterHandoverTalk").then((m) => ({ default: m.NoWayWorks })));
/** FTUD-48 (20261212030000): the server refuses a pick less than 2 hours before the asked pickup time. */
const FREE_PICK_MIN_LEAD_MS = 2 * 3_600_000;

/** "Today 3 PM" for a time the asker picked (the sheet's own words), without loading the sheet. */
function pickedTimeLabel(iso: string): string {
  return pickupTimeLabel(iso, (time) => tr("free.today", { time }), (time) => tr("free.tomorrow", { time }));
}


/**
 * The ways a free item can be collected (porch pickup, or at the giver's home): porch only when porch is on, and of
 * those only what the giver ticked (null = an older item with no ticks: both, as before). One rule for the ask line
 * on the item page and for the free checkout, so the page never promises a way that checkout then leaves out.
 */
function freeWaysOffered(porchOk: boolean, ways: Handover[] | null): FreeHandover[] {
  return (porchOk ? (["porch", "pickup_home"] as FreeHandover[]) : (["pickup_home"] as FreeHandover[])).filter((h) => wayAllowed(ways, h));
}

/**
 * DA-5 (Declutter audit 2026-10-30): the ask line named "their home or from their porch" whatever the giver ticked.
 * It now names only the ways this item offers (undefined = still loading: no way named yet).
 * DEC-392 (fix queue 12-03): How it works is a numbered list, with the rules a newcomer needs (the ask ends at its
 * time, a missed pickup pauses free asks, an ask can be taken back, what the giver sees).
 */
function freeRuleSteps(offered: FreeHandover[] | undefined): string[] {
  const how = offered === undefined ? ""
    : offered.length === 2 ? tr("free.howBoth")
    : offered[0] === "porch" ? tr("free.howPorch")
    : offered[0] === "pickup_home" ? tr("free.howHome")
    : tr("free.howAgree");
  // Owner 11-01 (Mockup 3): the asker picks the pickup time when they ask, and the giver's pick books it
  // (declutter_pick_free_request). Owner 2026-11-20: no ID check and no setup fee for a free claimer, so the pick
  // books that time for everyone and nothing is charged.
  return [tr("free.step1"), tr("free.step2"), tr("free.step3", { ifSet: tr("free.ifSet", { how }) }), tr("free.step4"), tr("free.step5")];
}

/** The server's cap on free asks plus free items waiting (declutter_free_rules max_open_claims). */
const FREE_OPEN_MAX = 3;

/**
 * DEC-388 (fix queue 12-03): the free items the member has waiting, counted as declutter_request_free counts them:
 * free lines still in the cart, and free pickups not done yet. The server still decides; this only warns early.
 */
export function freeWaitingCount(cart: readonly CartLine[] | undefined, now = Date.now()): number {
  return (cart ?? []).filter((l) => l.my_side === "buyer" && l.price_cents === 0 && (
    (l.status === "in_cart" && new Date(l.checkout_by).getTime() > now)
    || (l.status === "paid" && l.order_status === "paid" && l.source !== "swap"))).length;
}

/** "December 20": the day free asks open again, in the member's language (FreePauseLine and the Ask panel). */
function pauseDay(iso: string, lang: string): string {
  return new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" });
}

export function FreeClaimPanel({ item }: { item: DeclutterItem }) {
  const qc = useQueryClient();
  const { lang, t } = useLanguage();
  // Same query (and cache) as the item page's "You can get it by" lines (ItemPickupWays). A failed read keeps the
  // older behaviour (null: every free way), as there.
  const ticks = useQuery({ queryKey: ["declutter", "item-handovers", item.id], queryFn: () => fetchItemHandovers(item.id) });
  const offered = ticks.isLoading ? undefined : freeWaysOffered(item.porch_ok !== false, Array.isArray(ticks.data) ? (ticks.data as Handover[]) : null);
  const { user } = useCurrentUser();
  const { underAge } = useAgeGate();
  // Deep audit #3: a free item the member was picked for says so, with the way to choose a pickup.
  // DEC-388: on a live item the cart is read too, to count the free items already waiting (the 3-at-a-time cap).
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: item.status === "reserved" || (!!user && item.status === "live") });
  const myHold = myHoldOn(cart.data, item.id);
  // The Free change (Q2487): the member's own open ask on this item, if any.
  const asks = useQuery({
    queryKey: ["declutter", "my-free-requests", user?.id ?? null],
    queryFn: () => fetchMyFreeRequests(user!.id),
    enabled: !!user && item.status === "live",
  });
  const myAsk = (asks.data ?? []).find((r) => r.item_id === item.id) ?? null;
  // DEC-388 (fix queue 12-03): a paused member, or one at the cap, is told before the Ask sheet, not by a toast after it.
  const pause = useQuery({ queryKey: ["declutter", "my-free-pause"], queryFn: fetchMyFreePause, enabled: !!user && item.status === "live" });
  const atLimit = !!asks.data && (asks.data.length + freeWaitingCount(cart.data)) >= FREE_OPEN_MAX;
  const [asking, setAsking] = useState(false);
  // Audit 1110 F359c: "Change time" on the asker's own open ask (the same sheet; the server moves its pickup_at).
  const [changing, setChanging] = useState(false);
  const [rules, setRules] = useState(false);
  // C2 (flow audit 11-23): phone Back / swipe-back closes this overlay, not the Declutter item page.
  useCloseOnBack(rules, () => setRules(false));
  // Audit 1110 F359c: Take back my ask asks first, as Take back my offer does (DeclutterOffersSection).
  const [takingBack, setTakingBack] = useState(false);
  // Q2560 (Auditor 1, audit 1102a) + M3 (iOS audit 11-16): a free item's Ask for it rides in the SAME bar as a paid
  // item's Offer / Buy (StickyActionBar: fixed on a phone's bottom edge with the dock yielding, in the page wider). It
  // used to appear only once the in-page button scrolled off, so on a tall phone (17 Pro) the dock sat over the card's
  // "Free, nothing is charged" line while an SE got the bar: one screen, two behaviours by device height.
  const giver = useQuery({ queryKey: ["declutter", "seller-card", item.seller_id], queryFn: () => fetchSellerCard(item.seller_id) });
  const giverFirstName = giver.data?.name?.trim() ? formatName(giver.data.name).split(" ")[0] : null;
  const takeBack = useMutation({
    mutationFn: (id: string) => withdrawFreeRequest(id),
    onSuccess: () => {
      toast(t("free.taken"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
    onSettled: () => setTakingBack(false),
  });

  // Until the cart read is in, say nothing yet: "Someone is buying" would flash before "Reserved for you".
  if (item.status === "reserved" && cart.isLoading) return <HoldChecking />;
  if (item.status === "reserved" && myHold) {
    return <ReservedForYou line={myHold} free />;
  }
  if (item.status === "reserved") {
    return <DeclutterNotice title={t("free.pickedSomeone")}>{t("free.pickedSomeoneBody")}</DeclutterNotice>;
  }
  if (underAge) {
    return <DeclutterNotice tone="warn" title={t("free.underAge")} />;
  }
  if (myAsk) {
    return (
      <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-label={t("free.youAskedAria")} data-free-claim="">
        <p className="text-ds-15 font-semibold text-foreground">{t("free.youAsked")}</p>
        {/* Audit 1110 F359c: the pickup time the asker chose, the one the giver sees beside their name. */}
        {myAsk.pickup_at && (
          <p className="flex flex-wrap items-center justify-between gap-x-3 text-ds-14 text-foreground">
            <span data-my-ask-time="">{t("free.pickup", { time: pickedTimeLabel(myAsk.pickup_at) })}</span>
            <InlineTextButton className="text-ds-14 font-semibold underline underline-offset-2" onClick={() => setChanging(true)} data-my-ask-change="">
              {t("free.changeTime")}
            </InlineTextButton>
          </p>
        )}
        {changing && (
          <Suspense fallback={null}>
            <FreeAskSheet item={item} giverFirstName={giverFirstName ?? t("free.theGiver")} open={changing} onClose={() => setChanging(false)} change />
          </Suspense>
        )}
        {/* The shared next-step line (owner 11-01 12:02 PM): nothing is the asker's to do; it waits on the giver. */}
        {/* DEC-389 (fix queue 12-03): the ask ends at its pickup time if the giver hasn't picked by then (A3-57). */}
        {myAsk.pickup_at ? (
          <NextStep className="!text-ds-13" value={{ who: "them", text: giverFirstName
            ? t("free.waitingOnBy", { name: giverFirstName, time: pickedTimeLabel(myAsk.pickup_at) })
            : t("free.waitingOnGiverBy", { time: pickedTimeLabel(myAsk.pickup_at) }) }} />
        ) : (
          <NextStep className="!text-ds-13" value={{ who: "them", text: giverFirstName ? t("free.waitingOn", { name: giverFirstName }) : t("free.waitingOnGiver") }} />
        )}
        <Button type="button" variant="outline" size="wrap" className="w-full rounded-full" disabled={takeBack.isPending}
          onClick={() => setTakingBack(true)}>
          {t("free.takeBack")}
        </Button>
        <ConfirmSheet open={takingBack} pending={takeBack.isPending} onConfirm={() => takeBack.mutate(myAsk.id)} onClose={() => setTakingBack(false)}
          title={t("free.takeBackTitle")} confirmLabel={t("free.takeItBack")} cancelLabel={t("free.keepAsk")} testId="withdraw-ask">
          {t("free.takeBackBody", { title: item.title })}
        </ConfirmSheet>
      </section>
    );
  }
  if (pause.data) {
    return (
      <DeclutterNotice tone="warn" title={t("free.pausedUntil", { date: pauseDay(pause.data, lang) })}>
        {t("free.pausedBody")}
      </DeclutterNotice>
    );
  }
  if (atLimit) {
    return (
      <DeclutterNotice tone="warn" title={t("free.atLimit")}>
        {t("free.atLimitBody")}{" "}
        <Link to="/declutter?tab=buying" className="font-semibold text-foreground underline underline-offset-2">{t("free.seeBuying")}</Link>
      </DeclutterNotice>
    );
  }
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-2" aria-label={t("free.askAria")} data-free-claim="">
      {/* Owner mockup 11-01: ONE button; the asker picks the pickup time in the sheet it opens (Mockup 3). M3: drawn
          once, in the shared bar (the paid item's data-declutter-buybar, with one button). */}
      <StickyActionBar label={t("free.askAria")} data-declutter-askbar="" spacer={false}>
        <Button type="button" size="wrapBar" className="rounded-full px-3 font-semibold" disabled={asks.isLoading || pause.isLoading || cart.isLoading} onClick={() => setAsking(true)}>
          {t("free.askForIt")}
        </Button>
      </StickyActionBar>
      {/* DEC-392: the note reads at the page's small size (was 12px). */}
      <p className="text-ds-14 text-foreground" data-free-ask-note="">
        {t("free.pickWhenAsk")}{" "}
        {/* A text link inside the sentence (B106: as a <Button> it kept the global 44px button box, so the note's two
            lines sat 30px apart). InlineTextButton (the shared text link) gives it the 44px tap area as an overlay on a touch screen instead. */}
        <InlineTextButton className="text-ds-14 font-semibold text-foreground underline underline-offset-2" onClick={() => setRules(true)} data-free-how="">
          {t("free.howItWorks")}
        </InlineTextButton>
      </p>
      {asking && (
        <Suspense fallback={null}>
          <FreeAskSheet item={item} giverFirstName={giverFirstName ?? t("free.theGiver")} open={asking} onClose={() => setAsking(false)} />
        </Suspense>
      )}
      {/* The long rules sit behind the link (owner mockup 11-01). */}
      <Sheet open={rules} onOpenChange={setRules}>
        <SheetContent side="bottom" className="bg-premium-page max-h-[90dvh] overflow-y-auto" data-free-rules="">
          <SheetHero title={t("free.howTitle")} />
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-ds-14 text-foreground" data-free-rule-steps="">
            {freeRuleSteps(offered).map((step) => <li key={step}>{step}</li>)}
          </ol>
        </SheetContent>
      </Sheet>
    </section>
  );
}

/**
 * The giver's side of the Free change (Q2487): who asked for this free item, oldest first, each with their name and
 * rating, the pickup time they picked, and one Pick button each. Picking gives that person the item and books their
 * time (20261101181129; an ask with no time still gives them 48 hours to choose); everyone else is told it went to
 * someone else.
 */
export function FreeRequestsForGiver({ item }: { item: DeclutterItem }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const asks = useQuery({ queryKey: ["declutter", "free-requests", item.id], queryFn: () => fetchFreeRequestsForItem(item.id) });
  // DEC-409: the Pick links open /declutter/item/:id#free-requests; bring the list into view once it has rendered.
  const { hash } = useLocation();
  const listReady = !asks.isLoading && !asks.isError;
  useEffect(() => {
    if (hash === "#free-requests" && listReady) document.getElementById("free-requests")?.scrollIntoView?.({ block: "start" });
  }, [hash, listReady]);
  // DEC-382 (fix queue 12-03): Pick gives the item away and turns everyone else away for good, so it asks first.
  const [picking, setPicking] = useState<{ request_id: string; display_name: string; pickup_at?: string | null } | null>(null);
  const pick = useMutation({
    mutationFn: (r: { request_id: string; display_name: string; pickup_at?: string | null }) => pickFreeRequest(r.request_id),
    onSuccess: (_data, r) => {
      // The server books their asked time when it can, else gives them 48 hours (20261101181129): say only what is sure.
      const future = !!r.pickup_at && new Date(r.pickup_at).getTime() > Date.now();
      toast(future
        ? t("free.pickedAt", { name: r.display_name, time: pickedTimeLabel(r.pickup_at as string) })
        : t("free.picked48", { name: r.display_name }));
      setPicking(null);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => {
      toast.error(declutterErrorMessage(err));
      // DEC-404: a refused pick (not open, time passed, asker gone) leaves no dead row with a Pick button.
      setPicking(null);
      void qc.invalidateQueries({ queryKey: ["declutter", "free-requests", item.id] });
    },
  });
  if (asks.isError) {
    return <ErrorState variant="inline" title={t("free.whoAskedFailed")} body={declutterErrorMessage(asks.error)} onRetry={() => void asks.refetch()} />;
  }
  // FTU-1334 (audit 12-03): a box the panel's height holds the place while the asks load, so nothing below it jumps.
  if (asks.isLoading) return <Skeleton className="h-[72px] w-full rounded-2xl" aria-hidden data-free-requests-loading="" />;
  // FTUD-308: an ask whose pickup time passed can't be picked (the server refuses it, request_time_passed, A3-57) and
  // closes at the next sweep with a notice to the asker, so it is hidden here instead of sitting as a grey row.
  const rows = (asks.data ?? []).filter((r) => !(r.pickup_at && new Date(r.pickup_at).getTime() <= Date.now()));
  // DEC-389 (fix queue 12-03): each ask ends at its pickup time (A3-57), so the giver's step is due by the soonest one.
  const soonest = rows.map((r) => r.pickup_at).filter((p): p is string => !!p && new Date(p).getTime() > Date.now())
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-label={t("free.whoAskedAria")} id="free-requests" data-free-requests="">
      <h2 className="text-base font-semibold">{rows.length > 0 ? t("free.whoAskedN", { n: rows.length }) : t("free.whoAsked")}</h2>
      {/* The shared next-step line (owner 11-01 12:02 PM): with asks in, picking one is the giver's move. */}
      {rows.length === 0 ? (
        <NextStep className="!text-ds-13" value={{ who: "info", text: t("free.nobodyYet") }} />
      ) : soonest ? (
        <NextStep className="!text-ds-13" value={{ who: "you", text: t("free.pickWho"), by: t("free.byTime", { time: pickedTimeLabel(soonest) }), body: t("free.askEndsGiver") }} />
      ) : (
        // A3-25 (audit 11-01): with how many asked. Asks with no pickup time (an older app build) have no "by".
        <NextStep className="!text-ds-13" value={{ who: "you", text: t("free.pickWho"), by: t("free.nAsked", { n: rows.length }) }} />
      )}
      {/* FTUD-307: the list is oldest first (the RPC orders by created_at), so the giver has something to choose by. */}
      {rows.length > 1 && <p className="text-ds-13 text-muted-foreground" data-free-ask-order="">{t("free.orderAsked")}</p>}
      {rows.length === 0 ? null : (
        <ul className="space-y-2">
          {rows.map((r) => {
            // FTUD-48: a pick less than 2 hours before the asked time is refused (request_time_too_soon), so it says so
            // instead of offering Pick: the asker would have no time to plan, or to cancel before it counts as a miss.
            const tooSoon = !!r.pickup_at && new Date(r.pickup_at).getTime() < Date.now() + FREE_PICK_MIN_LEAD_MS;
            return (
            <li key={r.request_id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
              <span className="min-w-0">
                <span className="block font-semibold truncate">{r.display_name}</span>
                {/* Owner 11-01: each asker's chosen pickup time (null for an ask made before times were asked). */}
                {r.pickup_at && (
                  <span className={cn("block text-ds-13 font-semibold", tooSoon ? "text-muted-foreground" : "text-foreground")} data-free-ask-time="">
                    {t("free.pickup", { time: pickedTimeLabel(r.pickup_at) })}{tooSoon ? t("free.timeTooSoon") : ""}
                  </span>
                )}
                {/* FTUD-307: when each person asked. */}
                {r.created_at && (
                  <span className="block text-ds-11 text-muted-foreground" data-free-ask-asked="">
                    {t("free.askedAt", { time: pickupTimeLabel(r.created_at, (time) => tr("free.today", { time })) })}
                  </span>
                )}
                <span className="block text-ds-11 text-muted-foreground">
                  {r.review_count ? t(r.review_count === 1 ? "free.starsOne" : "free.stars", { rating: Number(r.avg_rating ?? 0).toFixed(1), n: r.review_count }) : t("free.noReviews")}
                </span>
                {/* F359d: the asker's completed pickups, a count only (like the seller card); none shown at 0. */}
                {(r.pickup_count ?? 0) > 0 && <span data-free-ask-pickups="" className="block text-ds-11 text-foreground">{pickupsLabel(r.pickup_count ?? 0)}</span>}
              </span>
              {tooSoon ? null : (
                <Button type="button" size="sm" className="shrink-0 rounded-full" disabled={pick.isPending} onClick={() => setPicking(r)}>
                  {t("free.pick")}
                </Button>
              )}
            </li>
            );
          })}
        </ul>
      )}
      <ConfirmSheet open={!!picking} pending={pick.isPending} onConfirm={() => { if (picking) pick.mutate(picking); }} onClose={() => setPicking(null)}
        title={t("free.giveTitle", { name: picking?.display_name ?? "" })}
        confirmLabel={t("free.giveConfirm", { name: picking?.display_name ?? "" })} cancelLabel={t("free.giveNotYet")} testId="give-free">
        {picking?.pickup_at
          ? t("free.giveBodyAt", { name: picking.display_name, time: pickedTimeLabel(picking.pickup_at) })
          : t("free.giveBody48", { name: picking?.display_name ?? "" })}
      </ConfirmSheet>
    </section>
  );
}

/**
 * FTU-1763 (fix queue 1203 Q4-80): after the pick, the giver's own page said only "Your listing: Claimed". It now says
 * who they picked and the pickup time, with the way to the pickup (Message and Cancel are there). Same reads as the
 * Selling tab: the paid cart line's order, its booking, and the other side's first name.
 */
export function FreeGiverPicked({ itemId, userId, waiting = false }: { itemId: string; userId: string; waiting?: boolean }) {
  const { t } = useLanguage();
  const sales = useQuery({ queryKey: ["declutter", "sales", userId], queryFn: () => fetchMySales(userId), enabled: !waiting });
  const orderId = sales.data?.get(itemId)?.orderId ?? null;
  // FTU-1763 review: picked with no booked time (declutter_take_item's path), the item is 'reserved' and there is no
  // order yet; the waiting line says who and until when they can choose a pickup time.
  const picked = useQuery({ queryKey: ["declutter", "free-picked", itemId], queryFn: () => fetchFreePickedForItem(itemId), enabled: waiting });
  const name = useQuery({ queryKey: ["declutter", "order-other-name", orderId], queryFn: () => fetchOrderOtherFirstName(orderId as string), enabled: !!orderId });
  const booking = useQuery({ queryKey: ["declutter", "bookings", orderId ?? ""], queryFn: () => fetchMyBookings([orderId as string]), enabled: !!orderId });
  if (waiting) return picked.data ? <FreeGiverWaiting first={picked.data.first} chooseBy={picked.data.chooseBy} /> : null;
  if (!orderId) return null;
  const first = name.data?.first ?? null;
  const slot = booking.data?.[0]?.slot_start ?? null;
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4" data-free-picked="">
      <p className="text-ds-15 font-semibold text-foreground">{first ? t("free.youPicked", { name: first }) : t("free.youPickedSomeone")}</p>
      {booking.isSuccess && (
        <p className="text-ds-14 text-foreground" data-free-picked-time="">{slot ? t("free.pickedPickup", { time: pickedTimeLabel(slot) }) : t("free.pickedNoTime")}</p>
      )}
      <p className="text-ds-13 text-muted-foreground">{t("free.pickedThere")}</p>
      <Button asChild variant="outline" size="sm" className="rounded-full">
        <Link to={`/declutter?tab=selling&order=${encodeURIComponent(orderId)}`} data-free-picked-open="">{t("free.pickedOpen")}</Link>
      </Button>
    </section>
  );
}

/** FTU-1763 review: the giver's page while the person they picked has not chosen a pickup time yet. */
function FreeGiverWaiting({ first, chooseBy }: { first: string | null; chooseBy: string }) {
  const { t } = useLanguage();
  const time = pickedTimeLabel(chooseBy);
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4" data-free-picked="" data-free-picked-waiting="">
      <p className="text-ds-15 font-semibold text-foreground">{first ? t("free.youPicked", { name: first }) : t("free.youPickedSomeone")}</p>
      <p className="text-ds-14 text-foreground" data-free-picked-choose-by="">
        {first ? t("free.pickedChooseBy", { name: first, time }) : t("free.pickedChooseBySomeone", { time })}
      </p>
      <p className="text-ds-13 text-muted-foreground">{t("free.pickedWaitThere")}</p>
      <Button asChild variant="outline" size="sm" className="rounded-full">
        <Link to="/declutter?tab=selling&status=waiting" data-free-picked-open="">{t("free.pickedWaitOpen")}</Link>
      </Button>
    </section>
  );
}

/** The member's open asks for free items (Q2487): one read for the list below and Buying's empty notice. */
export function useMyFreeAsks() {
  const { user } = useCurrentUser();
  return useQuery({
    queryKey: ["declutter", "my-free-requests", user?.id ?? null],
    queryFn: () => fetchMyFreeRequests(user!.id),
    enabled: !!user,
  });
}

/** Buying: the member's open asks for free items (Q2487), "You asked for <item>", each opening its item page. */
export function MyFreeAsks() {
  const asks = useMyFreeAsks();
  const { t } = useLanguage();
  if (asks.isError) {
    return <ErrorState variant="inline" title={t("free.myAsksFailed")} body={declutterErrorMessage(asks.error)} onRetry={() => void asks.refetch()} />;
  }
  const rows = asks.data ?? [];
  if (rows.length === 0) return null;
  return <MyFreeAskRows rows={rows} />;
}

/**
 * Area 05 #10 (design audit 11-18, rest): each ask shows the item's cover photo (or its category icon), as the Selling
 * list does, so the row says which item it is at a glance; the photo opens the item page too.
 */
function MyFreeAskRows({ rows }: { rows: MyFreeRequest[] }) {
  const { t } = useLanguage();
  const ids = rows.map((r) => r.item_id);
  const photos = useQuery({ queryKey: ["declutter", "photos", ids.join(",")], queryFn: () => fetchPhotos(ids), enabled: ids.length > 0 });
  const covers = firstPhotos(photos.data ?? []);
  return (
    <section className="space-y-2" aria-label={t("free.myAsksTitle")} data-my-free-asks="">
      <h2 className="text-base font-semibold">{t("free.myAsksTitle")}</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center pl-4 [&>a:last-child]:min-w-0 [&>a:last-child]:flex-1" data-free-ask-row="">
            <Link to={`/declutter/item/${r.item_id}`} tabIndex={-1} aria-hidden="true" className="py-3" data-free-ask-thumb="">
              <ListingThumb path={covers.get(r.item_id)} category={r.declutter_items?.category ?? "other"} />
            </Link>
            <Link to={`/declutter/item/${r.item_id}`} className="block px-4 py-3 min-h-11">
              {/* Area 05 #10 (11-18): the item's name wraps to two lines instead of cutting off. */}
              <span className="line-clamp-2 break-words text-ds-15 font-semibold" data-free-ask-title="" title={t("free.youAskedFor", { title: r.declutter_items?.title ?? t("free.aFreeItem") })}>{t("free.youAskedFor", { title: r.declutter_items?.title ?? t("free.aFreeItem") })}</span>
              <span className="block text-ds-13 text-muted-foreground">{r.pickup_at ? t("free.giverPicksBy", { time: pickedTimeLabel(r.pickup_at) }) : t("free.giverPicks")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Buying line while a missed free pickup pauses free asks (Q2487): "You can ask for free items again on <date>." */
export function FreePauseLine() {
  const pause = useQuery({ queryKey: ["declutter", "my-free-pause"], queryFn: fetchMyFreePause });
  const { lang, t } = useLanguage();
  if (!pause.data) return null;
  const on = pauseDay(pause.data, lang);
  return (
    <DeclutterNotice tone="warn" title={t("free.pausedUntil", { date: on })}>
      {t("free.pausedBody")}
    </DeclutterNotice>
  );
}

type FreeHandover = "porch" | "pickup_home";
// F260q: dictionary keys (enFree.ts), read with t() where drawn.
const FREE_HANDOVER: Record<FreeHandover, { title: MsgKey; words: MsgKey }> = {
  porch: { title: "free.porchTitle", words: "free.porchWords" },
  pickup_home: { title: "free.homeTitle", words: "free.homeWords" },
};
/** Audit 11-10 F362: an accepted trade in the cart is worded as a trade, never as a free item from a "giver". */
const TRADE_HANDOVER: Record<FreeHandover, { title: MsgKey; words: MsgKey }> = {
  porch: { title: "free.porchTitle", words: "free.tradePorchWords" },
  pickup_home: { title: "free.tradeHomeTitle", words: "free.homeWords" },
};
const TRADE_CHECKOUT_LINE: MsgKey = "free.tradeLine";

const FREE_CHECKOUT_LINE: MsgKey = "free.checkoutLine";

/**
 * The cart for a seller whose waiting items are ALL free: no payment page and no fee. The buyer picks
 * porch pickup (only when every item allows it) or pickup at the giver's home; Helpr and seller delivery
 * are not offered for a free order. declutter_checkout_free sets the order at once, and the pickup time is
 * then booked like any paid pickup.
 */
export function FreeCheckoutForSeller({ sellerId, porchOk, ways = null, onDone, trade = false }: {
  sellerId: string; porchOk: boolean; onDone: () => void;
  /** F362: every line here is one side of an accepted trade (cart line source "swap"). */
  trade?: boolean;
  /** Owner 2026-10-28: the ways the giver ticked for every item here (null = older items: as before). */
  ways?: Handover[] | null;
}) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  // An item made free on day 12 whose giver ticked only other ways offers nothing here: no fallback to the giver's
  // door (Q2462); NoWayWorks below opens the chat with them.
  const offered = freeWaysOffered(porchOk, ways);
  const [handover, setHandover] = useState<FreeHandover>(offered[0]);
  const chosen = offered.includes(handover) ? handover : offered[0];
  // D-NEW14: a giver with saved pickup places: the taker picks one for a porch pickup (porch_place_needed otherwise).
  // LEAD-PLACE-TIMES (20261031164337): a door pickup is at the chosen place too.
  const atPlace = chosen === "porch" || chosen === "pickup_home";
  const porchPlaces = useSellerPorchPlaces(sellerId, 0, atPlace);
  const placeReady = !atPlace || porchPlaces.ready;
  const [, setParams] = useSearchParams();
  // FTU-1777: the new order opens in Buying (?order=, the notice link's scroll and open), not under a dozen older
  // ones. Set after the cart is read again so the order is on the list ("We couldn't find that order" otherwise).
  const showNewOrder = (orderId: string) =>
    setParams((p) => { const n = new URLSearchParams(p); n.delete("paid"); n.set("tab", "buying"); n.set("order", orderId); return n; }, { replace: true });
  const confirm = useMutation({
    mutationFn: async () => {
      await porchPlaces.whenPicked();
      return checkoutFree(sellerId, chosen);
    },
    onSuccess: async (orderId) => {
      toast(t("free.setNext"));
      await qc.invalidateQueries({ queryKey: ["declutter"] });
      showNewOrder(orderId);
      onDone();
    },
    onError: (err) => {
      toast.error(declutterErrorMessage(err));
      // porch_place_needed after a read that stalled, or a place saved since: show the picker it asks for.
      if (atPlace) void porchPlaces.reread(err);
    },
  });
  return (
    <div className="space-y-3" data-free-checkout="">
      <fieldset className="space-y-2">
        <legend className="text-ds-13 font-semibold">{t("free.howGet")}</legend>
        {offered.map((h) => (
          <label key={h} className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-[20px] border px-4 py-3 text-ds-14", chosen === h ? "border-2 border-primary" : "border-border")}>
            <NativeRadio className="mt-1" name={`free-handover-${sellerId}`} value={h}
              checked={chosen === h} onChange={() => setHandover(h)} />
            <span className="min-w-0">
              <span className="block font-semibold">{t((trade ? TRADE_HANDOVER : FREE_HANDOVER)[h].title)}</span>
              <span className="block text-muted-foreground">{t((trade ? TRADE_HANDOVER : FREE_HANDOVER)[h].words)}</span>
            </span>
          </label>
        ))}
        {!porchOk && ways === null && <p className="text-ds-11 text-muted-foreground">{t("free.homeOnly")}</p>}
        {offered.length === 0 && <Suspense fallback={null}><NoWayWorks sellerId={sellerId} who="giver" /></Suspense>}
      </fieldset>
      {atPlace && <PorchPlacePicker sellerId={sellerId} cartKey={0} places={porchPlaces.places} free refused={porchPlaces.refused} loadError={porchPlaces.query.error}
        onRetry={() => void porchPlaces.reread()} />}
      <Button type="button" size="wrap" className="w-full" disabled={confirm.isPending || offered.length === 0 || !placeReady} onClick={() => confirm.mutate()}>
        {confirm.isPending ? t("free.confirming") : t("free.confirmPick")}
      </Button>
      <p className="text-ds-11 text-muted-foreground">{t(trade ? TRADE_CHECKOUT_LINE : FREE_CHECKOUT_LINE)}</p>
    </div>
  );
}
