/**
 * D-NEW11 (owner request 2026-10-29): the pickup-day card, on top of Buying. On a day the buyer has pickups booked, one
 * card with each one's place, time and directions, "I'm on my way" (it only tells the seller: declutter_on_my_way moves
 * no money and changes no order), and, with more than one place, one link for the whole route.
 *
 * Reads the same queries as the order cards (their keys), so it adds no request for what they already read. The address
 * reads are the server's own rule (declutter_address_access): a meetup never shows the seller's home.
 */
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CalendarCheck, Navigation } from "lucide-react";
import { fetchItemAddress, fetchMyHandover, onMyWay, type MyBooking } from "@/lib/declutter/handover";
import { fetchOrderMeetup, meetupMapUrl } from "@/lib/declutter/meetup";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { routeMapsUrl } from "@/lib/declutter/route";
import { fetchSpotSetBySeller } from "@/lib/declutter/confirmSpot";
import { mapsSearchUrl } from "@/lib/mapsLink";
import { pickupsToday, type PickupOrderLike, type PickupToday } from "@/lib/declutter/pickupDay";
import { clockOnlyWords, fetchOrderPickupTimes, orderPickupTimesKey, type OrderPickupTimes } from "@/lib/declutter/orderPickupTimes";
import { t, useLanguage } from "@/lib/i18n/language";
import { orderClock } from "@/lib/declutter/timeLeft";
import "@/lib/i18n/enDeclBuy";

// FTU-0832: Central, like the rest of the order card (orderWhen), never the device's own zone.
const clock = orderClock;
/** FTU-0832: the same Louisiana date, so "Today" matches the Central times beside it on a phone set to another zone. */
const centralDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const sameCentralDay = (iso: string, now: Date) => centralDay(new Date(iso)) === centralDay(now);

/**
 * DEC-178 / FTU-1153 (deep audit 12-03): a porch booking made at checkout has no porch_until; its time is the order's
 * 2-hour window (pickup_slot_start / _end, the order card's own read). The card said "Today, any time" for a 3-5 PM
 * window, so a buyer could go at 9 AM. It now says the window, "until" only when the seller left it out longer, and
 * "any time" only for an old whole-day porch booking (porch_mode all_day).
 */
export function timeWords(p: PickupToday, row: OrderPickupTimes | null | undefined, now = new Date()): string {
  const b = p.booking;
  if (p.order.handover === "porch") {
    const start = row?.pickup_slot_start ?? null;
    const end = row?.pickup_slot_end ?? null;
    const window = start && end && sameCentralDay(start, now) ? { start, end } : null;
    if (b.porch_until && (!window || Date.parse(b.porch_until) > Date.parse(window.end))) return t("dbuy.pd.todayUntil", { time: clockOnlyWords(b.porch_until) });
    if (window) return t("dbuy.pd.todayAt", { time: clockOnlyWords(window.start, window.end) });
    return b.porch_mode === "all_day" ? t("dbuy.pd.todayAnyTime") : t("dbuy.pd.today");
  }
  return b.slot_start && b.slot_end ? t("dbuy.pd.slot", { start: clock(b.slot_start), end: clock(b.slot_end) }) : t("dbuy.pd.today");
}

function OnMyWayButton({ orderId, sent }: { orderId: string; sent: boolean }) {
  const qc = useQueryClient();
  const go = useMutation({
    mutationFn: () => onMyWay(orderId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["declutter", "bookings"] }),
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (sent || go.isSuccess) return <p className="text-ds-13 font-semibold text-[hsl(var(--sage-ink))]" role="status">{t("dpd.onWaySent")}</p>;
  return (
    <Button type="button" size="sm" className="py-2 text-ds-13 font-semibold tracking-normal shadow-none" disabled={go.isPending} onClick={() => go.mutate()}>
      {t("dpd.onWay")}
    </Button>
  );
}

export function PickupDayCard({ orders, bookings, held }: { orders: PickupOrderLike[]; bookings: MyBooking[] | undefined; held?: ReadonlySet<string> }) {
  useLanguage(); // FTU-0825 (fix queue 12-03 Q3-43): every line of the card in the member's language (dpd.*).
  const today = pickupsToday(orders, bookings ?? [], new Date(), held);
  // The first line's address stands for the order's stop; an order with lines at two addresses also lists them on its own card.
  const places = useQueries({
    queries: today.map((p) => p.order.handover === "meetup"
      ? { queryKey: ["declutter", "order-meetup", p.order.orderId], queryFn: () => fetchOrderMeetup(p.order.orderId) }
      : { queryKey: ["declutter", "address", p.order.lines[0]?.item_id], queryFn: () => (p.order.lines[0]?.item_id ? fetchItemAddress(p.order.lines[0].item_id) : Promise.resolve(null)) }),
  });
  // FTU-0850: a seller the map couldn't place set the spot by standing there, so a search of those words drops the pin in
  // town. Asked only once the address came with a point; every other address goes to Maps as its words (mapsLink.ts).
  const setBySeller = useQueries({
    queries: today.map((p, i) => {
      const itemId = p.order.handover === "meetup" ? null : p.order.lines[0]?.item_id ?? null;
      const a = places[i]?.data as { pickup_lat?: number | null } | null | undefined;
      return {
        queryKey: ["declutter", "spot-set-by-seller", itemId],
        queryFn: () => (itemId ? fetchSpotSetBySeller(itemId) : Promise.resolve(false)),
        enabled: !!itemId && a?.pickup_lat != null,
      };
    }),
  });
  // BUY-6 (buying audit 10-30 #6): a porch pickup offered "I'm on my way" and Directions before the seller put it
  // out, against the app's own "Don't go until we tell you it's on the porch". The porch photo (set_out_at) is on
  // the handover row, read with the order card's own key, so nothing is read twice.
  const porchRows = useQueries({
    queries: today.map((p) => ({
      queryKey: ["declutter", "handover", p.order.orderId],
      queryFn: () => fetchMyHandover(p.order.orderId),
      enabled: p.order.handover === "porch",
    })),
  });
  // DEC-178: the porch window, from the order card's own read and key (PickupStatus), so nothing is read twice.
  const porchTimes = useQueries({
    queries: today.map((p) => ({
      queryKey: orderPickupTimesKey([p.order.orderId]),
      queryFn: () => fetchOrderPickupTimes([p.order.orderId]),
      enabled: p.order.handover === "porch",
    })),
  });
  if (today.length === 0) return null;
  const stops = today.map((p, i) => {
    const r = places[i]?.data as { spot_name?: string; spot_address?: string; spot_lat?: number; spot_lng?: number; pickup_address?: string; pickup_lat?: number | null; pickup_lng?: number | null } | null | undefined;
    if (p.order.handover === "meetup") {
      return r?.spot_name
        ? { unconfirmed: false, byPoint: false, reading: false, name: r.spot_name, address: r.spot_address ?? null, map: meetupMapUrl({ spot_lat: r.spot_lat ?? 0, spot_lng: r.spot_lng ?? 0, spot_name: r.spot_name }) }
        : { unconfirmed: false, byPoint: false, reading: false, name: null, address: null, map: null };
    }
    // FTU-0850: no point yet (the seller has not confirmed the spot): the address, no Directions, and why. Until we know
    // which kind of address it is, no Directions either: never a pin that may be wrong.
    const unconfirmed = !!r?.pickup_address && (r.pickup_lat == null || r.pickup_lng == null);
    const bySeller = setBySeller[i]?.data;
    return {
      unconfirmed, byPoint: bySeller !== false, reading: !unconfirmed && !!setBySeller[i]?.isLoading, name: null, address: r?.pickup_address ?? null,
      map: !r?.pickup_address || r.pickup_lat == null || r.pickup_lng == null || bySeller === undefined ? null
        : bySeller ? meetupMapUrl({ spot_lat: r.pickup_lat, spot_lng: r.pickup_lng, spot_name: r.pickup_address })
          : mapsSearchUrl(r.pickup_address),
    };
  });
  // The route goes by addresses only, so a stop the map can't find by its address stays out of it.
  const route = routeMapsUrl(stops.map((s) => ({ address: s.byPoint ? null : s.address })));
  const routeSkips = stops.some((s) => s.byPoint && !s.reading && s.address);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-4" aria-label={t("dpd.aria")}>
      <h2 className="text-base font-semibold flex items-center gap-2">
        <CalendarCheck className="h-4 w-4 text-primary" aria-hidden />
        {today.length === 1 ? t("dpd.one") : t("dpd.many", { n: today.length })}
      </h2>
      <ul className="space-y-4">
        {today.map((p, i) => {
          const s = stops[i];
          const notOut = p.order.handover === "porch" && !porchRows[i]?.data?.set_out_at;
          return (
            <li key={p.order.orderId} className={i > 0 ? "space-y-2 border-t border-border pt-4" : "space-y-2"}>
              <p className="text-ds-15 font-semibold leading-snug line-clamp-2">{p.order.lines.map((l) => l.item_title).join(", ")}</p>
              <p className="text-ds-13">{timeWords(p, porchTimes[i]?.data?.[0])}</p>
              {places[i]?.isError
                ? <p className="text-ds-13" role="alert">{t("dbuy.pd.placeFailed")}</p>
                : (s.name || s.address) && <p className="text-ds-13 font-medium break-words">{[s.name, s.address].filter(Boolean).join(", ")}</p>}
              {s.unconfirmed && <p className="text-ds-13" data-spot-unconfirmed="">{t("dpd.spotUnconfirmed")}</p>}
              {notOut ? (
                <p className="text-ds-13 text-muted-foreground" data-porch-not-out="">{t("dpd.notOut")}</p>
              ) : (
              <div className="flex flex-wrap items-center gap-2">
                {/* Q2628 (audit 1102c R3): nobody meets on a porch pickup, so "I'm on my way" told no one anything useful and
                    sat over the order card's "I got it" as a second primary. A porch stop keeps only Directions. */}
                {p.order.handover !== "porch" && <OnMyWayButton orderId={p.order.orderId} sent={p.onWay} />}
                {s.map && (
                  // FTU-1177: the shared Button, beside "I'm on my way", never a hand-made pill.
                  <Button asChild variant="outline" size="sm" className="rounded-full">
                    <a href={s.map} target="_blank" rel="noopener noreferrer">
                      <Navigation className="h-4 w-4" aria-hidden />
                      {t("dpd.directions")}
                    </a>
                  </Button>
                )}
              </div>
              )}
            </li>
          );
        })}
      </ul>
      {route && route.count > 1 && (
        <div className="space-y-1 border-t border-border pt-4">
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <a href={route.href} target="_blank" rel="noopener noreferrer">
              <Navigation className="h-4 w-4" aria-hidden />
              {t("dpd.routeAll", { n: route.count })}
            </a>
          </Button>
          <p className="text-ds-12 text-muted-foreground">
            {t("dpd.routeOrder")}{route.left_out > 0 ? t("dpd.routeRest", { n: route.count }) : ""}
          </p>
          {routeSkips && <p className="text-ds-12 text-muted-foreground" data-route-skips="">{t("dpd.routeSkips")}</p>}
        </div>
      )}
    </section>
  );
}
