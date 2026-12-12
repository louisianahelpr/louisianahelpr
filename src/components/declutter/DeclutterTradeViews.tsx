/**
 * Declutter slice 3 screens (docs/specs/declutter-auctions.md rows 13, 16-22,
 * 36, 38, 56-59; build decisions B25-B38): the buy/offer panel on an item, the
 * Offers view (offers on your items + your offers, accept / decline / counter),
 * the Cart view (what you must check out, by seller, with the one total), and
 * the strike count. Plain words only.
 *
 * Tabs (owner, 2026-10-18; src/lib/declutter/tabs.ts): Buying (DeclutterBuyingViews) holds the
 * cart, "Your offers" and Purchases; the Selling tab (DeclutterHomeView, DeclutterMineViews) holds
 * the listings, "Offers on your items" (OffersSection side="seller"),
 * SalesWaiting and the paid sales (PaidOrders side="seller"). Every rule is enforced by the server
 * (20261014210518); the app only explains it.
 *
 * Saving a card and paying (slice 3b, B39/B45): "Save a card" opens Stripe's
 * card-saving page (nothing is charged); "Pay" opens Stripe's payment page for
 * one seller's order. Both come back to /declutter; the webhook is the only
 * source of truth for what happened, so the screens just refetch.
 * Row 62: with the switch off, a member with an agreed sale still gets the
 * cart and their sales (FinishSalesView), nothing else.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { ErrorState } from "@/components/ui/ErrorState";
import { useFeature } from "@/hooks/useFeature";
import { useOwnBottomBar } from "@/lib/ownBottomBar";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { fetchItemsCanShip, fetchMyCart, fetchPhotos, startCheckoutPayment, type CartLine, type Handover, type ShipQuote } from "@/lib/declutter/api";
import { buyerFeeCentsShip } from "@/lib/shipping/policy";
import { ShipToMe } from "./ShipToMe";
import { wayAllowed, waysEveryLineAllows } from "@/lib/declutter/handovers";
import { NoWayWorks } from "./DeclutterHandoverTalk";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { LONG_TRIP_MILES, deliveryPriceCents, fetchDeliveryQuote, type DeliveryQuote } from "@/lib/declutter/delivery";
import { fetchMyLastDropoff } from "@/lib/declutter/lastDropoff";
import { fetchSellerDeliveryOffer, sellerDeliveryAmounts, type DeliveryHandoff, type SellerDeliveryOffer } from "@/lib/declutter/sellerDelivery";
import { sellerDeliveryErrorMessage } from "@/lib/declutter/sellerDeliveryErrors";
import { SellerDeliveryPicker, sellerDeliveryPriceWords, sellerDeliveryState } from "./SellerDeliveryChoice";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { report } from "@/lib/errorLogger";
import { DeclutterNotice } from "./declutterUi";
import { PaidOrders, SectionHeading } from "./DeclutterTabParts";
import { FreeCheckoutForSeller } from "./DeclutterFreeClaim";
import { MeetupSpotPicker } from "./DeclutterMeetup";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { DeliveryPriceList } from "./DeliveryPriceList";
import { DropoffAddressField } from "./DropoffAddressField";
import { PorchPlacePicker, useSellerPorchPlaces } from "./DeclutterPorchPlaces";
import { handoverTitle, handoverWords } from "./handoverCopy";
import { fetchChosenMeetupHours, fetchMeetupSpotsNear } from "@/lib/declutter/meetup";
import { meetupErrorMessage } from "@/lib/declutter/meetupErrors";
import { useBundleDiscount } from "./useBundleDiscount";
import { CartHold } from "./DeclutterReserveSheet";
import { FinishBuyerOrders } from "./FinishBuyerOrders";
import { CHECKOUT_GONE, linesStillPayable, payUntilOf, ranOutLines, useCartClock, usePayOver } from "./payWindow";
import type { PayForSellerProps } from "./payForSellerProps";
import { timeLeft } from "@/lib/declutter/timeLeft";
import { PaySettlingNotice, rememberPaying, usePaySettling } from "./DeclutterPaySettling";
import { SalesWaiting } from "./DeclutterSalesWaiting";
import { RemoveFromCart } from "./DeclutterCartRemove";
import { invalidateTrades } from "./declutterLightActions";
import { usePageRestored } from "@/hooks/usePageRestored";
import { trackFunnel } from "@/lib/declutter/funnel";
import { groupCartLines } from "@/lib/declutter/tradeLine";
import { cartLinePriceLabel, cartPriceColumnLabel, cartSectionWords, CheckoutCardHead, isTradeLine, multiSellerNote } from "./DeclutterCartWords";
export { cartLinePriceLabel } from "./DeclutterCartWords";
import { firstPhotos } from "./DeclutterItemCard";
import { CartThumb } from "./CartThumb";
import { fetchItemPickupWindows } from "@/lib/declutter/handover";
import { pickupDays, porchWindowDays } from "@/lib/declutter/pickupSlots";
import { CheckoutPickupTime } from "./CheckoutPickupTime";
import { CheckoutPriceSummary, exact } from "./DeclutterCheckoutSummary";
import { fetchCheckoutPorchDays, onPorchDays } from "@/lib/declutter/porchDays";
import { fetchCheckoutSize } from "@/lib/declutter/checkoutSize";
import { useSpendableGiftCards } from "@/hooks/useSpendableGiftCards";
import { DeclutterGiftPicker, giftPayErrorMessage, giftSplit, giftsForCheckout, payButtonCents, invalidateGiftBalances, refusalRetiresGift, soonestUsableGift } from "./DeclutterGiftPicker";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";

export { dollarsInputToCents } from "@/lib/declutter/money";
export { PaidOrders, SectionHeading, useDeclutterTodo } from "./DeclutterTabParts";
export { OffersSection } from "./DeclutterOffersSection";

// StrikeCount lives in the leaf DeclutterTabHeads (the /declutter first screen draws it without this module).
export { StrikeCount } from "./DeclutterTabHeads";

/** Q2427: the seller's bundle discount on these lines (useBundleDiscount), then the ordinary checkout panel. */
function PayWithBundle({ sellerId, lines, porchOk, onBack, held, tradeFirst = null, payUntil }: { sellerId: string; lines: CartLine[]; porchOk: boolean; onBack: () => void; held: boolean; tradeFirst?: string | null; payUntil: string }) {
  const b = useBundleDiscount(sellerId, lines);
  return <PayForSeller sellerId={sellerId} itemsTotalCents={b.itemsCents} discountCents={b.discountCents} totalCents={b.totalCents} discountWait={b.wait} onDiscountRetry={b.retry} porchOk={porchOk} onBack={onBack} itemCount={lines.length} held={held} tradeFirst={tradeFirst} payUntil={payUntil}
    openOrderId={lines.find((l) => l.order_status === "awaiting_payment" && l.order_id)?.order_id ?? null}
    ways={waysEveryLineAllows(lines)} itemId={lines.find((l) => l.item_id)?.item_id ?? null}
    itemIds={lines.map((l) => l.item_id).filter((id): id is string => !!id)} />;
}

/**
 * Row 24 + B30 + row 101 + slice 5: choose how you get it, then pay on Stripe's
 * page. Porch is first and chosen when every item allows it; when any item's
 * seller turned porch off, only pickup at the seller's home is offered (the server
 * refuses porch for such an order anyway, porch_unavailable). Helpr delivery
 * (rows 29-30) is offered while Declutter is open for the member: the buyer types
 * the drop-off address, the SERVER geocodes it and prices the delivery ($5, or $50 with
 * a large or extra large item, at any distance), and the Pay button carries that price.
 */
function PayForSeller({ sellerId, itemsTotalCents, discountCents = 0, totalCents, porchOk, onBack, itemCount = 1, held = false, ways = null, itemId = null, itemIds = [], tradeFirst = null, payUntil = null, openOrderId = null, discountWait = null, onDiscountRetry }: PayForSellerProps) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const deliveryOpen = useFeature("declutter");
  // Phase W (owner 11-27): on the website, Stripe's form opens inside our own sheet (embedded_checkout switch).
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  // Seller delivery (20261027153244): asked of the server only while the switch is on for this member.
  const sellerDeliveryOn = useFeature("declutter_seller_delivery");
  const sdKey = ["declutter", "seller-delivery-offer", sellerId, itemsTotalCents] as const;
  const sdOffer = useQuery({ queryKey: sdKey, queryFn: () => fetchSellerDeliveryOffer(sellerId), enabled: sellerDeliveryOn });
  const [sdTyped, setSdTyped] = useState(false);
  const [sdChecked, setSdChecked] = useState<string | null>(null); // DB-9: the address checked in THIS checkout, shown in full
  const [slot, setSlot] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<DeliveryHandoff | null>(null);
  const sdState = sellerDeliveryOn && !sdOffer.isError ? sellerDeliveryState(sdOffer.data, sdTyped) : "hidden";
  // Q2425: safe meetup spots near this seller's items (admin-curated); offered only when there is one.
  const meetupSpots = useQuery({
    queryKey: ["declutter", "meetup-spots", sellerId, itemsTotalCents],
    queryFn: () => fetchMeetupSpotsNear(sellerId),
    enabled: deliveryOpen,
  });
  const spotsNear = meetupSpots.data ?? [];
  // The spec's order: porch / safe place, pickup at the home, the seller delivers, Helpr delivery.
  // Owner 2026-10-28: only the ways the seller ticked for every item here (the server refuses the rest).
  const order: Handover[] = ([...(porchOk ? ["porch" as const] : []), "pickup_home", ...(spotsNear.length > 0 ? ["meetup" as const] : []),
    ...(sdState !== "hidden" ? ["seller_delivery" as const] : [])] as Handover[]).filter((h) => wayAllowed(ways, h));
  // Owner 2026-10-29 (DC-4): Helpr delivery is always a choice for what the buyer pays for, whatever was ticked.
  const ticked: Handover[] = deliveryOpen && wayAllowed(ways, "delivery", true) ? [...order, "delivery"] : order;
  // Shipping S3 (testers only: declutter_shipping): "Ship it to me" when every item has a parcel ("Ship it").
  const shipOn = useFeature("declutter_shipping");
  const canShip = useQuery({ queryKey: ["declutter", "items-can-ship", sellerId, itemIds.join(",")], queryFn: () => fetchItemsCanShip(itemIds, sellerId),
    enabled: shipOn && itemIds.length > 0, staleTime: 60_000 });
  if (shipOn && canShip.data === true) ticked.push("ship");
  const offered = ticked; // None open to this buyer: no fallback to the seller's door (Q2462); NoWayWorks opens the chat.
  // DB-15: the buyer's tap, never useState(offered[0]) (it froze Helpr delivery before spots loaded); else the first way now.
  const [picked, setPicked] = useState<Handover | null>(null);
  const chosen = picked && offered.includes(picked) ? picked : offered[0];
  const [opening, setOpening] = useState(false);
  // M2 (audit 11-08): Back from Stripe's page restores this page from the back-forward cache; Pay must not stay "Opening…".
  usePageRestored(() => { setOpening(false); invalidateTrades(qc); trackFunnel("returned_from_stripe", { detail: "back" }); });
  const [address, setAddress] = useState("");
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const sizeIds = [...itemIds].sort();
  const checkoutSize = useQuery({ queryKey: ["declutter", "checkout-size", sizeIds.join(",")], queryFn: () => fetchCheckoutSize(sizeIds), enabled: sizeIds.length > 0 });
  // The quote is for the cart as it was priced: a changed cart total asks again.
  const [quotedFor, setQuotedFor] = useState<number | null>(null);
  const priceIt = useMutation({
    // `picked`: a whole address just picked from the list (owner 2026-11-01), priced at once.
    mutationFn: async (picked?: string) => {
      await porchPlaces.whenPicked();
      return fetchDeliveryQuote(sellerId, (picked ?? address).trim());
    },
    onSuccess: (q) => { setQuote(q); setQuotedFor(itemsTotalCents); setSdChecked(null); }, // DB-9: it stored a new drop-off: seller delivery checks again
    onError: (err) => { setQuote(null); toast.error(declutterErrorMessage(err)); void porchPlaces.reread(err); },
  });
  const liveQuote = quote && quotedFor === itemsTotalCents ? quote : null;
  const delivering = chosen === "delivery";
  const shipping = chosen === "ship";
  const [shipQuote, setShipQuote] = useState<ShipQuote | null>(null);
  const shipRate = shipping && shipQuote ? shipQuote.rate_cents : null;
  // D-NEW14: a seller with saved pickup places: the buyer picks one for porch pickup and Helpr delivery (the server
  // refuses checkout and a delivery price without it, porch_place_needed). LEAD-PLACE-TIMES (20261031164337): a door
  // pickup is at the chosen place too.
  const needsPlace = chosen === "porch" || chosen === "pickup_home" || delivering;
  const porchPlaces = useSellerPorchPlaces(sellerId, itemsTotalCents, needsPlace);
  const placeReady = !needsPlace || porchPlaces.ready;
  // Owner 2026-11-20: a Declutter purchase never carries the one-time account setup fee (declutter_start_checkout
  // freezes setup_fee_cents = 0), so the total is the sale, the way and the service fee.
  const { user: me } = useCurrentUser();
  const sellerDelivering = chosen === "seller_delivery";
  // BUY-9: the last drop-off this buyer sent (theirs only) fills "Deliver to" once, while the box is still empty and
  // untouched; asked only when a way that delivers is chosen.
  const lastDropoff = useQuery({ queryKey: ["declutter", "last-dropoff", me?.id], queryFn: () => fetchMyLastDropoff(me!.id),
    enabled: !!me?.id && (delivering || sellerDelivering), staleTime: 5 * 60_000 });
  const [addressTouched, setAddressTouched] = useState(false);
  useEffect(() => {
    if (!addressTouched && lastDropoff.data && address === "") setAddress(lastDropoff.data);
  }, [addressTouched, lastDropoff.data, address]);
  const meetingUp = chosen === "meetup";
  const meetupReady = !meetingUp || spotsNear.some((s) => s.chosen);
  // B110 (owner 11-01): a porch, door or meetup pickup picks its day and time HERE, before paying, from the chosen
  // place's own hours, else the seller's usual times. Porch: a 2-hour window; door and meetup: a 30-minute time.
  // declutter_start_checkout checks it again and freezes it on the order; payment books it and tells the seller.
  const timedPickup = chosen === "porch" || chosen === "pickup_home" || meetingUp;
  const sellerTimes = useQuery({ queryKey: ["declutter", "item-pickup-windows", itemId], queryFn: () => fetchItemPickupWindows(itemId ?? ""),
    enabled: !!itemId && timedPickup, staleTime: 60_000 });
  // B110: a seller's own meet spot has its own days and times (the server keeps the meetup to them).
  const chosenSpotId = meetingUp ? spotsNear.find((s) => s.chosen)?.id ?? null : null;
  const spotHours = useQuery({ queryKey: ["declutter", "chosen-meetup-hours", sellerId, chosenSpotId], queryFn: () => fetchChosenMeetupHours(sellerId),
    enabled: !!chosenSpotId && spotsNear.some((s) => s.id === chosenSpotId && s.kind === "seller") });
  const placeHours = chosen !== "meetup" ? porchPlaces.places.find((p) => p.chosen)?.windows : spotHours.data;
  // B112 (B110 leftover 2): a porch pickup with no place of its own keeps to the seller's porch days (the server's rule).
  const porchNoPlace = chosen === "porch" && !(placeHours && placeHours.length > 0);
  const porchDays = useQuery({ queryKey: ["declutter", "checkout-porch-days", sellerId], queryFn: () => fetchCheckoutPorchDays(sellerId), enabled: porchNoPlace });
  const hours = useMemo(() => (placeHours && placeHours.length > 0 ? placeHours
    : porchNoPlace ? onPorchDays(sellerTimes.data ?? [], porchDays.data) : (sellerTimes.data ?? [])), [placeHours, sellerTimes.data, porchNoPlace, porchDays.data]);
  const pickupChoices = useMemo(
    () => (!timedPickup ? [] : chosen === "porch" ? porchWindowDays(hours, Date.now(), null) : pickupDays(hours, Date.now(), null)),
    [timedPickup, chosen, hours],
  );
  const [pickupPick, setPickupPick] = useState<{ way: Handover; iso: string } | null>(null);
  const pickupStart = pickupPick && pickupPick.way === chosen
    && pickupChoices.some((d) => d.slots.some((x) => x.iso === pickupPick.iso)) ? pickupPick.iso : null;
  // A time is asked for whenever the seller has one open; a seller with none: the buyer books after paying, as before.
  const pickupTimeReady = !timedPickup || pickupChoices.length === 0 || pickupStart !== null;
  const sdRate = sellerDelivering && sdOffer.data?.available ? sdOffer.data.rate_cents : null;
  // The seller's rate counts in the buyer's premium (the server's rule), folded into "You pay" before checkout; a free
  // seller delivery (rate 0, or the order is over the seller's free-delivery amount) adds nothing. The bill never
  // shows the premium on its own line (owner 2026-10-25, issue #3672).
  // Q2427: every amount after the items line is on the discounted items (what checkout freezes).
  const netItemsCents = itemsTotalCents - discountCents;
  const sdAmounts = sdRate !== null ? sellerDeliveryAmounts(netItemsCents, sdRate) : null;
  // Shipping: the server's fee rule f1_ship (5% of items + shipping, + 70c) on the discounted items, plus the postage.
  const payCents = (shipRate !== null ? netItemsCents + buyerFeeCentsShip(netItemsCents, shipRate) + shipRate
    : delivering && liveQuote ? totalCents + liveQuote.delivery_cents : sdAmounts ? sdAmounts.totalCents : totalCents);
  // Owner 11-07 ~5:10 PM (replaces #20 "Words only" for Declutter): the service fee is its own summary line, the total
  // less every other line (items after the discount, the way's price). Tax is $0: declutter-checkout
  // refuses an order with tax_cents != 0.
  const listedCents = netItemsCents + (delivering && liveQuote ? liveQuote.delivery_cents : 0) + (sdRate ?? 0) + (shipRate ?? 0);
  const sdReady = sellerDelivering && sdState === "pick" && !!slot && !!handoff && sdChecked !== null;
  // BUY-8 (audit 10-30): Pay was grey with no reason given; name the first thing it waits on, right above it.
  const payOver = usePayOver(payUntil);
  const addressId = `dcl-dropoff-${sellerId}`;
  // Q2106 S5: the buyer's own gift card pays first (DeclutterGiftPicker); the split is from the total Pay carries,
  // and only once that total is whole (priced delivery or postage).
  const spendable = useSpendableGiftCards();
  // DEC-123: a gift already set aside on this open order (its page charges only what the gift left). It is offered first
  // and picked until the buyer chooses otherwise, so the screen shows the split that page charges and Pay sends the gift.
  const setAside = openOrderId ? (spendable.setAside ?? []).find((g) => g.orderId === openOrderId) ?? null : null;
  const gifts = setAside ? [setAside, ...giftsForCheckout(spendable.cards)] : giftsForCheckout(spendable.cards);
  // undefined: the buyer has not chosen yet (the set-aside gift, if any); null: card only.
  const [giftChoice, setGiftPick] = useState<string | null | undefined>(undefined);
  // Lead 12:36 AM: a gift the server refused stays unavailable here, so Pay never repeats the refusal.
  const [giftRefused, setGiftRefused] = useState<Record<string, string>>({});
  const totalWhole = !(delivering && !liveQuote) && !(shipping && !shipQuote);
  // FTU-0789: until the buyer chooses, the gift that expires first is applied; "Pay by card only" is one tap away.
  const giftPick = giftChoice === undefined ? setAside?.id ?? (totalWhole ? soonestUsableGift(gifts, giftRefused, payCents)?.id : null) ?? null : giftChoice;
  const [giftError, setGiftError] = useState<string | null>(null);
  const gift = gifts.find((g) => g.id === giftPick && !(g.id in giftRefused)) ?? null;
  const split = gift && totalWhole ? giftSplit(payCents, gift.amountCents) : null;
  const payWaitsOn = payOver ? t("dbuy.co.payTimeOver")
    : tradeFirst ? t("dbuy.co.waitTrade", { title: tradeFirst }) : discountWait ? t(discountWait === "failed" ? "dbuy.co.bundleFailed" : "dbuy.co.waitBundle") // FTUD-79
    : offered.length === 0 ? t("dbuy.co.waitNoWay") // DEC-144
    : needsPlace && !placeReady && porchPlaces.places.length > 0 ? t("dbuy.co.waitPlace")
      : delivering && !liveQuote ? t("dbuy.co.waitDelivery")
        : shipping && !shipQuote ? t("dbuy.co.waitShip")
        : sellerDelivering && sdState === "pick" && !sdReady ? t("dbuy.co.waitSd")
          : !meetupReady ? t("dbuy.co.waitSpot")
            : !pickupTimeReady ? (meetingUp ? t("dbuy.co.waitMeetTime") : t("dbuy.co.waitPickupTime"))
              : split?.cardPartTooSmall ? t("dbuy.co.waitGiftSmall") : null; // DEC-144
  useOwnBottomBar(!payWaitsOn); // DEC-218: a pinned Pay bar keeps the floating Online chip off (DeliveryOnlinePill).
  return (
    // BUY-15 (audit 10-30): at 1440 this was one stretched column (Pay 1110 px wide, far down the page). From lg the
    // choices sit on the left and the bill with Pay beside them; a phone keeps the one column in the same order.
    <div className="space-y-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-6 lg:space-y-0" data-checkout-columns="">
    <div className="min-w-0 space-y-3 max-lg:mb-3" data-checkout-choices="">
      {/* Board 30: "How you'll get it" as radio cards; each price from the real rule (pickups are free; delivery is
          the server's quote, or "Get a price" until there is one). */}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-ds-13 font-semibold">{t("dbuy.co.howGet")}</legend>
        {offered.map((h) => (
          <div key={h} className="space-y-2" data-handover-option={h}>
          <label
            // Q2637: not bg-card, whose T2 rule hid the chosen way's 2px primary border (measured transparent at 1440).
            className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border bg-[hsl(var(--card))] px-4 py-3.5 ${chosen === h ? "border-2 border-primary" : "border-border"}`}
          >
            <NativeRadio className="mt-1" name={`handover-${sellerId}`} value={h} checked={chosen === h} onChange={() => setPicked(h)} />
            <span className="min-w-0 flex-1">
              <span className="block text-ds-15 font-semibold text-foreground">{handoverTitle(h)}</span>
              <span className="block text-ds-13 text-muted-foreground">{handoverWords(h)}</span>
            </span>
            <span className="shrink-0 text-ds-15 font-bold text-[hsl(var(--accent-ink))]">
              {h === "delivery" ? (liveQuote ? formatPrice(liveQuote.delivery_cents)
                  // FTUD-64: the flat price ($5, or $50 with a large item) shows at once; the address only says where it goes.
                  : checkoutSize.data ? <span data-delivery-flat-price="">{formatPrice(deliveryPriceCents([checkoutSize.data]))}</span>
                  : <span className="font-medium text-muted-foreground">{t("dbuy.co.getAPrice")}</span>)
                : h === "ship" ? (shipQuote ? formatPrice(shipQuote.rate_cents) : <span className="font-semibold text-muted-foreground">{t("dbuy.co.getAPrice")}</span>)
                : h === "seller_delivery" ? (sdState === "no_times"
                  ? <span className="font-semibold text-muted-foreground">{sellerDeliveryPriceWords(sdOffer.data, sdState)}</span>
                  : sellerDeliveryPriceWords(sdOffer.data, sdState))
                : <span className="rounded-full bg-[hsl(var(--primary)/0.12)] px-2.5 py-0.5 text-ds-13 font-bold text-primary" data-way-free="">{t("dbuy.co.free")}</span>}
            </span>
          </label>
          {/* Owner 2026-11-01: the seller's pickup places sit UNDER the way that uses them (porch pickup, the default,
              or a door pickup or Helpr delivery from that place), shown while it is the one chosen. */}
          {/* Owner 2026-11-01 (1:02 PM): each way's details sit INSIDE it, shown while it is the one chosen: the seller's
              pickup places, the meeting spot, the day and time, the delivery address and price. */}
          {chosen === h && (needsPlace || meetingUp || timedPickup || h === "seller_delivery" || h === "delivery" || h === "ship") && (
            <div className="space-y-3 lg:pl-4" data-places-under={needsPlace ? h : undefined} data-details-under={h}>
              {needsPlace && (
                <PorchPlacePicker sellerId={sellerId} cartKey={itemsTotalCents} places={porchPlaces.places} refused={porchPlaces.refused} loadError={porchPlaces.query.error}
                  free={itemsTotalCents === 0} forDelivery={h === "delivery"} onRetry={() => void porchPlaces.reread()} onChosen={() => { setQuote(null); setPickupPick(null); }} />
              )}
              {h === "ship" && <ShipToMe sellerId={sellerId} picked={shipQuote} onPick={setShipQuote} />}
              {h === "meetup" && <MeetupSpotPicker sellerId={sellerId} spots={spotsNear} onChosen={() => void meetupSpots.refetch()} />}
              {timedPickup && placeReady && (!meetingUp || meetupReady) && (
                <CheckoutPickupTime days={pickupChoices} porch={h === "porch"} meetup={h === "meetup"} value={pickupStart}
                  loading={(sellerTimes.isLoading && !(placeHours && placeHours.length > 0)) || (porchNoPlace && porchDays.isLoading)}
                  onPick={(iso) => setPickupPick(iso ? { way: h, iso } : null)} />
              )}
              {h === "seller_delivery" && (
                <SellerDeliveryPicker sellerId={sellerId} offer={sdOffer.data} state={sdState} slot={slot} onSlot={setSlot}
                  handoff={handoff} onHandoff={setHandoff} checked={sdChecked} onChecked={setSdChecked}
                  typed={address} onTyped={(a) => { setAddressTouched(true); setAddress(a); setQuote(null); }}
                  onOffer={(o: SellerDeliveryOffer) => { setSdTyped(true); setQuote(null); qc.setQueryData(sdKey, o); }} />
              )}
              {h === "delivery" && (
                <div className="space-y-2 rounded-xl border border-border p-3">
                  <DropoffAddressField id={addressId} value={address}
                    onTyped={(a) => { setAddressTouched(true); setAddress(a); setQuote(null); }}
                    onPicked={(a) => { setAddressTouched(true); setAddress(a); setQuote(null); if (placeReady) priceIt.mutate(a); }} />
                  <Button type="button" variant="outline" size="sm" className="rounded-full"
                    disabled={priceIt.isPending || address.trim().length < 5 || !placeReady} onClick={() => priceIt.mutate(undefined)}>
                    {priceIt.isPending ? t("dbuy.co.pricing") : t("dbuy.co.getPrice")}
                  </Button>
                  {/* Owner 2026-11-01: the price by size up front, this checkout's size marked, then the total once priced. */}
                  <DeliveryPriceList quote={liveQuote} size={checkoutSize.data ?? null} />
                  {/* FTUD-4: the server refuses a drop-off outside Louisiana (delivery_outside_louisiana); a long trip is
                      said before paying, since few Helprs take one. */}
                  <p className="text-ds-11 text-muted-foreground" data-delivery-la-only="">{t("dbuy.co.laOnly")}</p>
                  {liveQuote && liveQuote.road_miles > LONG_TRIP_MILES && (
                    <p role="note" className="text-ds-11 font-semibold text-foreground" data-delivery-long-trip="">{t("dbuy.co.longTrip")}</p>
                  )}
                  <p className="text-ds-11 text-muted-foreground">{t("dbuy.co.noHelprRefund")}</p>
                </div>
              )}
            </div>
          )}
          </div>
        ))}
        {/* DEC-147: one row holds the place of the ways still being read, so the bill and Pay do not jump. */}
        {(meetupSpots.isLoading || (sellerDeliveryOn && sdOffer.isLoading)) && (
          <div className="h-[76px] animate-pulse rounded-2xl border border-border bg-muted" data-ways-loading="" aria-hidden="true" />
        )}
        {!porchOk && ways === null && (
          <p className="text-ds-11 text-muted-foreground">{t("dbuy.co.noPorch")}</p>
        )}
        {offered.length === 0 && <NoWayWorks sellerId={sellerId} />}
      </fieldset>
    </div>
    {/* max-lg:contents: on a phone this column has no box of its own, so the sticky Pay bar below sticks within the whole
        checkout (choices included), not only within the summary's own height. */}
    <div className="min-w-0 space-y-3 max-lg:contents lg:sticky lg:top-4" data-checkout-summary="">
      <DeclutterGiftPicker gifts={gifts} refused={giftRefused} value={gift?.id ?? null} split={split} error={giftError}
        setAside={setAside && !(setAside.id in giftRefused) ? setAside : null} holding={!spendable.settled && qc.getQueriesData<unknown>({ queryKey: ["gift-cards-received", spendable.userId] }).some(([, d]) => Array.isArray(d) && d.length > 0)}
        readFailed={spendable.readFailed ? spendable.retry : null}
        onChange={(id) => { setGiftPick(id); setGiftError(null); }} />
      {/* BUY-34: the notes sit beside the <dl>; a <p> inside one fails axe's definition-list rule. */}
      {/* Q2637 (measured 11-02 at 1440): with bg-card the T2 rule (index.css :where(.bg-card)) made the border
          transparent, so this white box on the white checkout card had no top edge (no clip: every clipping parent
          starts above it). The card colour without the bg-card class keeps the hairline on every side. */}
      <div className="space-y-1.5 rounded-2xl border border-border bg-[hsl(var(--card))] p-4 text-ds-14" data-checkout-breakdown="">
      {/* Owner 11-07 (Vinted review): every line with a small info tip, the service fee on its own line (Declutter
          only, owner 11-07 ~5:10 PM), then the Total. The fee is the total less every other line, so they add up. */}
      <CheckoutPriceSummary itemCount={itemCount} itemsCents={itemsTotalCents} discountCents={discountCents} way={chosen}
        wayCents={delivering ? liveQuote?.delivery_cents ?? null : shipping ? shipRate : sellerDelivering ? sdRate : 0}
        serviceFeeCents={payCents - listedCents} taxCents={0} payCents={payCents}
        gift={split && !split.cardPartTooSmall ? split : null} />
        {/* Spec v2 §9.11: Declutter buyer screens may say what the seller keeps; sellers keep the whole price. */}
      </div>
      {/* lh-money-escrow review (2026-10-20): the seller can be paid without a buyer step (home pickup marked by the
          seller; declutter_handover_sweep pays 24 h after the slot unless a problem is open, porch also needs the
          set-out photo: measured live with pg_get_functiondef), so never "held until you have your items". */}
      {/* Q2633 (audit 1102c R8): the seller's payout promise is information, not a warning: neutral ink, no rust box. */}
      <p className="text-ds-13 text-muted-foreground" data-checkout-note="">
        {/* Area 05 #7 (11-18): plainer words, the same rule (copy only); the no-tap case stays, as the money review asked. */}
        {sdRate ? t("dbuy.co.sellerGetsSd", { amount: formatPrice(netItemsCents), rate: formatPrice(sdRate) }) : t("dbuy.co.sellerGets", { amount: formatPrice(netItemsCents) })}{" "}
        {delivering
          ? t("dbuy.co.paidOnDelivery")
          // Shipping S5 (20261102013630): the sale is final, and paid out, 48 hours after the carrier's delivered scan.
          : shipping ? t("dbuy.co.paidOnShip")
          : sellerDelivering
            ? t("dbuy.co.paidSd")
            // FTUD-233: a porch sale is paid 24 h after the later of the pickup time and the set-out photo
            // (declutter_handover_sweep), not 48 h after the seller says you have it.
            : chosen === "porch" ? t("dbuy.co.paidPorch")
            : t("dbuy.co.paidPickup")}
      </p>
      {/* Owner 11-07 (Vinted review): ONE Pay button; on a phone it stays in reach at the bottom of the screen while the
          buyer scrolls the choices, above the floating dock (AppShell's own bottom clearance; measured 11-07: a bottom-3
          bar sat under the dock at 375). lg: it sits in the summary column on the right. F361/F352 (audit 11-10): while
          Pay still waits on a choice above, the bar stays in place under the bill instead of floating over the very
          choices and totals it points at; it sticks once Pay can be pressed. Walk 3 (12-1) DB3-1: bottom-0, no dock
          offset of its own. The page scroller (AppShell) already pads its bottom by safe area + dock (112 px measured
          on a signed-in phone) and a sticky box is inset by that padding, so the old extra 96 px floated Pay 208 px up,
          over the pickup choices (Chromium + WebKit, 375/390). At bottom-0 it rests 48 px above the dock. */}
      <div className={`${payWaitsOn ? "" : "max-lg:sticky max-lg:bottom-0 max-lg:z-20 "}max-lg:space-y-2 max-lg:rounded-2xl max-lg:border max-lg:border-border max-lg:bg-[hsl(var(--card))] max-lg:p-2 max-lg:shadow-md lg:space-y-3`} data-pay-bar="">
      {!held && !opening && payWaitsOn && (
        <p id={`${addressId}-pay-waits`} className="text-ds-14 font-semibold text-foreground max-lg:px-2" data-pay-waits-on="">
          {payWaitsOn}{discountWait === "failed" && !payOver && !tradeFirst && <>{" "}<InlineTextButton data-bundle-retry="" onClick={() => onDiscountRetry?.()}>{t("dbuy.co.bundleRetry")}</InlineTextButton></>}
          {tradeFirst && !payOver && (
            <>
              {" "}
              <InlineTextButton data-go-to-trade=""
                onClick={() => document.querySelector(`[data-checkout-seller="${sellerId}"][data-checkout-kind="trade"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                {t("dbuy.co.goToTrade")}
              </InlineTextButton>
            </>
          )}
        </p>
      )}
      <Button
        type="button"
        variant="primary"
        aria-describedby={!held && !opening && payWaitsOn ? `${addressId}-pay-waits` : undefined}
        className="w-full px-5 text-ds-16 font-semibold"
        disabled={held || opening || !!tradeFirst || !!discountWait || offered.length === 0 || (delivering && !liveQuote) || (shipping && !shipQuote) || (sellerDelivering && !sdReady) || !meetupReady || !placeReady || !pickupTimeReady || !!split?.cardPartTooSmall || payOver}
        onClick={async () => {
          setOpening(true);
          setGiftError(null);
          rememberPaying(sellerId);
          try {
            await porchPlaces.whenPicked();
            const res = await startCheckoutPayment(sellerId, chosen, sellerDelivering ? slot : timedPickup ? pickupStart : null, sellerDelivering ? handoff : null,
              sellerDelivering ? sdRate : delivering ? liveQuote?.delivery_cents ?? null : null, shipping ? shipQuote?.quote_id ?? null : null,
              gift?.id ?? null, asksForEmbeddedCheckout(embeddedOn));
            // The gift's balance moved (spent, or a leftover split off): the picker reads it again.
            if (gift) invalidateGiftBalances(qc);
            if (res.paid && res.giftCents > 0) {
              toast(t("dbuy.co.paidGift"));
              invalidateTrades(qc);
              setOpening(false);
              navigate(`/declutter?view=cart&paid=1${res.orderId ? `&order=${encodeURIComponent(res.orderId)}` : ""}`);
              return;
            }
            if (res.paid) {
              toast(t("dbuy.co.alreadyPaid"));
              invalidateTrades(qc);
              setOpening(false);
              return;
            }
            if (!res.page) {
              // Neither paid nor a page we can show: never claim it was paid (lh-silent-failure review 11-27).
              report(new Error("declutter-checkout answered no page"), { tags: { area: "embedded_checkout" } });
              toast.error(declutterErrorMessage(new Error("payment_unavailable")));
              invalidateTrades(qc);
              setOpening(false);
              return;
            }
            const embedded = res.page.kind === "embedded";
            await checkoutPage.open(res.page, () => {
              setOpening(false);
              invalidateTrades(qc);
              // H3: closing our sheet unpaid is the embedded twin of the hosted page's cancel_url (back=1).
              if (embedded) trackFunnel("returned_from_stripe", { detail: "back" });
              onBack();
            });
          } catch (err) {
            const giftWords = gift ? giftPayErrorMessage(err) : null;
            if (giftWords) {
              // The gift was refused (expired meanwhile, set aside for another order, a card part under $0.50): say so
              // under the gift choice in the server's words, and read the gifts again.
              setGiftError(giftWords);
              // Back to card only: the split line goes and Pay shows the whole amount again.
              if (gift && refusalRetiresGift(giftWords)) { setGiftRefused((r) => ({ ...r, [gift.id]: giftWords })); setGiftPick(null); }
              invalidateGiftBalances(qc);
            } else if (sellerDelivering) {
              // A time taken by someone else meanwhile: say so, show the times again, ask for a new pick.
              toast.error(sellerDeliveryErrorMessage(err));
              if ((err as { message?: string } | null)?.message === "slot_unavailable") setSlot(null);
              // The seller changed their delivery price meanwhile: the offer is read again, so the
              // screen shows the new price before the buyer taps Pay again.
              void qc.invalidateQueries({ queryKey: sdKey });
            } else {
              toast.error(meetingUp ? meetupErrorMessage(err) : declutterErrorMessage(err));
              // B110: a pickup time no longer open (or outside the hours): show the times again, ask for a new pick.
              if ((err as { message?: string } | null)?.message === "invalid_slot") setPickupPick(null);
              // Q1930: the Helpr delivery price moved since the quote: price it again, so the
              // screen shows the new price before the buyer taps Pay again.
              if (delivering && (err as { message?: string } | null)?.message === "delivery_rate_changed") priceIt.mutate(undefined);
            }
            // DEC-132: a checkout that is gone or changed is read again, so Pay never repeats the same refusal.
            if (CHECKOUT_GONE.has((err as { message?: string } | null)?.message ?? "")) invalidateTrades(qc);
            // porch_place_needed after a read that stalled, or a place saved since: show the picker it asks for.
            if (needsPlace) void porchPlaces.reread(err);
            // DEC-123: a Pay by card only in a hold's last minutes, with a gift set aside on the open page: the gift is
            // picked again (the server's words say to choose it) and the gifts are read again.
            if ((err as { message?: string } | null)?.message === "gift_set_aside_on_page") {
              setGiftPick(undefined);
              invalidateGiftBalances(qc);
            }
            setOpening(false);
          }
        }}
      >
        {/* Area 05 #19 (11-18): with the delivery or postage not priced yet, the figure would leave it out; the button
            names the step instead (it is disabled until then: payWaitsOn). */}
        {held ? t("dbuy.co.confirming") : opening ? t("dbuy.co.opening") : delivering && !liveQuote ? t("dbuy.co.deliveryFirst")
          : shipping && !shipQuote ? t("dbuy.co.shipFirst")
          : split?.onCardCents === 0 ? t("dbuy.co.payGift") : t("dbuy.co.pay", { amount: exact(payButtonCents(split, payCents)) })}
      </Button>
      </div>
      {/* Q2633 (owner rule: no line under the buttons): Pay is the last thing in the bill. The secure-page line went, and
          the Add a Helpr offer is on the paid order card (DeclutterAddHelpr), so it no longer sits under Pay. */}
    </div>
    {checkoutPage.sheet}
    </div>
  );
}

/** Row 62 (B44): the switch is off for this member, but they agreed a sale: finish it here. */
export function FinishSalesView() {
  const { t } = useLanguage();
  return (
    <AppPage title="Declutter">
      <DeclutterNotice title={t("dbuy.co.closedTitle")}>
        {t("dbuy.co.closedBody")}
      </DeclutterNotice>
      {/* FTU-1156: no "your cart is empty, tap Buy" while nothing new can start; buyer cards look the same as on Buying. */}
      <CartView hideEmpty />
      <FinishBuyerOrders />
      <SalesWaiting />
      <PaidOrders side="seller" />
    </AppPage>
  );
}

/** The buyer's cart (rows 13, 20-22, 24, 38, 59): one checkout per seller. */
export function CartView({ hideEmpty = false }: { hideEmpty?: boolean } = {}) {
  const { t } = useLanguage();
  const cart = useQuery({ queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart });
  // B-1: back from the payment page, the cart is read again until the paid checkout leaves it; its Pay is off meanwhile.
  const settling = usePaySettling();
  // BUY-15: each cart line shows its item's first photo (none at either width before).
  const lineItemIds = useMemo(() => [...new Set((cart.data ?? []).filter((l) => l.my_side === "buyer" && l.status === "in_cart" && l.item_id)
    .map((l) => l.item_id as string))].sort(), [cart.data]);
  const photos = useQuery({ queryKey: ["declutter", "photos", lineItemIds.join(",")], queryFn: () => fetchPhotos(lineItemIds), enabled: lineItemIds.length > 0 });
  const cover = useMemo(() => firstPhotos(photos.data ?? []), [photos.data]);
  // DEC-122 / DEC-131: re-renders when a line's time ends (and reads the cart again) and every 30 s while lines wait.
  useCartClock(cart.data, () => void cart.refetch());
  if (cart.isError) {
    return <ErrorState variant="inline" title={t("dbuy.co.cartFailed")} body={declutterErrorMessage(cart.error)} onRetry={() => void cart.refetch()} />;
  }
  if (cart.isLoading) return <p className="text-ds-13 text-muted-foreground" role="status">{t("dbuy.co.cartLoading")}</p>;
  const mine = (cart.data ?? []).filter((l) => l.my_side === "buyer");
  // Only lines still inside their hold: checkout drops expired ones (money review #10).
  const now = Date.now();
  const waiting = mine.filter((l) => l.status === "in_cart" && new Date(l.checkout_by).getTime() > now);
  const { bySeller, tradeSellers } = groupCartLines(waiting);
  // DEC-122 (Q1-05 review 3): a paid checkout shows only the lines Pay still covers; a line past its pay_until leaves it
  // while another is payable (declutter_start_checkout leaves it out), and stays only when all are past, so Pay says so.
  const groups = [...bySeller.entries()].map(([key, lines]) => [key, lines.every((l) => l.price_cents === 0) ? lines : linesStillPayable(lines, now)] as const);
  const shown = groups.flatMap(([, lines]) => lines);
  // FTUD-78: a Buy now hold that just ran out says so for a few minutes, instead of the line silently vanishing.
  const ranOut = ranOutLines(mine, now);
  const ranOutNote = ranOut.length > 0 && (
    <p className="text-ds-13 text-muted-foreground" role="status" data-cart-ran-out="">
      {ranOut.length === 1 ? t("dbuy.co.ranOutOne", { title: ranOut[0].item_title }) : t("dbuy.co.ranOutMany", { n: ranOut.length })}
    </p>
  );
  // FTUD-13: the paid checkouts (not free claims or trades), each its own payment with its own fee.
  const multiNote = multiSellerNote(groups.filter(([, lines]) => !lines.every((l) => l.price_cents === 0) && !lines.some(isTradeLine)).length);
  if (hideEmpty && waiting.length === 0) return <><PaySettlingNotice s={settling} />{ranOutNote}</>;
  return (
    <section className="space-y-3" aria-label={cartSectionWords(shown).title /* DA-4: "Claimed" when all free */}>
      <SectionHeading title={cartSectionWords(shown).title} todo={bySeller.size /* DEC-130: one per checkout card, like Home and the dock badge */} todoWords={cartSectionWords(shown).todoWords} />
      {/* FTUD-13: 2+ paid checkouts are 2+ payments, each with its own fee; said once, under the heading. */}
      {multiNote && <p className="text-ds-13 text-muted-foreground" data-cart-multi-seller="">{multiNote}</p>}
      {ranOutNote}
      <PaySettlingNotice s={settling} holdBy={waiting.length > 0 ? groups.map(([, lines]) => lines.every((l) => l.price_cents === 0) ? lines.map((l) => l.checkout_by).sort()[0] : payUntilOf(lines)).sort()[0] : undefined} />
      {waiting.length === 0 ? (
        <DeclutterNotice title={t("dbuy.co.cartEmpty")}>{t("dbuy.co.cartEmptyBody")}</DeclutterNotice>
      ) : (
        groups.map(([key, lines], i) => {
          const sellerId = key.split(":")[0];
          const trade = lines.some(isTradeLine);
          // F350: the paid card of a seller whose trade is still waiting cannot pay yet (the server links the trade
          // line into the order and refuses it); it names the trade and points at its card.
          const tradeWaiting = !trade && tradeSellers.has(sellerId) ? waiting.find((l) => l.seller_id === sellerId && isTradeLine(l))?.item_title ?? null : null;
          const soonest = lines.map((l) => l.checkout_by).sort()[0];
          // DEC-122: a paid checkout's time is when Pay stops working (declutter_my_cart.pay_until).
          const payBy = lines.every((l) => l.price_cents === 0) ? soonest : payUntilOf(lines);
          // The Free section (20261027170717): an all-free group never reaches a payment page.
          const allFree = lines.every((l) => l.price_cents === 0);
          return (
            <section key={key} className={`rounded-2xl border border-border bg-card p-4 space-y-3 scroll-mt-4 max-lg:border-0 max-lg:bg-transparent max-lg:p-0${i > 0 ? " max-lg:border-t max-lg:border-border max-lg:pt-4" : ""}`} aria-label={t("dbuy.co.checkoutN", { n: i + 1 })} data-checkout-seller={sellerId} data-checkout-kind={trade ? "trade" : "paid"}>
              {/* Board 161: several items from one seller are one checkout, one pickup and ONE buyer fee on the total. */}
              {/* Said once (lead 2026-10-28: the card read "From one seller · one checkout" then "One checkout, one pickup,
                  one payment."): the heading names the checkout, the line under it (2+ items) what they share. */}
              <CheckoutCardHead allFree={allFree} count={lines.length} trade={trade} sellerName={lines.find((l) => l.seller_name)?.seller_name ?? null} />
              {/* FTUD-315: the line prices are one item with its fee, or (2+ items, one fee on the total) the seller's
                  prices; the column says which, so the figure never changes meaning unlabeled as the cart grows. */}
              {!allFree && !trade && (
                <p className="text-right text-ds-12 font-semibold text-muted-foreground" data-cart-price-col="">{cartPriceColumnLabel(lines.length)}</p>
              )}
              <ul className="space-y-2">
                {lines.map((l) => (
                  <li key={l.line_id} className="flex items-center justify-between gap-3 text-ds-13 min-w-0" data-cart-line="" data-cart-item={l.item_id ?? undefined}>
                    <CartThumb path={l.item_id ? cover.get(l.item_id) : undefined} />
                    {l.item_id ? (
                      // NIGHT-BUYINGpresse-3: the title link was 20 px tall on a phone; it is now a 44 px tap.
                      // Q2636: the title wraps to two lines instead of a one-line cut ("Oak rocking cha…").
                      <Link to={`/declutter/item/${l.item_id}`} className="flex min-h-11 min-w-0 items-center" title={l.item_title}><span className="line-clamp-2 break-words">{l.item_title}</span></Link>
                    ) : (
                      <span className="line-clamp-2 min-w-0 break-words" title={l.item_title}>{l.item_title}</span>
                    )}
                    {/* Audit 12-1 #43: a one-item checkout's line is the buyer's one price, fee included, the same figure as Buy now and
                        Pay. With 2+ items the one service fee is charged once on the total, so each line stays the item price and
                        the breakdown below adds the fee. */}
                    <span className="ml-auto shrink-0 font-semibold tabular-nums text-[hsl(var(--accent-ink))]">{cartLinePriceLabel(l, lines.length, t("dbuy.co.trade"), t("dbuy.co.free"))}</span>
                    <RemoveFromCart line={l} sellerId={l.seller_id} paidCount={lines.filter((x) => x.price_cents > 0 && x.source !== "swap").length} />
                  </li>
                ))}
              </ul>
              <CartHold sellerId={sellerId} checkoutBy={payBy} allFree={allFree} lines={lines} timeLeft={timeLeft(payBy)} />
              {allFree ? (
                <FreeCheckoutForSeller sellerId={sellerId} porchOk={lines.every((l) => l.porch_ok !== false)} ways={waysEveryLineAllows(lines)} onDone={() => void cart.refetch()} trade={lines.every((l) => l.source === "swap")} />
              ) : (
                <PayWithBundle sellerId={sellerId} lines={lines} porchOk={lines.every((l) => l.porch_ok !== false)} onBack={() => void cart.refetch()}
                  held={settling.settling && (settling.sellerId === null || settling.sellerId === sellerId)} tradeFirst={tradeWaiting} payUntil={payBy} />
              )}
            </section>
          );
        })
      )}
    </section>
  );
}
