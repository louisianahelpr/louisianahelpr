/**
 * The item page's ONE pickup block (owner mockup 11-01, Mockups 1 and 2: "Pickup: one block, no repeats"; A3-47):
 *   Porch pickup · New Iberia or Delcambre
 *   Every day 7 AM–9 PM
 *   Meet at a safe spot
 *   Sat 9 AM–12 PM, Sun 1–5 PM · you pick the spot at checkout
 *   Helpr delivery
 *   Exact address after you pay
 * One line per way the seller ticked (checkout's words, HANDOVER_TITLE), its hours under it in one time format
 * (weekHoursLine: days in week order from today). The porch line names the pickup places' cities (else the item's
 * area) and their hours (identical ones once, else "City: hours"); the usual times go under the way they belong to
 * (itemTimesPlan). The address note is said once, last, and only when a way goes to the seller's place (A3-55).
 * The reads and their cache keys are the ones ItemPickupWays / ItemHandoverTimes / ItemPickupDisplay use.
 */
import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchGuestSellerFirstName, fetchItemHandovers, fetchItemSellerDeliveryTerms, fetchItemShip, fetchSellerCard, type SellerDeliveryTerms, type SellerHandover } from "@/lib/declutter/api";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { useFeature } from "@/hooks/useFeature";
import { formatName } from "@/lib/utils";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchItemPickupWindows } from "@/lib/declutter/handover";
import { weekHoursLine } from "@/lib/declutter/pickupSlots";
import { fetchItemPickupPlaces } from "@/lib/declutter/porchPlaces";
import { noDeliveryWay } from "@/lib/declutter/pickupWords";
import { handoverTitle, handoverWords } from "./handoverCopy";
import "@/lib/i18n/enDeclPanels";
import { t, useLanguage } from "@/lib/i18n/language";
import { itemTimesPlan } from "./ItemHandoverTimes";

const ORDER: SellerHandover[] = ["porch", "meetup", "seller_delivery", "delivery"];

/** What a way means for the buyer: the checkout's line, without "Address after you pay" where the note says it. */
function wayWords(way: string): string {
  if (way === "porch" || way === "pickup_home" || way === "ship") return t(`pb.words.${way}`);
  return handoverWords(way as SellerHandover);
}

/**
 * When the exact pickup address is shared, said to whoever is reading (audit DC-7: the seller is not the one paying).
 * F049 (UI audit 11-09): a free item's line is a whole sentence naming the giver ("You'll get the exact address if
 * Lexi picks you."); "the giver" only while no first name is known.
 */
function addressNote(free: boolean, isSeller: boolean, giver: string | null): string {
  // Audit 11-10 F359d: a free item has no buyers; the giver picks who gets it.
  if (isSeller) return free ? t("pb.noteFreeSeller") : t("pb.noteSeller");
  return free ? t("pb.noteFree", { giver: giver ?? t("pb.theGiver") }) : t("pb.noteBuyer");
}

/**
 * The giver's first name for a free item's line, from the reads the page already makes (the same keys): a guest's
 * declutter_guest_seller_first_name (DeclutterGuestSeller), a member's seller card (DeclutterSellerCard).
 */
function useGiverFirstName(itemId: string, sellerId: string, guest: boolean, enabled: boolean): string | null {
  const guestName = useQuery({ queryKey: ["declutter", "guest-seller", itemId], queryFn: () => fetchGuestSellerFirstName(itemId), enabled: enabled && guest });
  const card = useQuery({ queryKey: ["declutter", "seller-card", sellerId], queryFn: () => fetchSellerCard(sellerId), enabled: enabled && !guest });
  if (guest) return guestName.data?.trim() || null;
  const name = card.data?.name?.trim();
  return name ? formatName(name).split(" ")[0] : null;
}

/** "A or B" / "A, B or C". */
/** DEC-065: "Seller delivers: $10 within 15 miles" / "Seller delivers: free within 15 miles". */
export function sellerDeliveryTitle(d: SellerDeliveryTerms): string {
  const miles = d.radius_miles === 1 ? t("pb.sd.oneMile") : t("pb.sd.miles", { n: d.radius_miles });
  return d.rate_cents > 0 ? t("pb.sd.priced", { price: formatPrice(d.rate_cents), miles }) : t("pb.sd.free", { miles });
}

function orList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} ${t("pb.or")} ${xs[xs.length - 1]}`;
}

/**
 * F120 (UI audit 11-09, lead OK): the page's top line already names the item's area, so the pickup line names a town
 * only where it differs: "" when the only town is the item's area, " · also Delcambre" when the places add towns to
 * it, " · Delcambre" when none is the item's area.
 */
export function townsWords(cities: string[], areaLabel: string): string {
  const same = (c: string) => c.trim().toLowerCase() === areaLabel.trim().toLowerCase();
  const others = cities.filter((c) => c && !same(c));
  if (others.length === 0) return "";
  return cities.some(same) ? ` · ${t("pb.also")} ${orList(others)}` : ` · ${orList(others)}`;
}

export function ItemPickupBlock({ itemId, sellerId, guest, porchOk, areaLabel, free, isSeller, showAddressNote, readTimes, deliveryAlways = false }: {
  itemId: string; sellerId: string; guest: boolean; porchOk: boolean; areaLabel: string; free: boolean; isSeller: boolean;
  /** FTU-1053: a paid item this viewer can buy, where checkout always offers Helpr delivery (wayAllowed, DC-4). */
  deliveryAlways?: boolean;
  /** DA-6: the member who already bought or claimed it gets no "after you pay" words. */
  showAddressNote: boolean;
  /** Times and places are read only while the item is for sale (the server answers nothing else); a guest too (V-213). */
  readTimes: boolean;
}) {
  useLanguage();
  const ways = useQuery({ queryKey: ["declutter", "item-handovers", itemId], queryFn: () => fetchItemHandovers(itemId) });
  const giver = useGiverFirstName(itemId, sellerId, guest, free && !isSeller && showAddressNote);
  // V-213: a guest reads the guest reads (anon only; city, days and hours), under their own key so a sign-in reads fresh.
  const who = guest ? ["guest"] : [];
  const places = useQuery({ queryKey: ["declutter", "item-pickup-places", itemId, ...who], queryFn: () => fetchItemPickupPlaces(itemId, guest), enabled: readTimes, retryOnMount: false });
  const hasPlaces = !readTimes ? false : places.isPending ? null : Array.isArray(places.data) && places.data.length > 0;
  const plan = itemTimesPlan(ways.data, hasPlaces);
  // FTUD-3: "Can ship" when the seller picked a box, only while declutter_shipping is on (a free item never ships).
  const shippingOn = useFeature("declutter_shipping");
  const ship = useQuery({ queryKey: ["declutter", "item-ship", itemId, ...who], queryFn: () => fetchItemShip(itemId), enabled: shippingOn && !free });
  const usual = useQuery({
    queryKey: ["declutter", "item-pickup-windows", itemId, ...who],
    queryFn: () => fetchItemPickupWindows(itemId, guest),
    enabled: readTimes && !!plan.usual,
  });
  // DEC-065: the seller's own delivery price and range, read only when the listing offers it.
  const sellerDelivers = Array.isArray(ways.data) && ways.data.includes("seller_delivery");
  const terms = useQuery({ queryKey: ["declutter", "item-seller-delivery", itemId, ...who], queryFn: () => fetchItemSellerDeliveryTerms(itemId), enabled: sellerDelivers });
  const way = noDeliveryWay(ways.data);
  const plainHeading = t(way === "none" ? "pb.delivery" : way === "meetup" ? "pb.meetup" : "pb.pickup");

  // A3-47 (owner mockup 11-01): one line per way, its hours under it, the address note once at the end.
  const ticked = Array.isArray(ways.data) ? ORDER.filter((w) => ways.data!.includes(w)) : null;
  const placeList = plan.places && Array.isArray(places.data) ? places.data : [];
  const cities = placeList.length > 0 ? [...new Set(placeList.map((p) => p.area).filter(Boolean))] : [areaLabel];
  const usualLine = usual.data ? weekHoursLine(usual.data) : "";
  // The porch places' hours: identical ones once, otherwise "City: hours" each.
  const hourLines = placeList.map((p) => ({ area: p.area, hours: weekHoursLine(p.windows, p.weekdays) })).filter((h) => h.hours);
  const distinct = [...new Set(hourLines.map((h) => h.hours))];
  const placeHours = distinct.length === 1 ? distinct[0] : hourLines.map((h) => `${h.area}: ${h.hours}`).join("; ");
  const pickupUsual = plan.usual === "Pickup times" || plan.usual === "Pickup and meetup times" ? usualLine : "";
  const rows: { way: string; title: string; hours: string }[] = [];
  const porch = ticked === null ? porchOk : ticked.includes("porch");
  const towns = townsWords(cities, areaLabel);
  if (porch) rows.push({ way: "porch", title: `${handoverTitle("porch")}${towns}`, hours: placeHours || pickupUsual });
  if (ticked === null && !porchOk) rows.push({ way: "pickup_home", title: `${handoverTitle("pickup_home")}${towns}`, hours: pickupUsual });
  if (ticked?.includes("meetup")) {
    const meetHours = plan.usual === "Meetup times" || plan.usual === "Pickup and meetup times" ? usualLine : "";
    rows.push({ way: "meetup", title: handoverTitle("meetup"), hours: [meetHours, t("pb.pickSpot")].filter(Boolean).join(" · ") });
  }
  // FTUD-65: Helpr delivery says its flat price on its own line ("Helpr delivery: $5 to your door ($50 for large items)").
  const deliveryTitle = t("pb.deliveryPriced");
  for (const w of ["seller_delivery", "delivery"] as const) {
    if (!ticked?.includes(w)) continue;
    if (w === "delivery") rows.push({ way: w, title: deliveryTitle, hours: "" });
    else rows.push({ way: w, title: terms.data ? sellerDeliveryTitle(terms.data) : handoverTitle(w), hours: terms.data?.free_over_cents && terms.data.rate_cents > 0 ? t("pb.sd.freeOver", { over: formatPrice(terms.data.free_over_cents) }) : "" });
  }
  // DEC-045 fold (deep audit 12-03): Helpr delivery is always allowed on a paid item (DC-4, 20261030045905) though the
  // sell flow never saves it as a tick, so a paid item with no ticks lists it instead of "hasn't said how".
  const noWays = ticked !== null && ticked.length === 0 && free;
  if (!free && ticked !== null && ticked.length === 0) rows.push({ way: "delivery", title: deliveryTitle, hours: "" });
  // FTU-1053 (fix queue 1203, Q4-44): checkout always offers Helpr delivery on a paid item, so the block says so too,
  // not only the ways the seller ticked (a porch-only listing read "no delivery" here and a delivery price table above).
  if (deliveryAlways && !free && !rows.some((r) => r.way === "delivery")) rows.push({ way: "delivery", title: deliveryTitle, hours: "" });
  // FTUD-3: shipping is one more way. A ship-only listing (posted from outside Louisiana, 20261212040000) has no other.
  const ships = shippingOn && !free && !!ship.data?.box;
  const shipOnly = ships && ship.data?.shipOnly === true;
  if (shipOnly) rows.splice(0, rows.length);
  if (ships) rows.push({ way: "ship", title: t("pb.canShip"), hours: shipOnly ? t("pb.shipOnly") : "" });
  // FTUD-65: a list that holds Helpr delivery (or shipping) is not all "Pickup": it is headed "Ways to get it".
  const heading = rows.some((r) => r.way === "delivery" || r.way === "ship") ? t("pb.waysToGet") : plainHeading;
  // Said once, last, and only for a way that goes to the seller's place (never under delivery: A3-55).
  const note = showAddressNote && rows.some((r) => r.way === "porch" || r.way === "pickup_home") ? addressNote(free, isSeller, giver) : "";
  const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
  // FTU-0777 / FTU-1765 (fix queue 12-03): a buyer from Facebook doesn't know what "Porch pickup" or "Meet at a safe
  // spot" means, so each way says it in the checkout's words (ho.words). The address note below still says when the
  // address comes, so the porch and door lines here leave that sentence out (pb.words.*). Not for a free item (the
  // giver picks who gets it) or the seller's own view.
  const showWords = !free && !isSeller;

  // DEC-060 (fix queue 1203, Q4-44): until the ways are read the block draws no way at all. It used to fall back to
  // porch_ok and say "Meet at the seller's home" on a meetup-only listing, then flip; a failed read stayed wrong.
  if (ways.isPending || ways.isError) {
    return (
      <section className="space-y-1" aria-label={t("pb.pickup")} aria-busy={ways.isPending} data-item-pickup-block="" data-pickup-ways-state={ways.isPending ? "loading" : "error"}>
        {ways.isPending ? <Skeleton className="h-12 w-full" /> : (
          <ErrorState variant="inline" title={t("pb.waysError")} body={declutterErrorMessage(ways.error)} onRetry={() => void ways.refetch()} />
        )}
      </section>
    );
  }

  return (
    <section className="space-y-0.5" aria-labelledby="declutter-pickup" data-item-pickup-block="">
      <h2 id="declutter-pickup" className="text-base font-semibold">{shipOnly ? t("pb.canShip") : heading}</h2>
      {noWays ? (
        <p className="text-ds-13" data-pickup-ways="">{t("pb.noWays")}</p>
      ) : (
        <ul className="space-y-1.5" data-pickup-ways="">
          {rows.map((r) => (
            <li key={r.way} data-pickup-way={r.way}>
              <p className="text-ds-15 [overflow-wrap:anywhere]">{r.title}</p>
              {showWords && <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]" data-item-pickup-words={r.way}>{wayWords(r.way)}</p>}
              {r.hours && <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]" data-item-pickup-hours={r.way}>{cap(r.hours)}</p>}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="pt-1 text-ds-13 text-muted-foreground" data-item-address-note="">{cap(note)}</p>}
      {readTimes && places.isError && (
        <ErrorState variant="inline" title={t("pb.placesError")} body={declutterErrorMessage(places.error)} onRetry={() => void places.refetch()} />
      )}
      {readTimes && usual.isError && (
        <ErrorState variant="inline" title={t("pb.timesError")} body={declutterErrorMessage(usual.error)} onRetry={() => void usual.refetch()} />
      )}
    </section>
  );
}
