/**
 * "My route" on Deliver for pay (owner request 2026-10-27, multi-stop Declutter delivery: "how they
 * can see what they need to get, like routes, pick up and drop off"). Every stop of the Helpr's
 * deliveries in hand, in the order helpr_my_route plans (each item picked up before it is dropped
 * off, booked pickup times kept), with what to do at each stop, the in-app map (DeliveryRouteMap:
 * numbered pins, the driving line, the next turn) and Open in Maps for voice turn-by-turn.
 *
 * Addresses follow helpr_task_view's rule: the pickup once the delivery is theirs; the drop-off by
 * helpr_task_dropoff_shows_at (owner 2026-10-27, issue #3684: at once for a Helpr with a finished delivery, else 2 hours
 * before the booked pickup or after Picked up; BUY-38). No pay or fee figure is shown here (members never see fee numbers).
 */
import { Button } from "@/components/ui/button";
import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { Navigation } from "lucide-react";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { photoPublicUrl } from "@/lib/declutter/api";
import { routeMapsUrl, routeVisits } from "@/lib/declutter/route";
import { fetchMyRoute, type RouteStop } from "@/lib/helprTasks/api";
import { StopActions } from "./StopActions";
import { RouteSuggestions } from "./RouteSuggestions";
import { FallbackImg } from "./FallbackImg";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";

const DeliveryRouteMap = lazy(() => import("./DeliveryRouteMap"));

const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
/** FTU-1294: a drop-off or return time on a later day uses the day-aware line, so it never reads as today. */
const whenText = (kind: "drop" | "return", iso: string) => {
  const today = new Date(iso).toDateString() === new Date().toDateString();
  const key = kind === "return" ? (today ? "ddv.route.returnWhen" : "ddv.route.returnWhenDay") : today ? "ddw.route.dropAbout" : "ddw.route.dropAboutDay";
  return t(key, { day: day(iso), time: clock(iso) });
};

const PLACE_WORDS = {
  // A2-12: the seller never chooses porch or door for a Helpr pickup, so the route says both ("seller").
  pickup: { porch: "ddw.route.pPorch", door: "ddw.route.pDoor", seller: "ddw.route.pSeller" },
  dropoff: { porch: "ddw.route.dDoor", door: "ddw.route.dDoor", seller: "ddw.route.dDoor" },
} as const;

/** FTU-1264: a delivery going back to the seller (helpr_my_route kind 'return') is never "Drop off" at the buyer's door. */
const placeWords = (stop: RouteStop) => stop.kind === "return" ? t("ddv.route.returnPlace") : t(PLACE_WORDS[stop.kind][stop.place]);

/** One visit: usually one stop; pickups joined into one visit (D3-2) share the header and keep their own photo step. */
function VisitCard({ visit, userId }: { visit: RouteStop[]; userId: string }) {
  useLanguage();
  const stop = visit[0];
  const pickup = stop.kind === "pickup";
  return (
    <li className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ds-14 font-bold ${pickup ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--burnt-sienna))] text-white"}`}>
          {stop.seq}
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="text-ds-12 font-semibold uppercase tracking-wide text-muted-foreground">
            {pickup ? (visit.length > 1 ? t("ddw.route.pickN", { n: visit.length }) : t("ddw.map.pickUp")) : stop.kind === "return" ? t("ddv.route.returnHead") : t("ddw.map.dropOff")}
          </p>
          {visit.length === 1 && <p className="text-ds-15 font-semibold leading-snug line-clamp-2" title={stop.title}>{stop.title}</p>}
          <p className="text-ds-13 break-words">
            {stop.address
              ? <span className="font-medium">{stop.address}</span>
              : <span className="text-muted-foreground">
                  {t("ddw.route.near", { area: stop.area })}{stop.address_shows_at ? ` ${t("ddw.route.dropShows", { day: day(stop.address_shows_at), time: clock(stop.address_shows_at) })}` : ""}
                </span>}
          </p>
          <p className="text-ds-13 text-muted-foreground">{placeWords(stop)}</p>
        </div>
      </div>
      {visit.map((s, n) => (
        <div key={`${s.task_id}:${s.kind}`} className={n > 0 ? "space-y-3 border-t border-border pt-3" : "space-y-3"}>
          {visit.length > 1 && <p className="text-ds-15 font-semibold leading-snug line-clamp-2" title={s.title}>{s.title}</p>}
          {/* A joined pickup can be typed differently (same seller, within 50 m): never hide where it is. */}
          {n > 0 && s.address && s.address !== stop.address && <p className="text-ds-13 font-medium break-words">{s.address}</p>}
          <p className="text-ds-13">
            {pickup && s.slot_start && s.slot_end
              ? <>{t("ddw.route.pickWindow", { day: day(s.slot_start), from: clock(s.slot_start), to: clock(s.slot_end) })}</>
              // Audit 12-1 #204: a pickup with no window (already handed over) never reads as a drop-off.
              : pickup ? <>{t("ddw.route.pickAny")}</>
              : s.kind === "return" ? <>{whenText("return", s.arrive_at)}</>
              : <>{whenText("drop", s.arrive_at)}</>}
            {/* D3-9: whole miles rounded up, the same as the delivery's own "about N miles" (declutter_road_miles). */}
            {s.leg_miles > 0 && <span className="text-muted-foreground"> · {t(s.seq === 1 ? "ddw.route.legYou" : "ddw.route.legLast", { mi: Math.ceil(s.leg_miles) })}</span>}
          </p>
          {s.late && <p className="text-ds-13 font-semibold text-destructive-ink" role="status">{t("ddw.route.late")}</p>}
          {s.items.length > 0 && (
            <ul className="flex flex-wrap gap-3" aria-label={t("ddw.route.items")}>
              {s.items.map((it, i) => (
                <li key={`${it.title}-${i}`} className="w-20 space-y-1">
                  {it.photo_path
                    ? <FallbackImg src={photoPublicUrl(it.photo_path)} alt={it.title} className="h-20 w-20 rounded-lg bg-photo-empty object-cover" loading="lazy"
                        fallback={<span aria-hidden className="block h-20 w-20 rounded-lg bg-photo-empty" />} />
                    : <span aria-hidden className="block h-20 w-20 rounded-lg bg-photo-empty" />}
                  <p className="text-ds-12 line-clamp-2">{it.title}</p>
                </li>
              ))}
            </ul>
          )}
          <StopActions stop={s} userId={userId} />
        </div>
      ))}
    </li>
  );
}

/** The route section: summary, Open in Maps, the in-app map, and every stop in order. */
export function DeliveryRoute({ userId, where }: { userId: string; where: { lat: number; lng: number } | null }) {
  useLanguage();
  const route = useQuery({
    queryKey: ["helpr-tasks", "route", where?.lat ?? null, where?.lng ?? null],
    // Exact addresses and the Helpr's position: never written to the on-device query cache.
    meta: { persist: false },
    queryFn: () => fetchMyRoute(where),
  });
  if (route.isError) {
    return <ErrorState variant="inline" title={t("ddw.route.loadErr")} body={declutterErrorMessage(route.error)} onRetry={() => void route.refetch()} />;
  }
  if (route.isLoading || !route.data) return <p className="text-ds-13 text-muted-foreground" role="status">{t("ddw.route.loading")}</p>;
  const { stops, miles, drive_minutes } = route.data;
  if (stops.length === 0) return null;
  const maps = routeMapsUrl(stops);
  const visits = routeVisits(stops);
  return (
    <section className="space-y-3" aria-label={t("ddw.route.title")} data-your-route="">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">{t("ddw.route.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">
          {t(visits.length === 1 ? "ddw.route.sum1" : "ddw.route.sumN", { n: visits.length, mi: Math.max(1, Math.ceil(miles)), min: drive_minutes })}
        </p>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-2xl bg-muted" aria-hidden />}>
        <DeliveryRouteMap stops={stops} />
      </Suspense>
      {maps && (
        <div className="space-y-1">
          <Button asChild variant="outline" size="sm" className="rounded-full font-semibold">
            <a href={maps.href} target="_blank" rel="noopener noreferrer">
              <Navigation className="h-4 w-4" aria-hidden />
              {t("ddw.route.openMaps")}
            </a>
          </Button>
          <p className="text-ds-12 text-muted-foreground">
            {t("ddw.route.spoken")} {maps.left_out > 0
              ? t(maps.count === 1 ? "ddw.route.opensNext1" : "ddw.route.opensNextN", { n: maps.count })
              : maps.count === 1 ? t("ddw.route.opens1") : maps.count === 2 ? t("ddw.route.opens2") : t("ddw.route.opensAll", { n: maps.count })}
            {stops.some((s) => s.kind === "dropoff" && !s.address) && ` ${t("ddw.route.dropJoins")}`}
          </p>
        </div>
      )}
      <ol className="space-y-3" aria-label={t("ddw.route.stops")}>
        {visits.map((v) => <VisitCard key={`${v[0].task_id}:${v[0].kind}`} visit={v} userId={userId} />)}
      </ol>
      <RouteSuggestions />
    </section>
  );
}
