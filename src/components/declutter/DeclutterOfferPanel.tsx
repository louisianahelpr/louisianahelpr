/**
 * The buy / offer panel on someone else's live Declutter item and its card
 * step (rows 36, 53, 56-59; owner 2026-10-19: Buy now and Make an offer always
 * show; DA-11: an offer asks for a card at Send, after the amount is typed).
 * Owner 11-07 (ONE Stripe page, replacing the 10-28 two-page choice): Buy now
 * never asks for a card first. It holds the item and opens checkout, whose one
 * pay page also saves the card for later offers. Only an offer asks for a card,
 * because it is charged later. Moved out of DeclutterTradeViews.tsx unchanged (component size limit).
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useAgeGate } from "@/hooks/useAgeGate";
import { StickyActionBar, usePhoneWidth } from "@/components/ui/StickyActionBar";
import { buyNow, fetchItemHandovers, fetchMyCard, fetchMyCart, fetchMyOffers, makeOffer, startCardSave, type DeclutterItem, type DeliverySize } from "@/lib/declutter/api";
import { track, AhaEvent } from "@/lib/analytics";
import { noDeliveryWay, totalPhrase, type NoDeliveryWay } from "@/lib/declutter/pickupWords";
import { deliveryPriceCents } from "@/lib/declutter/delivery";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { refusedForItemState } from "@/lib/declutter/itemStateRefusal";
import { buyerTotalInputDollars, minOfferCents, OFFER_CHIP_PERCENTS, OFFERS_PER_ITEM_PER_DAY, offerCentsFromBuyerTotal, offerChipCents } from "@/lib/declutter/money";
import { BuyerTotal } from "./BuyerTotal";
import { oneItemTotalDollars } from "./BuyerPrice";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { afterCardFromState, cardCancelledFromState, offerAmountFromState, rememberAfterCard, type AfterCardAction } from "@/lib/declutter/afterCard";
import { DeclutterNotice } from "./declutterUi";
import { readOfferOutcome, type OfferOutcome } from "@/lib/declutter/offerOutcome";
import { checkoutLinkFor } from "@/lib/declutter/buyNowHold";
import { HoldChecking, myHoldOn, myOpenOfferOn, ReservedForYou, YourOfferBox } from "./DeclutterYourOffer";
import { dollarsInputToCents } from "@/lib/declutter/money";
import { invalidateTrades } from "./declutterLightActions";
import { Input } from "@/components/ui/input";
import { OfferSuggestion } from "./OfferSuggestion";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enOffer";
import "@/lib/i18n/enDeclutter";

// Q178 (critical-path budget, 12-12): the "What next" sheet after an offer (and the dialog code under it, ~16 KB gz)
// loads once an offer is sent, not with every cold item page.
const OfferSentWhatNext = lazy(() => import("./OfferSentWhatNext").then((m) => ({ default: m.OfferSentWhatNext })));

/**
 * Row 36, as the step INSIDE an offer (owner, 2026-10-19; owner 11-07: offers
 * only, Buy now pays on one page that saves the card): Send with no saved card
 * asks for a card here, then carries on with the offer (see afterCard.ts: on the
 * web via the return from Stripe's page, in the app on return from the in-app
 * browser). Nothing is charged by saving a card.
 */
/** NIGHT-BUYING0-7: the step's line when the member came back from the card page without saving one. */
const CARD_NOT_SAVED = "offer.cardNotSaved" as const;

function AddCardStep({ action, itemId, offerAmount, onReturned, onCancel, note }: {
  action: AfterCardAction;
  /** Said above the step's own words (back from the card page with none saved). */
  note?: string;
  itemId: string;
  /** DA-11: the amount already typed, kept across the trip to Stripe's page. */
  offerAmount?: string;
  onReturned: () => void;
  onCancel: () => void;
}) {
  const [opening, setOpening] = useState(false);
  const { t } = useLanguage();
  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4 space-y-2" role="group" aria-label={t("offer.addCard")}>
      {note && <p className="text-ds-13 text-foreground" role="status" data-card-not-saved="">{note}</p>}
      {/* Q2573 (audit 1102a): "Add a card to finish." on the first tap, before anything had started. */}
      {/* Owner 11-07: only an offer asks for a card first (Buy now's one pay page saves it), so the step names the offer. */}
      <p className="text-ds-13 font-semibold" data-card-step-title="">{t("offer.cardStepTitle")}</p>
      <p className="text-ds-11 text-muted-foreground">
        {t("offer.cardStepBody")}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          type="button"
          size="sm"
          className="w-full rounded-full"
          disabled={opening}
          onClick={async () => {
            setOpening(true);
            try {
              const url = await startCardSave();
              rememberAfterCard(itemId, action, undefined, offerAmount);
              await openExternalUrl(url, () => { setOpening(false); onReturned(); });
            } catch (err) {
              toast.error(declutterErrorMessage(err));
              setOpening(false);
            }
          }}
        >
          {opening ? t("offer.opening") : t("offer.addCard")}
        </Button>
        <Button type="button" variant="outline" size="sm" className="w-full rounded-full" onClick={onCancel}>
          {t("offer.notNow")}
        </Button>
      </div>
    </div>
  );
}

/** Back from saving a card: how long to wait for Stripe's webhook to file it, and how often to look. */
const CARD_WAIT_MS = 60_000;
/** FTU-0779: an offer's card read that is still empty after this long says Stripe is still confirming (it keeps looking). */
const CARD_SLOW_MS = 10_000;
const CARD_POLL_MS = 1_500;

/**
 * The buy / offer panel on someone else's live item (rows 36, 53, 56-59).
 * Buy now and Make an offer ALWAYS show (owner, 2026-10-19: as on Marketplace,
 * OfferUp and Mercari); with no saved card, either one goes through
 * AddCardStep and comes back to itself: Buy to its confirm, Offer to the
 * amount entry with what was typed still there. DA-11 (Declutter audit
 * 2026-10-30): Make an offer opens the amount box at once and the card is asked
 * for at Send, so nobody hands over a card before knowing what they would pay. The age, reserved and own-item gates stay as they were, and
 * the server checks every buy and offer (strikes, card, sold) on its own.
 */
/**
 * Owner 11-01 (app-wide): side-by-side buttons are ONE line with short labels. So "Buy · $37.45", not "Buy now" over
 * "$37.45 total" (four lines at 375). The figure is the checkout total (buyNowTotalCents = checkoutAmounts, the rule
 * declutter_start_checkout freezes), never the bare price (D6); owner 2026-11-20: no setup fee rides a Declutter
 * purchase. Screen readers hear "Buy now · $37.45 total".
 */
function BuyNowLabel({ priceCents, way, size }: { priceCents: number; way: NoDeliveryWay; size: DeliverySize }) {
  const { t } = useLanguage();
  // Owner pick 2 (11-08, one price story): the item's price right above (fee included, owner 11-27) is the price; the button says
  // "Buy now" and names no second figure.
  // Audit BUY-3 stays: on an item the seller offers only delivered (way "none"), the pickup price is a figure nobody can
  // pay, so the label names the least it costs delivered (a Helpr delivery of this item alone).
  if (way !== "none") return <span className="whitespace-nowrap font-semibold" data-buy-label="">{t("decl.buy.now")}</span>;
  return (
    <span className="whitespace-nowrap font-semibold" data-buy-label="">
      {/* Text nodes carry the spaces: a space at a span's edge is dropped from the accessible name. */}
      <span aria-hidden>{t("decl.buy.short")} ·</span><span className="sr-only">{t("decl.buy.now")} ·</span>{" "}
      {t("decl.buy.from")}{" "}
      <BuyerTotal
        priceCents={priceCents}
        addCents={deliveryPriceCents([size])}
        suffix={<>{" "}<span className="sr-only">{t("decl.buy.delivered")}</span></>}
      />
    </span>
  );
}

export function OfferPanel({ item, userId, askSignal = 0, footer = null }: {
  item: DeclutterItem; userId: string;
  /** AUD31-15: the Questions hint's "Make an offer" counts up; each new count opens the offer box, as the button does. */
  askSignal?: number;
  /** Owner mockup 11-01: the delivery line sits under the two buttons, inside this card. */
  footer?: ReactNode;
}) {
  const qc = useQueryClient();
  // F260q (owner 11-11): the buy bar's and notices' words from the dictionary (enDeclutter.ts / esDeclutter.ts).
  const { t } = useLanguage();
  const { underAge } = useAgeGate();
  const location = useLocation();
  const navigate = useNavigate();
  // DA-11: the amount typed before the trip to Stripe's page comes back with the member (router state, like the action).
  const [amount, setAmount] = useState(() => offerAmountFromState(location.state) ?? "");
  const [open, setOpen] = useState(() => !!offerAmountFromState(location.state));
  // Design audit r2 #16: on a phone the fixed Make offer / Buy now bar covered the open offer box's own Send offer;
  // while the box is open the bar steps aside (the dock comes back) and the box's Cancel closes it.
  const phone = usePhoneWidth();
  // Make an offer opens the box ready to type: one tap, not two (audit BUY-19).
  const offerBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) offerBox.current?.focus(); }, [open]);
  const panel = useRef<HTMLElement>(null);
  /** The action waiting for a card: shown as AddCardStep, then resumed once a card is on file. */
  const [needCard, setNeedCard] = useState<AfterCardAction | null>(null);
  /**
   * An action to carry on with once the card read shows a saved card: back
   * from Stripe's page on the web (router state set by DeclutterPage, never the
   * address) or from the in-app browser in the app.
   */
  const [resume, setResume] = useState<AfterCardAction | null>(() => afterCardFromState(location.state));
  // NIGHT-BUYING0-7: back from the card page with no card saved (they cancelled), the step opens again for the same
  // action, saying so, instead of dropping the buy with no words.
  const [cardCancelled, setCardCancelled] = useState<AfterCardAction | null>(() => cardCancelledFromState(location.state));
  // NIGHT-BUYING0-6: the server said card_required (the read said yes, or could not be read): its card step shows.
  const [serverNoCard, setServerNoCard] = useState(false);
  // NIGHT-BUYING0-3: back with a card for an offer, the typed amount waits unsent; this line says so.
  const [cardSaved, setCardSaved] = useState(false);
  // NIGHT-BUYING0-1: back from the card page the member lands at the top of the item, with "Checking for your
  // card…" (and later the card step or the offer box) below a phone's screen. Bring the panel into view.
  const showPanel = () => panel.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  // Q2564: whatever opens (the card step or the offer box) is brought into view, nearest edge, so it never sits
  // under the dock at 375.
  const stepArea = useRef<HTMLDivElement>(null);
  const stepOpen = open || !!needCard;
  useEffect(() => {
    if (stepOpen) stepArea.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [stepOpen, needCard]);
  useEffect(() => { if (resume) showPanel(); }, [resume]);
  useEffect(() => {
    // Owner 11-07: Buy now never asks for a card, so a "buy" brought back from an older card trip opens nothing.
    if (!cardCancelled || cardCancelled === "buy") return;
    setNeedCard(cardCancelled);
    showPanel();
  }, [cardCancelled]);
  /** The server refused an offer for want of a card: ask for one at the panel. True when it did. */
  const askCardIfRefused = (err: unknown) => {
    if (String((err as { message?: unknown } | null)?.message ?? "").trim() !== "card_required") return false;
    setServerNoCard(true);
    setNeedCard("offer");
    showPanel();
    return true;
  };
  // The saved card is written by Stripe's webhook, which can land a moment
  // after the member is back: while resuming, read again every CARD_POLL_MS.
  const card = useQuery({
    queryKey: ["declutter", "card", userId],
    queryFn: () => fetchMyCard(userId),
    refetchInterval: resume ? CARD_POLL_MS : false,
  });
  // Deep audit #3/#4: the buyer's own hold or open offer on this item changes what the panel says. The same reads
  // (and keys) as Buying, so they are usually already in.
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: item.status === "reserved" });
  const offers = useQuery({ queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers, enabled: item.status === "live" || item.status === "reserved" });
  // Audit 1030 DB-4: the plain total is said for a way the seller offers (the item page's ItemPickupWays reads the same key).
  const ways = useQuery({ queryKey: ["declutter", "item-handovers", item.id], queryFn: () => fetchItemHandovers(item.id) });
  const way = noDeliveryWay(ways.data);
  const myHold = myHoldOn(cart.data, item.id);
  const myOffer = myOpenOfferOn(offers.data, item.id);
  // Smart offers (20261029162620): the seller turned offers off = Buy only. An open offer of the buyer's still shows.
  const offersOff = item.accepts_offers === false;
  const minCents = minOfferCents(item.current_price_cents);
  // Audit 11-30 #6 (High): the box, its chips, its floor and its errors are all in the ONE price the page shows, fee
  // included (owner 11-27). `typed` is that figure; `cents` is the item price sent under it (offerCentsFromBuyerTotal,
  // the inverse of the fee rule), converted only here, so the seller still gets an item price and the server's checks
  // (under the price, at least half) are unchanged.
  const typed = dollarsInputToCents(amount);
  const cents = typed === null ? null : offerCentsFromBuyerTotal(typed);
  const offerProblem =
    cents === null ? t("offer.enterAmount")
      : cents >= item.current_price_cents ? t("offer.lessThanPrice")
        : cents < minCents ? t("offer.atLeast", { min: oneItemTotalDollars(minCents) })
          : null;
  // Board 79: the offer just sent, for the "What next" sheet (replaces the toast).
  const [sentCents, setSentCents] = useState<number | null>(null);
  // Mounted from the first sent offer on, so the sheet still animates closed and hands focus back.
  const [sheetLoaded, setSheetLoaded] = useState(false);
  if (sentCents !== null && !sheetLoaded) setSheetLoaded(true);
  // DEC-082: what really happened to it (the seller's automatic answers can accept or counter at once).
  const [sentOutcome, setSentOutcome] = useState<OfferOutcome>({ kind: "sent" });
  const toCheckout = checkoutLinkFor(item.seller_id);
  // DEC-062 (fix queue 1203, Q4-44): a buy or offer refused because the item is gone, taken or repriced reads the item
  // again, so the page shows that state instead of live buttons on an item that can't be bought.
  const rereadIfItemChanged = (err: unknown) => {
    if (refusedForItemState(err)) void qc.invalidateQueries({ queryKey: ["declutter", "item", item.id] });
  };
  const send = useMutation({
    mutationFn: () => makeOffer(item.id, cents as number),
    onSuccess: async (offerId) => {
      const offered = cents;
      setOpen(false);
      setAmount("");
      setCardSaved(false);
      invalidateTrades(qc);
      // DEC-082: read the buyer's offers and cart again (the same keys as Buying) and look the new offer up before the
      // sheet opens, so an automatic accept or counter is never told "the seller has 48 hours".
      const outcome = await readOfferOutcome(
        offerId,
        item.id,
        () => qc.fetchQuery({ queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers, staleTime: 0 }),
        () => qc.fetchQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, staleTime: 0 }),
      );
      setSentOutcome(outcome);
      setSentCents(offered);
    },
    onError: (err) => { rereadIfItemChanged(err); if (!askCardIfRefused(err)) toast.error(declutterErrorMessage(err)); },
  });
  // DB-5 (owner 2026-10-30): "Buy now goes straight to checkout, with no strike for backing out before paying." No
  // reserve sheet: the tap holds the item (the server's 48-hour line, needed for checkout) and opens this seller's
  // checkout in Buying, where Pay is its own press and nothing is charged before it. The button already shows the
  // pickup total; a buyer who backs out gets no strike (declutter_deadline_sweep, 20261030064929) and can Remove it.
  // Owner 11-07: no card is needed first (declutter_buy_now, 20261107174801); checkout's one pay page saves the card.
  const buy = useMutation({
    mutationFn: () => buyNow(item.id, item.current_price_cents),
    onSuccess: () => {
      invalidateTrades(qc);
      navigate(checkoutLinkFor(item.seller_id));
    },
    onError: (err) => { rereadIfItemChanged(err); toast.error(declutterErrorMessage(err)); },
  });

  const confirmBuy = () => {
    if (!buy.isPending) buy.mutate();
  };
  const run = (action: AfterCardAction) => {
    if (action === "buy") confirmBuy();
    else setOpen(true);
  };
  const tap = (action: AfterCardAction) => {
    setResume(null);
    setNeedCard(null);
    // DA-11: the amount comes first; the card is asked for at Send (sendOffer).
    if (action === "offer") {
      track(AhaEvent.DeclutterOfferStarted, { item_id: item.id }); // flow audit 11-23 (A2)
      setOpen(true);
      return;
    }
    // Owner 11-07 (ONE Stripe page): Buy now holds the item and opens checkout with or without a saved card.
    run(action);
  };
  // DA-11: Send with no saved card asks for one here and keeps the typed amount. A failed card read does not block:
  // the server checks the card itself and says so.
  const sendOffer = () => {
    if (offerProblem || send.isPending) return;
    if (card.data || card.isError) send.mutate();
    else setNeedCard("offer");
  };
  // AUD31-15: "Make an offer" in the Questions hint opens the same box (or your offer's box) and brings it into view.
  useEffect(() => {
    // DEC-046: a reserved item or an under-age member has no offer box to open; no false DeclutterOfferStarted.
    if (askSignal === 0 || offersOff || item.status !== "live" || underAge) return;
    if (myOffer) setOpen(true);
    else tap("offer");
    showPanel();
    // Only a new tap of the hint; `tap` and the offer reads change every render.
  }, [askSignal]);

  // The action came back in the router state: drop it from history so a
  // reload or Back never replays it.
  useEffect(() => {
    if (afterCardFromState(location.state) || cardCancelledFromState(location.state) || offerAmountFromState(location.state)) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    }
  }, []);

  // Back from saving a card: as soon as the read shows it, carry on with the
  // action the member started.
  const hasCard = !!card.data;
  useEffect(() => {
    if (!resume || !hasCard) return;
    setResume(null);
    setNeedCard(null);
    if (item.status === "live" && !underAge) {
      if (resume === "offer") {
        setCardSaved(true);
        showPanel();
      }
      run(resume);
    }
  }, [resume, hasCard]);
  // No card after CARD_WAIT_MS (they closed Stripe's page, or it failed):
  // stop waiting and show the card step again for the same action.
  useEffect(() => {
    if (!resume) return;
    const t = window.setTimeout(() => {
      setResume(null);
      // Owner 11-07: only an offer has a card step to open again.
      setNeedCard(resume === "offer" ? resume : null);
      showPanel();
    }, resume === "offer" ? CARD_WAIT_MS : CARD_SLOW_MS);
    return () => window.clearTimeout(t);
  }, [resume]);
  // FTU-0779: a slow webhook is not "no card". After CARD_SLOW_MS the member is told we are still confirming, and the
  // read keeps going (the timer above gives up at CARD_WAIT_MS); the card step does not open on top of a card in flight.
  const [slowCard, setSlowCard] = useState(false);
  useEffect(() => {
    setSlowCard(false);
    if (resume !== "offer") return;
    const slow = window.setTimeout(() => setSlowCard(true), CARD_SLOW_MS);
    return () => window.clearTimeout(slow);
  }, [resume]);

  const showCardStep = !!needCard && !resume && (!card.isError || serverNoCard);
  // Back from Stripe's page: the Send press comes once the card is in.
  const checkingCard = !!resume && !hasCard && !card.isError;

  const cardStep = (action: AfterCardAction) => (
    <AddCardStep
      action={action}
      itemId={item.id}
      offerAmount={action === "offer" ? amount.trim() : undefined}
      onReturned={() => {
        setCardCancelled(null);
        setResume(action);
        setNeedCard(null);
        void card.refetch();
      }}
      onCancel={() => { setNeedCard(null); setCardCancelled(null); }}
      note={cardCancelled === action ? t(CARD_NOT_SAVED) : undefined}
    />
  );

  // Until the cart read is in, say nothing yet: "Someone is buying" would flash before "Reserved for you".
  if (item.status === "reserved" && cart.isLoading) return <HoldChecking />;
  if (item.status === "reserved" && myHold) {
    return <ReservedForYou line={myHold} free={false} />;
  }
  if (item.status === "reserved") {
    // DEC-069: the buyer's own offer that the hold paused is told it comes back (the server reopens it if the hold runs out).
    const paused = offers.data?.find((o) => o.item_id === item.id && o.my_side === "buyer" && o.status === "voided" && o.close_reason === "hold") ?? null;
    return (
      <DeclutterNotice title={t("decl.buy.someoneBuying")}>
        {t("decl.buy.someoneBuyingBody")}
        {paused && <span className="mt-1 block" data-offer-on-hold="">{t("decl.buy.offerOnHold", { amount: oneItemTotalDollars(paused.amount_cents) })}</span>}
      </DeclutterNotice>
    );
  }
  if (underAge) {
    return <DeclutterNotice tone="warn" title={t("decl.buy.underAge")} />;
  }
  return (
    // F119: lg:contents lifts the panel's children into the item column, so the pinned buy bar can stay in view the
    // whole length of the column (a sticky box never leaves its parent).
    <section ref={panel} tabIndex={-1} className="space-y-3 scroll-mt-4 focus:outline-none lg:contents" aria-label={t("decl.buy.bar")}>
      {/* Owner pick 1 (11-08, replacing 11-07's stacked buttons): ONE sticky bar with Make offer and Buy now, the one
          primary on the right. Fixed on the bottom edge of a phone (the dock yields), in the page on a wider screen.
          Message moved to the seller row (DeclutterItemView). Offers off: Buy now alone; an offer already sent: "Your
          offer" in Make offer's place. */}
      {/* F119 (UI audit 11-09): on a computer the pair stays pinned while the description and questions scroll. */}
      {/* Owner 11-14 (Depop/Vinted audit item 9): 44px buttons in the phone bar (size wrapBar), 56px wider. */}
      <StickyActionBar label={t("decl.buy.bar")} data-declutter-buybar="" spacer={false} pinWide active={!(open && phone)}>
        {myOffer ? (
          <Button type="button" variant="outline" size="wrapBar" className="whitespace-nowrap rounded-full px-3 font-semibold"
            onClick={() => panel.current?.querySelector("[data-your-offer]")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
            {t("decl.buy.yourOffer")}
          </Button>
        ) : offersOff ? null : (
          <Button
            type="button"
            variant="outline"
            size="wrapBar"
            className="whitespace-nowrap rounded-full px-3 font-semibold"
            aria-expanded={open}
            disabled={offers.isLoading}
            onClick={() => (open ? setOpen(false) : tap("offer"))}
          >
            <span data-offer-label="">{t("decl.buy.makeOffer")}</span>
          </Button>
        )}
        {/* ONE primary at a time (audit #47): while the card step asks for a card, "Add a card" is the primary
            and Buy now steps back to an outline. */}
        <Button
          type="button"
          size="wrapBar"
          variant={showCardStep ? "outline" : undefined}
          className="rounded-full px-3"
          disabled={buy.isPending}
          onClick={() => tap("buy")}
        >
          <BuyNowLabel priceCents={item.current_price_cents} way={way} size={item.delivery_size} />
        </Button>
      </StickyActionBar>
      {/* Q2564 (Auditor 1, audit 1102a): the card step and the offer box open HERE, right under the buttons, and the
          panel's footer (the delivery line) right after them, as before; at 375 they used to open below that table, behind the
          dock, so a press on Buy or Offer showed nothing. A tap also brings the opened step into view. */}
      <div ref={stepArea} className="space-y-3 scroll-mb-28" data-offer-step-area="">
      {open && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            sendOffer();
          }}
        >
          {cardSaved && <p role="status" className="text-ds-13 font-medium" data-card-saved="">{t("offer.cardSaved")}</p>}
          <div className="flex items-center justify-between gap-3" data-offer-head="">
            <label htmlFor="declutter-offer" className="text-ds-13 font-medium">{t("decl.buy.yourOffer")}</label>
            <Button type="button" variant="link" size="sm" className="-my-3 shrink-0 px-2 text-ds-14 font-semibold text-[hsl(var(--sage-ink))]"
              data-offer-close="" onClick={() => setOpen(false)}>
              {t("offer.close")}
            </Button>
          </div>
          {/* Owner 11-07 (Vinted review): quick chips, "10% off" and "20% off" the price (shown only where the server would
              take them: at least half the price, under the price), and Custom, the amount field below. Design audit r2
              #16: three stacked lines in a pill read squeezed; they are rounded-2xl tiles. */}
          <div role="radiogroup" aria-label={t("offer.quickAmounts")} className="grid grid-cols-3 gap-2" data-offer-chips="">
            {OFFER_CHIP_PERCENTS.map((pct) => {
              const chip = offerChipCents(item.current_price_cents, pct);
              if (chip === null) return null;
              return (
                // Owner 11-27 (polish audit #2, "One price, fee included"): the tile shows ONE price, what the buyer would
                // pay with the fee in it (the item page's figure is the same kind), no second "incl. fee" line. The bill
                // under the field still itemizes the offer and the total. Display only: the offer sent is still `chip`.
                <ChoicePill key={pct} selected={cents === chip} data-offer-chip={pct} aria-label={t("offer.chipAmountAria", { total: oneItemTotalDollars(chip) })}
                  className="flex-col justify-center rounded-2xl px-2 py-1 leading-tight" onClick={() => setAmount(buyerTotalInputDollars(chip))}>
                  <span>{t("offer.chipLabel")}</span>
                  <span className="block text-ds-13 font-bold tabular-nums" data-offer-chip-amount="">{oneItemTotalDollars(chip)}</span>
                </ChoicePill>
              );
            })}
            <ChoicePill selected={amount.trim() !== "" && !OFFER_CHIP_PERCENTS.some((p) => offerChipCents(item.current_price_cents, p) === cents)}
              data-offer-chip="custom" className="justify-center rounded-2xl px-2" onClick={() => { setAmount(""); offerBox.current?.focus(); }}>
              {t("offer.custom")}
            </ChoicePill>
          </div>
          {/* Q2471 (2): Claude's suggested amount, one tap to fill the box. */}
          <OfferSuggestion itemId={item.id} priceCents={item.current_price_cents} onUse={(c) => setAmount(buyerTotalInputDollars(c))} />
          {/* Area 05 #12 (11-18): a "$" in the field, as the counter box has, and a wrong amount marked invalid. */}
          <div className="relative min-w-0" data-offer-field="">
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ds-13 font-semibold text-muted-foreground">$</span>
            <Input
              id="declutter-offer"
              ref={offerBox}
              inputMode="decimal"
              className="w-full min-w-0 pl-6"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={t("offer.customPlaceholder", { min: oneItemTotalDollars(minCents) })}
              aria-describedby="declutter-offer-help"
              aria-invalid={amount.trim() && offerProblem ? true : undefined}
            />
          </div>
          {cents !== null && !offerProblem && (
            // Board 67: what the buyer would pay if the seller says yes, from the same fee rule as Buy now and
            // checkout (buyNowTotalCents = checkoutAmounts for one item, pickup). Delivery is added at checkout.
            <dl className="space-y-1 rounded-[20px] border border-border bg-background p-3 text-ds-14" data-offer-bill="">
              {/* Audit 11-30 #6: no pre-fee "Your offer $22.50" row over a $24.33 box; the box is the offer. */}
              <div className="flex items-baseline justify-between gap-3">
                <dt className="font-bold text-foreground">{t("offer.youPayIfYes")}</dt>
                <dd className="text-right text-ds-18 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]"><BuyerTotal priceCents={cents} /><span className="block whitespace-nowrap text-right text-ds-12 font-medium text-muted-foreground" data-offer-incl-fee="">{t("offer.inclFee")}</span></dd>
              </div>
              {/* lh-money-escrow re-review #2: a ceiling. Accepting charges the lower of the offer and the price now,
                  and more items from this seller share one 70¢. Delivery, if chosen, is added at checkout. */}
              <p className="text-ds-12 text-muted-foreground">{t("offer.atMost", { phrase: totalPhrase(way) })}</p>
            </dl>
          )}
          <p id="declutter-offer-help" className={`text-ds-11 ${amount.trim() && offerProblem ? "font-medium text-[hsl(var(--destructive-ink))]" : "text-muted-foreground"}`} data-offer-help="">
            {amount.trim() && offerProblem
              ? offerProblem
              : t("offer.help")}
          </p>
          {/* VD2 item 3 (owner 12-12): the server's daily limit (B27), said before the buyer is turned away. */}
          <p className="text-ds-12 text-muted-foreground" data-offer-daily-limit="">{t("vd2.offer.dailyLimit", { n: OFFERS_PER_ITEM_PER_DAY })}{" "}
            {/* FTU-1064: how holds, offers and refunds work, one tap away from the offer box (above the button). */}
            <Link to="/help#faq-declutter" data-buying-how="" className="font-semibold text-foreground underline underline-offset-2">{t("offer.howBuying")}</Link>
          </p>
          {/* Owner 11-07: ONE offer button, under the total. */}
          <Button
            type="submit"
            size="wrap"
            variant={needCard === "offer" ? "outline" : undefined}
            className="w-full rounded-full px-3"
            disabled={send.isPending || !!offerProblem || card.isLoading || checkingCard}
          >
            {t("offer.send")}
          </Button>
        </form>
      )}
      {showCardStep && needCard === "offer" && cardStep("offer")}
      </div>
      {footer}
      {myOffer && <div data-your-offer=""><YourOfferBox offer={myOffer} onChange={() => setOpen(true)} /></div>}
      {offersOff && !myOffer && <p className="text-ds-11 text-muted-foreground" data-offers-off="">{t("decl.buy.offersOff")}</p>}
      {/* LEAD-ITEM-PAGE-LAYOUT (owner 2026-10-31): no reassurance lines under the buttons; the card step says when the card is charged. */}
      {card.isError && (
        <ErrorState variant="inline" title={t("offer.cardCheckFailed")} body={declutterErrorMessage(card.error)} onRetry={() => void card.refetch()} />
      )}
      {checkingCard && (
        <p role="status" className="text-ds-13 text-muted-foreground">{slowCard ? t("offer.stillConfirming") : t("offer.checkingCard")}</p>
      )}
      {sheetLoaded && (
        <Suspense fallback={null}>
          <OfferSentWhatNext way={way} cents={sentCents} returnFocusTo={panel} outcome={sentOutcome}
            onClose={() => setSentCents(null)}
            onBrowse={() => { setSentCents(null); navigate("/declutter"); }}
            onCheckout={() => { setSentCents(null); navigate(toCheckout); }}
            onAnswer={(offerId) => { setSentCents(null); navigate(`/declutter?tab=buying&offer=${offerId}`); }} />
        </Suspense>
      )}
    </section>
  );
}
