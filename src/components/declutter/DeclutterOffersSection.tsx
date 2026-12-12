/**
 * Declutter offers (split from DeclutterTradeViews.tsx, componentSizeRatchet, batch 1030e): "Offers on your items"
 * (side="seller", the Selling tab) and "Your offers" (side="buyer", the Buying tab), each offer a card with
 * accept / decline / counter. Every rule is enforced by the server (20261014210518); the app only explains it.
 */
import { NextStep } from "@/components/ui/NextStep";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { noDeliveryWay, totalPhrase } from "@/lib/declutter/pickupWords";
import { cancelSaverOffer, fetchItemHandovers, fetchMyCart, fetchMyLastOfferCents, fetchMyOffers, respondOffer, type CartLine, type MyOffer } from "@/lib/declutter/api";
import { offerBucket, underChip } from "@/lib/declutter/buyingBucket";
import { offerLive } from "@/lib/declutter/tabs";
import { acceptedOutcome, offerPastDue } from "@/lib/declutter/offerAcceptedOutcome";
import { fetchBundleRule } from "@/lib/declutter/bundle";
import { useAuthReady } from "@/hooks/useAuthReady";
import type { OrderBucket } from "./OrderSteps";
import { closeWanted } from "@/lib/declutter/wanted";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { sellerErrorMessage } from "@/lib/declutter/sellerErrors";
import { formatPrice } from "@/lib/declutter/distance";
import { dollarsInputToCents, offerCentsFromBuyerTotal } from "@/lib/declutter/money";
import { oneItemTotalCents, oneItemTotalDollars } from "./BuyerPrice";

/**
 * Audit 11-30 #6/#38 (owner 11-27, "One price, fee included"): the BUYER sees every offer figure as the price they would
 * pay with the fee in it ($25.90, not $24), and types a counter the same way; the seller keeps seeing item prices (what
 * they keep). Display and typing only: the server gets an item price (offerCentsFromBuyerTotal), as before.
 */
const shownFor = (side: MyOffer["my_side"], cents: number) => (side === "buyer" ? oneItemTotalDollars(cents) : formatPrice(cents));
/** The item price a typed counter sends: the buyer types the fee-included figure, the seller an item price. */
const counterSendCents = (side: MyOffer["my_side"], typed: number | null) => (typed === null ? null : side === "buyer" ? offerCentsFromBuyerTotal(typed) : typed);
import { BuyerTotal } from "./BuyerTotal";
import { NoSellerOffers, SectionHeading } from "./DeclutterTabParts";
import { ChevronDown } from "lucide-react";
import { GOOD_NEWS_NOTE } from "./goodNews";
import { deadlineWords, orderWhen, timeLeft } from "@/lib/declutter/timeLeft";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { invalidateTrades } from "./declutterLightActions";
import { useLinkedOffer, useScrollToLinkedOrder } from "./useLinkedOrder";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import "@/lib/i18n/enDeclOffers";
import "@/lib/i18n/enOfferCards";
import "@/lib/i18n/enDeclTop5";
import { isSaverOffer } from "@/lib/declutter/sellerTools";
import { answerReturnFromState } from "@/lib/declutter/afterCard";
import { BundleCardStep } from "./BundleCardStep";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

/** Every Declutter read refetches after a trade (offers, cart, orders). */


/**
 * The counter box's example (audit 1030 DC-12: it was a hard-coded "30" on every offer, whatever the numbers). The
 * seller sees whole dollars halfway between the buyer's offer and the price now, the usual place to meet. The buyer
 * answering a counter sees none: the row doesn't carry their earlier offer, so any number would be made up.
 */
const counterExample = (o: MyOffer) =>
  o.my_side === "seller" ? String(Math.round((Math.min(o.amount_cents, o.current_price_cents) + o.current_price_cents) / 200)) : undefined;

/**
 * NIGHT-SELL-offers,sale-4: the counter box took any number ($1 and $99 on a $45 item) and said nothing. The range is
 * the server's (declutter_respond_offer, 20261029162620): at least $1 and at most the price now; a buyer's at least half
 * the price now; never the amount already on the table (that is Accept).
 */
function counterRange(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">): { min: number; max: number } {
  // Audit 11-10 F355: inside the server's range, a counter also has to MOVE the other way: the seller's above the
  // buyer's offer on the table, the buyer's below the seller's counter (a price equal to it is Accept, one past it is
  // nonsense: "$10" to someone who already offered $13.50).
  const serverMin = o.my_side === "buyer" ? Math.max(100, Math.ceil(o.current_price_cents / 2)) : 100;
  const serverMax = o.current_price_cents;
  const min = o.my_side === "seller" ? Math.min(serverMax, Math.max(serverMin, o.amount_cents + 1)) : serverMin;
  const max = o.my_side === "buyer" ? Math.max(min, Math.min(serverMax, o.amount_cents - 1)) : serverMax;
  return { min, max };
}

/**
 * Area 06 M8 (11-18): the range as it is SAID, in whole dollars inside the real one ("Between $33 and $40", not
 * "$32.01"). Display only: counterProblem still checks the exact range the server takes.
 */
function shownRange(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">): { min: string; max: string } {
  const range = counterRange(o);
  // Audit 11-30 #38: the buyer's range is said in the fee-included figures they type.
  const min = o.my_side === "buyer" ? oneItemTotalCents(range.min) : range.min;
  const max = o.my_side === "buyer" ? oneItemTotalCents(range.max) : range.max;
  const minW = Math.ceil(min / 100) * 100;
  const maxW = Math.floor(max / 100) * 100;
  return minW <= maxW ? { min: formatPrice(minW), max: formatPrice(maxW) } : { min: formatPrice(min), max: formatPrice(max) };
}

/** Why a typed counter can't be sent, in words; null when it can. */
function counterProblem(o: Pick<MyOffer, "my_side" | "current_price_cents" | "amount_cents">, cents: number | null): string | null {
  if (cents === null) return null;
  // lh-money-escrow note (11-30): a buyer's typed figure under the fixed 70c converts to a $0 item price; say the range.
  if (cents === 0) return tr("dof.mustBeBetween", shownRange(o));
  const { min, max } = counterRange(o);
  if (o.my_side === "seller" && cents <= o.amount_cents && cents >= 100) return tr("dof.alreadyOffered", { amount: formatPrice(o.amount_cents) });
  if (o.my_side === "buyer" && cents >= o.amount_cents && cents <= o.current_price_cents) return tr("dof.askingLess", { amount: oneItemTotalDollars(o.amount_cents) });
  if (cents < min || cents > max) return tr("dof.mustBeBetween", shownRange(o));
  return null;
}

/** An ended offer's chip: dof.st.<status> (Waiting, Accepted, Declined, Expired, Taken back, went to someone else). */
const offerStatusWords = (status: MyOffer["status"]) => tr(`dof.st.${status}` as MsgKey);

/**
 * DEC-085: a voided offer says why it closed (paused, taken down, on hold, a block...), never "Item went to someone
 * else" for all of them. The seller's own pause or take-down reads "You ..."; an older row with no reason keeps the old words.
 */
export function offerChipWords(o: Pick<MyOffer, "status" | "my_side" | "close_reason">): string {
  const why = o.status === "voided" ? o.close_reason : null;
  if (!why) return offerStatusWords(o.status);
  if (o.my_side === "seller" && (why === "paused" || why === "taken_down")) return tr(`dof.st.voidedYou.${why}` as MsgKey);
  // DEC-088: closed because this offer's own buyer took the item (Buy now, a bundle or a trade).
  if (o.my_side === "seller" && why === "own_hold") return tr("dof.st.voidedSeller.own_hold");
  return tr(`dof.st.voided.${why}` as MsgKey);
}

const noop = () => {};

/**
 * FTUD-137: where a buyer's Accept goes next: the checkout of the seller whose cart line now holds this item (the same
 * link AcceptedOfferNext's Check out uses), or Buying when the line is not in the cart read yet.
 */
export function checkoutLinkAfterAccept(cart: readonly Pick<CartLine, "item_id" | "my_side" | "status" | "seller_id">[] | undefined, itemId: string): string {
  const line = (cart ?? []).find((l) => l.item_id === itemId && l.my_side === "buyer" && l.status === "in_cart" && l.seller_id);
  return line ? `/declutter?tab=buying&checkout=${encodeURIComponent(line.seller_id as string)}` : "/declutter?tab=buying";
}

/**
 * Audit 11-10 F359: an accepted offer said only "Accepted" on both sides. Its line in the cart (the cart read and key
 * the item page uses) says what is next: the buyer checks out by the line's deadline, the seller waits on the payment.
 * Nothing while the cart read is out or the line has moved on (paid: the order card says the rest).
 */
function AcceptedOfferNext({ o }: { o: MyOffer }) {
  const { t } = useLanguage();
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  const line = (cart.data ?? []).find((l) => l.item_id === o.item_id && l.my_side === o.my_side && l.status === "in_cart") ?? null;
  if (!line) return null;
  if (o.my_side === "buyer") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2" data-accepted-next="buyer">
        <p className="text-ds-13 text-foreground">{t("dof.inCart", { when: orderWhen(line.checkout_by) })}</p>
        <Button asChild size="sm"><Link to={`/declutter?tab=buying&checkout=${line.seller_id ?? ""}`}>{t("dof.checkOut")}</Link></Button>
      </div>
    );
  }
  return <p className="text-ds-13 text-foreground" data-accepted-next="seller">{t("dof.waitPay", { when: orderWhen(line.checkout_by) })}</p>;
}

/**
 * Area 05 #16 (design audit 11-18): an accepted offer whose checkout time ran out (its cart line went "missed") still
 * read "Accepted". It reads "Expired", muted. Words only: the offer and the cart line are the server's (no money here).
 */
type LapseCartLine = Pick<CartLine, "item_id" | "my_side" | "status">;
export function offerLapsed(o: Pick<MyOffer, "status" | "item_id" | "my_side">, cart: readonly LapseCartLine[] | undefined): boolean {
  if (o.status !== "accepted" || !cart) return false;
  const mine = cart.filter((l) => l.item_id === o.item_id && l.my_side === o.my_side);
  return mine.length > 0 && mine.every((l) => l.status === "missed");
}

function OfferStatusChip({ o }: { o: MyOffer }) {
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: o.status === "accepted" });
  const lapsed = offerLapsed(o, cart.data);
  const outcome = acceptedOutcome(o, cart.data);
  const ended = outcome === "letGo" || outcome === "tookDown";
  const words = ended ? tr(`dof.st.${outcome}.${o.my_side}` as MsgKey)
    : lapsed ? tr("dof.st.lapsed")
      : offerPastDue(o) ? tr("dof.st.expired")
        : offerChipWords(o);
  return (
    <span className={`inline-flex rounded-full bg-muted px-2.5 py-1 text-ds-11 font-medium${lapsed || ended || offerPastDue(o) ? " text-muted-foreground" : ""}`} data-offer-lapsed={lapsed ? "" : undefined} data-offer-ended-accept={ended ? outcome : undefined}>
      {words}
    </span>
  );
}

function OfferRow({ o, linked = false, closed = false }: { o: MyOffer; linked?: boolean; closed?: boolean }) {
  const qc = useQueryClient(), navigate = useNavigate();
  const { t } = useLanguage();
  // Q2660: the offer a notice opened scrolls into view and takes focus, once.
  const rowRef = useRef<HTMLLIElement>(null);
  useScrollToLinkedOrder(rowRef, linked, noop);
  const [counter, setCounter] = useState("");
  const [countering, setCountering] = useState(false);
  // NIGHT-SELL-offers,sale-4: opening the box puts the cursor in it (no second tap for the keyboard).
  const counterBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (countering) counterBox.current?.focus(); }, [countering]);
  // Area 06 M8 (11-18): the box opened empty with a pale example and a grey Send, so it looked off. It opens with the
  // example as a real value the seller can send or change.
  const openCounter = () => {
    if (!countering && !counter) setCounter(counterExample(o) ?? "");
    setCountering((v) => !v);
  };
  const counterCents = counterSendCents(o.my_side, dollarsInputToCents(counter));
  const counterBad = counterProblem(o, counterCents);
  // Accept asks in the app, never window.confirm (lead 2026-10-28, DeclutterConfirmSheet).
  const [accepting, setAccepting] = useState(false);
  // Audit 1d D4-9: "Say no" asks first too; it ends the offer for good.
  const [declining, setDeclining] = useState(false);
  // BUY-10 (buying audit 10-30 #10): "Take back my offer" ended it in one tap; it asks first, like Say no.
  const [withdrawing, setWithdrawing] = useState(false);
  // BUY-29 (lead decision 10-31): after accepting a reply to their Wanted post, the buyer is asked whether to close it
  // (the owner prefers asking over a silent change). Only the poster's own row carries the open post's id (20261031095146).
  const [askClose, setAskClose] = useState(false);
  // DEC-077: the buyer's Accept with no card on file (declutter_respond_offer raises card_required) opens the shared card
  // step under the card, never a bare toast. Back from Stripe's page (afterCard.ts "answer") to this linked card,
  // Accept opens again when the card saved, and the step again (saying so) when it did not.
  const answerReturn = useLocation().state;
  const [needCard, setNeedCard] = useState<false | "ask" | "notSaved">(false);
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !linked || o.my_side !== "buyer") return;
    const back = answerReturnFromState(answerReturn);
    if (!back) return;
    resumed.current = true;
    if (back === "saved") setAccepting(true);
    else setNeedCard("notSaved");
  }, [answerReturn, linked, o.my_side]);
  const wantedId = o.my_side === "buyer" ? o.open_wanted_id ?? null : null;
  const close = useMutation({
    mutationFn: (id: string) => closeWanted(id),
    onSettled: () => setAskClose(false),
    onSuccess: () => { toast(t("dof.wantedClosed")); invalidateTrades(qc); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const act = useMutation({
    mutationFn: (v: { action: "accept" | "decline" | "counter" | "withdraw"; cents?: number }) => respondOffer(o.offer_id, v.action, v.cents ?? null),
    onSettled: () => { setAccepting(false); setDeclining(false); setWithdrawing(false); },
    onSuccess: (res) => {
      setCountering(false);
      setCounter("");
      toast(
        res === "accepted" ? (o.my_side === "buyer" ? t("dof.acceptedBuyer") : t("dof.acceptedSeller"))
          : res === "countered" ? t("dof.countered")
            : res === "withdrawn" ? t("dof.withdrawn")
              : t("dof.declined"),
      );
      invalidateTrades(qc);
      if (res === "accepted" && wantedId) setAskClose(true);
      // FTUD-137: a buyer who accepts goes straight to checkout (24 hours to pay); with the Wanted question open, the
      // question stays and the toast carries the way there.
      if (res === "accepted" && o.my_side === "buyer") {
        void qc.fetchQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, staleTime: 0 })
          .then((cart) => checkoutLinkAfterAccept(cart, o.item_id), () => "/declutter?tab=buying")
          .then((to) => (wantedId ? toast(t("dof.goCheckoutHint"), { action: { label: t("dof.checkOut"), onClick: () => navigate(to) } }) : navigate(to)));
      }
    },
    onError: (err, v) => {
      if (o.my_side === "buyer" && v.action === "accept" && String((err as { message?: unknown } | null)?.message ?? "").trim() === "card_required") {
        setNeedCard("ask");
        return;
      }
      toast.error(o.my_side === "seller" ? sellerErrorMessage(err) : declutterErrorMessage(err));
    },
  });
  const myTurn = offerLive(o) && o.awaiting === o.my_side;
  const pastDue = offerPastDue(o);
  const underFloor = o.my_side === "seller" && myTurn && o.floor_price_cents !== null && o.floor_price_cents < o.current_price_cents && o.amount_cents < o.floor_price_cents;
  // D4-3: a seller's answer to the buyer's Wanted post (stored as a seller counter) is a reply, never "their counter".
  const wantedReply = o.from_wanted === true && o.my_side === "buyer";
  // DEC-428: the same thread on the seller's side is their answer to someone's Wanted, never a stray offer on the item.
  const wantedAnswer = o.from_wanted === true && o.my_side === "seller";
  // Declutter top 5 #1 (owner 11-19): the seller's offer to the people who saved the item is its own, never "their counter".
  const saverOffer = isSaverOffer(o);
  // What accepting really sells for: least(offer, price now) (live declutter_respond_offer -> declutter_take_item).
  const takeCents = Math.min(o.amount_cents, o.current_price_cents);
  // Audit 1030 DB-4: the counter's plain total is said for a way the seller offers (the item page's read and key).
  // DEC-107: a bundle discount (the seller's own rule) can come off an accepted price when the buyer checks out a second item.
  const { user: self } = useAuthReady();
  const rule = useQuery({ queryKey: ["declutter", "bundle-rule", self?.id], queryFn: () => fetchBundleRule(self?.id as string), enabled: myTurn && o.my_side === "seller" && !!self?.id });
  const bundlePct = typeof rule.data === "number" && rule.data > 0 ? rule.data : null;
  const ways = useQuery({ queryKey: ["declutter", "item-handovers", o.item_id], queryFn: () => fetchItemHandovers(o.item_id), enabled: myTurn && o.my_side === "buyer" });
  // FTUD-135: a seller's counter shows what the buyer offered first ("You offered $27"), read from the offer's events.
  const theirCounter = o.my_side === "buyer" && o.awaiting === "buyer" && !wantedReply && !saverOffer;
  const myLast = useQuery({ queryKey: ["declutter", "my-last-offer", o.offer_id, o.counter_count], queryFn: () => fetchMyLastOfferCents(o.offer_id), enabled: theirCounter && o.status === "open" });
  const youOffered = theirCounter && typeof myLast.data === "number" && myLast.data !== o.amount_cents ? myLast.data : null;
  return (
    // Boards 68-70: the offer as a card (Declutter has no pre-purchase chat): the amount in money ink with who set it,
    // the asking price, whose turn it is, and what the answer means in money, from the real rules. Audit 11-10 F359a: a
    // closed offer (in the fold) sits on the muted card ground, so it reads as finished next to the live ones.
    <li ref={rowRef} tabIndex={linked ? -1 : undefined} className={`scroll-mt-3 rounded-[20px] border border-border p-4 space-y-2.5 ${closed ? "bg-muted/50" : "bg-card"}`} data-offer-row="" data-closed-offer={closed ? "" : undefined} data-linked-offer={linked ? "" : undefined}>
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          {wantedReply && <p className="text-ds-12 font-semibold text-[hsl(var(--sage-ink))]" data-wanted-reply="">{t("dof.wantedReply")}</p>}
          {wantedAnswer && <p className="text-ds-12 font-semibold text-[hsl(var(--sage-ink))]" data-wanted-answer="">{t("dof.yourWantedAnswer")}</p>}
          {saverOffer && <p className="text-ds-12 font-semibold text-[hsl(var(--sage-ink))]" data-saver-offer-card="">{t("dt5.so.cardWhy")}</p>}
          {/* Audit 1110 F408: an offer title wraps to two lines instead of an ellipsis at 375 / Bigger text. */}
          {/* Review of audit 12-1 #142: line-clamp's overflow clip sits on an inner span, never on the link-standard
              link itself, or it would clip the link's own 44px ::before back to the text box. */}
          <Link to={`/declutter/item/${o.item_id}`} className="link-standard block text-ds-15 font-semibold leading-snug" title={o.item_title}><span className="line-clamp-2 break-words">{o.item_title}</span></Link>
          {/* Audit 1110 F356 (owner 11-11): the seller sees who made the offer, first name + last initial only. */}
          {o.my_side === "seller" && o.buyer_display && <p className="text-ds-13 text-foreground" data-offer-buyer="">{t("dof.from", { name: o.buyer_display })}</p>}
          <p className="text-ds-13 text-muted-foreground">{t("dof.priceNow", { price: shownFor(o.my_side, o.current_price_cents) })}</p>
        </div>
        <div className="shrink-0 text-right">
          {/* Spec v2 §1.1: amounts wear the money ink. */}
          <p className="text-ds-20 font-bold leading-tight tabular-nums text-[hsl(var(--burnt-sienna))]">{shownFor(o.my_side, o.amount_cents)}</p>
          <p className="text-ds-12 text-muted-foreground">
            {o.awaiting === o.my_side ? (o.my_side === "seller" ? t("dof.theirOffer") : wantedReply ? t("dof.theirPrice") : saverOffer ? t("dt5.so.cardTag") : t("dof.theirCounter")) : o.my_side === "buyer" ? t("dof.yourOffer") : t("dof.yourPrice")}
          </p>
          {youOffered !== null && <p className="text-ds-12 text-muted-foreground tabular-nums" data-offer-you-offered="">{t("dof.youOffered", { amount: shownFor("buyer", youOffered) })}</p>}
        </div>
      </div>
      {(o.status !== "open" || pastDue) && (
        <OfferStatusChip o={o} />
      )}
      {o.status === "accepted" && <AcceptedOfferNext o={o} />}
      {/* Board 160: an offer that ended unpaid never charged anything (offers charge only at checkout). The item page says
          whether it can still be bought; this card does not know, so it never promises "Offer again". */}
      {o.my_side === "buyer" && (o.status === "declined" || o.status === "expired") && (
        <p className="text-ds-13 text-muted-foreground" data-offer-ended="">
          {t("dof.nothingCharged")}{" "}
          <Link to={`/declutter/item/${o.item_id}`} className="font-semibold text-foreground underline underline-offset-2">{t("dof.seeItem")}</Link>
        </p>
      )}
      {underFloor && <p className="text-ds-11 text-amber-700 dark:text-amber-300">{t("dof.underFloor", { price: formatPrice(o.floor_price_cents as number) })}</p>}
      {o.status === "open" && !pastDue && (
        // The shared next-step line (owner 11-01 12:02 PM, "Next: <what> · <deadline>"; replaces lead 10-28's "Your turn to
        // answer. 3 hours left."): the viewer's move, or who it waits on, with the time left.
        <NextStep
          className="!text-ds-13"
          value={myTurn
            ? { who: "you", text: t("dof.answerOffer"), by: deadlineWords(o.respond_by) }
            : { who: "them", text: o.my_side === "buyer" ? t("dof.waitSeller") : t("dof.waitBuyer"), by: timeLeft(o.respond_by) }}
        />
      )}
      {myTurn && o.my_side === "seller" && (
        // Sellers keep the whole price (spec v2 §9.11). Members never see a fee name or number (owner 2026-10-25).
        // Good news, so the sage tint, not the rust one problems use (audit 1030 DC-13).
        <p className={GOOD_NEWS_NOTE} data-offer-note="" data-tone="good">
          {t("dof.keepA")}<strong className="tabular-nums">{formatPrice(takeCents)}</strong>{bundlePct ? t("dof.keepBundle", { n: bundlePct }) : t("dof.keepB")}
        </p>
      )}
      {myTurn && o.my_side === "buyer" && (
        // Board 70: what accepting the counter costs at checkout (pickup), from the same rule as Buy now.
        <dl className="space-y-1 rounded-xl border border-border p-3 text-ds-13" data-offer-bill="">
          {/* Audit 11-30 #38: no pre-fee "Their price $32" row over the buyer's $34.30 (one price, fee included). */}
          <div className="flex items-baseline justify-between gap-3"><dt className="font-bold">{t("dof.youPay", { phrase: totalPhrase(noDeliveryWay(ways.data)) })}</dt><dd className="text-ds-16 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]"><BuyerTotal priceCents={takeCents} /></dd></div>
          <p className="text-ds-12 text-muted-foreground">{t("dof.atMost")}</p>
        </dl>
      )}
      {/* Area 05 #11 (11-18): Accept (filled) and Counter (outlined) side by side, Say no a quiet link; while the price box
          is open it takes the row's place (its own Not now closes it). */}
      {myTurn && !countering && (
        // Q2709: the shared Button (44px tap floor); the green primary on the RIGHT (owner 11-01), the row
        // right-aligned so a wrap keeps Accept at the bottom right.
        // Audit 11-10 F373: three outlined buttons competed and pushed Accept onto its own line at 375; the two
        // other answers are text links (still the shared Button, 44px), so Accept is the one button in the row.
        <div className="flex flex-wrap items-center justify-end gap-2" data-offer-actions="">
          <Button type="button" variant="link" size="sm" className="text-muted-foreground" disabled={act.isPending} onClick={() => setDeclining(true)} data-offer-say-no="">
            {t("dof.sayNo")}
          </Button>
          {/* DEC-101: the seller turned offers off, so a buyer's price is refused; no button to type one for nothing. */}
          {!(o.my_side === "buyer" && o.accepts_offers === false) && (
            <Button type="button" variant="outline" size="sm" disabled={act.isPending} onClick={openCounter} aria-expanded={countering} data-offer-counter="">
              {t("dof.answerPrice")}
            </Button>
          )}
          {/* Area 06 M8: while the seller is writing a counter, Accept steps aside: the whole row gives way to the price box. */}
          <Button
            type="button"
            size="sm"
            disabled={act.isPending}
            onClick={() => setAccepting(true)}
          >
            {t("dof.accept")}
          </Button>
        </div>
      )}
      {myTurn && o.my_side === "buyer" && needCard && (
        <BundleCardStep
          body={t("dof.card.toAccept")}
          itemId={o.item_id}
          offerId={o.offer_id}
          note={needCard === "notSaved" ? t("dof.card.notSaved") : undefined}
          onReturned={() => { setNeedCard(false); setAccepting(true); }}
          onCancel={() => setNeedCard(false)}
        />
      )}
      {myTurn && countering && (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (counterCents && !counterBad) act.mutate({ action: "counter", cents: counterCents });
          }}
        >
          {/* A shown label and a "$" in the field (deep audit #47: no "$" and no label). */}
          <label className="block text-ds-13 font-semibold" htmlFor={`counter-${o.offer_id}`}>{t("dof.yourPriceLabel")}</label>
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1" data-counter-field="">
              <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ds-13 font-semibold text-muted-foreground">$</span>
              <Input
                id={`counter-${o.offer_id}`}
                inputMode="decimal"
                className="w-full min-w-0 pl-6"
                value={counter}
                onChange={(e) => setCounter(e.target.value)}
                placeholder={counterExample(o)}
                aria-describedby={`counter-range-${o.offer_id}`}
                aria-invalid={counterBad ? true : undefined}
                ref={counterBox}
              />
            </div>
            <Button type="submit" size="sm" disabled={act.isPending || !counterCents || !!counterBad}>
              {t("dof.send")}
            </Button>
          </div>
          <Button type="button" variant="link" size="sm" className="px-0 text-muted-foreground" onClick={() => setCountering(false)} data-counter-close="">
            {t("dof.notNow")}
          </Button>
          <p id={`counter-range-${o.offer_id}`} className={`text-ds-13 ${counterBad ? "text-[hsl(var(--destructive-ink))]" : "text-muted-foreground"}`}>
            {counterBad ?? t("dof.between", shownRange(o))}
          </p>
        </form>
      )}
      {/* Audit 1110 F357: while a counter waits on the buyer, Say no already ends the offer, so Take back shows only
          while the seller has the turn (which also keeps it off a Wanted reply, D4-3). */}
      {o.status === "open" && o.my_side === "buyer" && o.awaiting === "seller" && (
        <InlineTextButton className="text-ds-13 underline underline-offset-2" disabled={act.isPending} onClick={() => setWithdrawing(true)}>
          {t("dof.takeBack")}
        </InlineTextButton>
      )}
      {/* Q4-112 (DEC-089, DEC-098): the seller can take back their own price while it waits on the buyer (a counter, a
          Wanted reply, or one offer to a single saver). A send to several savers is one card with its own Cancel. */}
      {o.status === "open" && o.my_side === "seller" && o.awaiting === "buyer" && (
        <InlineTextButton className="text-ds-13 underline underline-offset-2" disabled={act.isPending} onClick={() => setWithdrawing(true)} data-seller-take-back="">
          {t("dof.sellerTakeBack")}
        </InlineTextButton>
      )}
      <ConfirmSheet open={accepting} pending={act.isPending} onConfirm={() => act.mutate({ action: "accept" })} onClose={() => setAccepting(false)}
        // NIGHT-SELL-offers,sale-1: accepting sells at the lower of the offer and today's price (declutter_respond_offer,
        // B28: least(amount, current_price)), so the title names that figure, never an offer above a dropped price.
        title={o.my_side === "seller" ? t("dof.sellFor", { price: formatPrice(takeCents) }) : t("dof.buyFor", { price: oneItemTotalDollars(takeCents) })}
        confirmLabel={t("dof.accept")} cancelLabel={t("dof.notNow")} testId="accept-offer">
        {o.my_side === "seller"
          ? `${takeCents < o.amount_cents ? t("dof.aboveNow", { offer: formatPrice(o.amount_cents), price: formatPrice(takeCents) }) : ""}${t("dof.sellBody", { title: o.item_title })}`
          : <>{t("dof.buyA", { title: o.item_title })}<BuyerTotal priceCents={takeCents} />{t("dof.buyB", { phrase: totalPhrase(noDeliveryWay(ways.data)) })}</>}
      </ConfirmSheet>
      <ConfirmSheet open={withdrawing} pending={act.isPending} onConfirm={() => act.mutate({ action: "withdraw" })} onClose={() => setWithdrawing(false)}
        title={o.my_side === "seller" ? t("dof.swdTitle") : t("dof.wdTitle")} confirmLabel={o.my_side === "seller" ? t("dof.swdConfirm") : t("dof.wdConfirm")}
        cancelLabel={o.my_side === "seller" ? t("dof.swdKeep") : t("dof.wdKeep")} testId="withdraw-offer">
        {t(o.my_side === "seller" ? "dof.swdBody" : "dof.wdBody", { title: o.item_title, amount: shownFor(o.my_side, o.amount_cents) })}
      </ConfirmSheet>
      {wantedId && (
        <ConfirmSheet open={askClose} pending={close.isPending} onConfirm={() => close.mutate(wantedId)} onClose={() => setAskClose(false)}
          title={t("dof.cwTitle")} confirmLabel={t("dof.cwConfirm")} cancelLabel={t("dof.cwKeep")} testId="close-wanted-after-accept">
          {t("dof.cwBody", { title: o.item_title })}
        </ConfirmSheet>
      )}
      <ConfirmSheet open={declining} pending={act.isPending} onConfirm={() => act.mutate({ action: "decline" })} onClose={() => setDeclining(false)}
        title={t("dof.noTitle", { amount: shownFor(o.my_side, o.amount_cents) })} confirmLabel={t("dof.sayNo")} cancelLabel={t("dof.notNow")} testId="decline-offer">
        {o.my_side === "seller"
          ? t("dof.noSeller", { title: o.item_title })
          : wantedReply
            ? t("dof.noReply", { title: o.item_title })
            : saverOffer
              ? t("dof.noSaverOffer", { title: o.item_title })
              : t("dof.noCounter", { title: o.item_title })}
      </ConfirmSheet>
    </li>
  );
}

/** DEC-095: the seller's own offer sent to the people who saved an item (it waits on them and was never countered). */
const sentToSavers = (o: MyOffer) => o.my_side === "seller" && o.awaiting === "buyer" && o.counter_count === 0 && o.from_wanted !== true;
const saverKey = (o: MyOffer) => `${o.item_id}:${o.amount_cents}`;

/**
 * DEC-095 (Declutter deep audit 12-03): an offer sent to 12 savers was 12 identical "your price · Waiting on the buyer"
 * cards above the seller's real offers. It is one card: who it went to, the price, the time left (the soonest), how many
 * said no, and the names folded under "See who got it".
 */
function SaverOfferGroup({ rows, saidNo }: { rows: MyOffer[]; saidNo: number }) {
  const { t } = useLanguage();
  const first = rows[0];
  const soonest = rows.reduce((a, b) => (Date.parse(b.respond_by) < Date.parse(a.respond_by) ? b : a), first);
  const names = rows.map((o) => o.buyer_display).filter((n): n is string => !!n);
  // Q4-112 (DEC-089): end the whole send, so a 50%-off offer sent by mistake does not stay acceptable for 48 hours.
  const qc = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelSaverOffer(first.item_id, first.amount_cents),
    onSettled: () => setCancelling(false),
    onSuccess: () => { toast(t("dof.scDone")); invalidateTrades(qc); },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <li className="scroll-mt-3 rounded-[20px] border border-border p-4 space-y-2.5 bg-card" data-saver-offer-group="" data-saver-offer-count={rows.length}>
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <p className="text-ds-12 font-semibold text-[hsl(var(--sage-ink))]">{t("dof.saverGroup", { n: rows.length })}</p>
          <Link to={`/declutter/item/${first.item_id}`} className="block link-standard text-ds-15 font-semibold leading-snug" title={first.item_title}><span className="line-clamp-2 break-words">{first.item_title}</span></Link>
          <p className="text-ds-13 text-muted-foreground">{t("dof.priceNow", { price: shownFor("seller", first.current_price_cents) })}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-ds-20 font-bold leading-tight tabular-nums text-[hsl(var(--burnt-sienna))]">{formatPrice(first.amount_cents)}</p>
          <p className="text-ds-12 text-muted-foreground">{t("dof.yourPrice")}</p>
        </div>
      </div>
      <NextStep className="!text-ds-13" value={{ who: "them", text: t("dof.waitBuyer"), by: timeLeft(soonest.respond_by) }} />
      {saidNo > 0 && <p className="text-ds-13 text-muted-foreground" data-saver-said-no="">{t("dof.saverSaidNo", { n: saidNo })}</p>}
      {names.length > 0 && (
        <details className="text-ds-13">
          <summary className="min-h-11 flex items-center cursor-pointer font-semibold text-[hsl(var(--olivewood))]">{t("dof.saverWho")}</summary>
          <p className="text-foreground">{names.join(", ")}</p>
        </details>
      )}
      <InlineTextButton className="text-ds-13 underline underline-offset-2" disabled={cancel.isPending} onClick={() => setCancelling(true)} data-saver-cancel="">
        {t("dof.saverCancel")}
      </InlineTextButton>
      <ConfirmSheet open={cancelling} pending={cancel.isPending} onConfirm={() => cancel.mutate()} onClose={() => setCancelling(false)}
        title={t("dof.scTitle")} confirmLabel={t("dof.scConfirm")} cancelLabel={t("dof.scKeep")} testId="cancel-saver-offer">
        {t("dof.scBody", { title: first.item_title, amount: shownFor("seller", first.amount_cents) })}
      </ConfirmSheet>
    </li>
  );
}

/**
 * Offers on your items (side="seller", the Selling tab) or the offers you sent
 * (side="buyer", the Buying tab): rows 57-58.
 */
/** onlyMyTurn (audit DC-9, Selling's "To answer"): only the open offers waiting for this member, nothing else. */
/** only (audit 11-10 F374, Buying's chips): just the offers that chip files (offerBucket); nothing at all when none. */
/** quietWhenEmpty (area 06b L3): no section at all when there are no offers (Selling, while nothing priced is up). */
export function OffersSection({ side, onlyMyTurn = false, only = null, quietWhenEmpty = false }: { side: "buyer" | "seller"; onlyMyTurn?: boolean; only?: OrderBucket | null; quietWhenEmpty?: boolean }) {
  const { t } = useLanguage();
  const offers = useQuery({ queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers });
  // DEC-113: Buying folds an accepted offer once it is paid or dead; the cart read the cards already share.
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, enabled: side === "buyer" });
  const seller = side === "seller";
  const title = seller ? t("dof.onYourItems") : t("dof.yourOffers");
  const linkedOffer = useLinkedOffer();
  // null until the member taps the fold: then their choice wins over the notice's offer (Q2660).
  const [showClosed, setShowClosed] = useState<boolean | null>(null);
  if (offers.isError) {
    return <ErrorState variant="inline" title={t("dof.loadError")} body={declutterErrorMessage(offers.error)} onRetry={() => void offers.refetch()} />;
  }
  if (offers.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dof.loading")}</p>;
  const mine = underChip((offers.data ?? []).filter((o) => o.my_side === side), only, (o) => offerBucket(o, side));
  if ((only || quietWhenEmpty) && mine.length === 0) return null;
  const myTurn = (o: MyOffer) => offerLive(o) && o.awaiting === side;
  const toAnswer = mine.filter(myTurn).length;
  if (onlyMyTurn) {
    const waiting = mine.filter(myTurn);
    if (waiting.length === 0) return null;
    return (
      <section className="space-y-2" aria-label={title} data-offers-my-turn="">
        <SectionHeading title={title} todo={toAnswer} todoWords={t("dof.toAnswer")} />
        <ul className="space-y-3">{waiting.map((o) => <OfferRow key={o.offer_id} o={o} linked={o.offer_id === linkedOffer} />)}</ul>
      </section>
    );
  }
  // Deep audit #30: closed offers (said no, taken back, ran out, sold) piled up above the seller's live ones. The
  // seller sees the open ones; the closed ones fold under one button. declutter_my_offers keeps a closed offer 30 days.
  // Audit 11-10 F360d: Buying folds its finished offers the same way (said no, taken back, ran out, sold). An accepted
  // offer stays out: it is in the buyer's cart with a check-out-by time. A chosen chip already picked its rows, so
  // nothing folds under one, and an offer waiting on this member's answer comes first.
  // DEC-113: a paid or let-go accepted offer folds too (a bare "Accepted" beside its order card read as a second thing). DEC-105: so does a late one.
  const acceptedDone = (o: MyOffer) => { const r = acceptedOutcome(o, cart.data); return r === "paid" || r === "letGo" || r === "tookDown"; };
  const folds = (o: MyOffer) => (seller ? o.status !== "open" || offerPastDue(o) : only === null && ((o.status !== "open" && o.status !== "accepted") || offerPastDue(o) || acceptedDone(o)));
  const shown = mine.filter((o) => !folds(o)).sort((a, b) => Number(myTurn(b)) - Number(myTurn(a)));
  const closed = mine.filter(folds);
  // Q2660: a notice's offer that has since closed opens the fold, so the card it names is on screen.
  const closedOpen = showClosed ?? (linkedOffer !== null && closed.some((o) => o.offer_id === linkedOffer));
  return (
    <section className="space-y-2" aria-label={title}>
      <SectionHeading title={title} todo={toAnswer} todoWords={t("dof.toAnswer")} />
      {mine.length === 0 ? (
        seller ? <NoSellerOffers /> : <p className="text-ds-13 text-muted-foreground">{t("dof.noneMade")}</p>
      ) : shown.length === 0 ? (
        // Design audit 11-17 #19: with closed offers to show, the link row below is the whole answer.
        !closed.length && <p className="text-ds-13 text-muted-foreground">{t("dof.noneOpen")}</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((o) => {
            // DEC-095: two or more open rows of one offer to savers show as one card, where the first of them sat.
            const group = seller && sentToSavers(o) ? shown.filter((r) => sentToSavers(r) && saverKey(r) === saverKey(o)) : [];
            if (group.length < 2 || group.some((r) => r.offer_id === linkedOffer)) return <OfferRow key={o.offer_id} o={o} linked={o.offer_id === linkedOffer} />;
            if (group[0].offer_id !== o.offer_id) return null;
            const saidNo = closed.filter((r) => r.status === "declined" && sentToSavers(r) && saverKey(r) === saverKey(o)).length;
            return <SaverOfferGroup key={`savers-${saverKey(o)}`} rows={group} saidNo={saidNo} />;
          })}
        </ul>
      )}
      {closed.length > 0 && (
        <>
          {/* Design audit 11-17 #19: it read as body text; olive, semibold, with a chevron, it reads as the link it is. */}
          <InlineTextButton className="inline-flex min-h-11 items-center gap-0.5 text-ds-13 font-semibold text-[hsl(var(--olivewood))]" aria-expanded={closedOpen}
            onClick={() => setShowClosed(!closedOpen)} data-closed-offers-toggle="">
            {closedOpen ? t("dof.hideClosed") : closed.length === 1 ? t("dof.showClosed1", { n: 1 }) : t("dof.showClosedN", { n: closed.length })}
            <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 transition-transform ${closedOpen ? "rotate-180" : ""}`} />
          </InlineTextButton>
          {closedOpen && <ul className="space-y-3" data-closed-offers="">{closed.map((o) => <OfferRow key={o.offer_id} o={o} linked={o.offer_id === linkedOffer} closed />)}</ul>}
        </>
      )}
    </section>
  );
}
