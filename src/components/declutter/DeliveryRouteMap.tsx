/**
 * The in-app route map (owner add-on 2026-10-27: no bouncing between Apple Maps and the app).
 * Apple MapKit JS, the SDK the app already loads (useMapKitJs, token from the mapkit-token edge
 * function): every stop with a known point as a numbered pin, the driving line between them
 * (MapKit JS Directions, one request per leg), and, once the Helpr taps "Start", their live
 * position and the next turn ("In 0.4 mi, turn right on Main St"), advancing as they move, with the
 * current stop's Picked up / Left at the door right under the map.
 *
 * Location: navigator.geolocation.watchPosition only after "Start", only while this screen is
 * open (cleared on "Stop" and on unmount). Apple's Directions receives it as the route start,
 * rounded to ~100 m (lh-authz-rls review #1). Open in Maps stays for spoken turn-by-turn.
 *
 * Delivery live map (owner 11-01; 20261101184555): while tracking, the position is also sent to
 * our server at most every SHARE_MS (helpr_share_position) for the Helpr's deliveries in hand: the
 * seller sees it from Start to Picked up, the buyer from Picked up to delivered. The server keeps
 * one row per delivery, overwritten, deleted on every status change; "Stop" and leaving this
 * screen delete it (helpr_stop_sharing). No history is kept.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMapKitJs } from "@/hooks/useMapKitJs";
import { Button } from "@/components/ui/button";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";
import { nextStep, routeVisits, type LatLng, type NavStep } from "@/lib/declutter/route";
import { shareMyPosition, stopSharingPosition, type RouteStop } from "@/lib/helprTasks/api";
import { isNativePlatform } from "@/lib/nativeInit";

// The MapKit JS members this map touches (Apple's runtime is loosely typed; see AppleMapPreview).
interface MkCoordinate { latitude: number; longitude: number }
interface MkPolyline { points: MkCoordinate[]; style: unknown }
// Measured 2026-10-27 against MapKit JS 5.x: a step carries `path` (its coordinates; the turn is at
// path[0]) and no polyline; step 0 is the start, with no instructions.
interface MkRoute { polyline: MkPolyline; steps: { instructions?: string; distance: number; path?: MkCoordinate[] }[] }
interface MkMap {
  addAnnotations: (a: unknown[]) => void;
  removeAnnotations: (a: unknown[]) => void;
  addAnnotation: (a: unknown) => void;
  addOverlays: (o: unknown[]) => void;
  removeOverlays: (o: unknown[]) => void;
  showItems: (items: unknown[], options?: Record<string, unknown>) => void;
  destroy?: () => void;
}
interface MkAnnotation { coordinate: MkCoordinate }
interface MkRuntime {
  Coordinate: new (lat: number, lng: number) => MkCoordinate;
  CoordinateSpan?: new (latDelta: number, lngDelta: number) => unknown;
  Map: new (el: HTMLElement, options: Record<string, unknown>) => MkMap;
  MarkerAnnotation: new (c: MkCoordinate, o: Record<string, unknown>) => MkAnnotation;
  Style: new (o: Record<string, unknown>) => unknown;
  FeatureVisibility?: { Hidden?: unknown };
  Directions?: (new () => {
    route: (req: Record<string, unknown>, cb: (err: unknown, data: { routes?: MkRoute[] }) => void) => void;
  }) & { Transport?: { Automobile?: unknown } };
}

function cssColor(varName: string, fallback: string): string {
  const v = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v ? `hsl(${v})` : fallback;
}

/** One Directions request, as a promise (null on any failure: the pins still show). */
function legRoute(mk: MkRuntime, from: LatLng, to: LatLng): Promise<MkRoute | null> {
  return new Promise((resolve) => {
    try {
      if (!mk.Directions) { resolve(null); return; }
      new mk.Directions().route({
        origin: new mk.Coordinate(from.lat, from.lng),
        destination: new mk.Coordinate(to.lat, to.lng),
        transportType: mk.Directions.Transport?.Automobile,
      }, (err, data) => resolve(err ? null : data?.routes?.[0] ?? null));
    } catch (err) {
      console.warn("[route map] directions", err);
      resolve(null);
    }
  });
}

const toSteps = (r: MkRoute | null): NavStep[] =>
  (r?.steps ?? []).flatMap((s) => (s.path?.length
    ? [{ instructions: s.instructions ?? "", start: { lat: s.path[0].latitude, lng: s.path[0].longitude } }]
    : []));

/** Re-ask Directions for the current leg after moving this far, at most this often. */
const REROUTE_M = 400;
const REROUTE_MS = 30_000;
/** Send the live position to the seller/buyer at most this often (the viewers poll every 10 s). */
const SHARE_MS = 15_000;
/**
 * Audit 1c D3-9: with one pin, showItems zoomed to the street around it. Never closer than about 3 km across (MapKit
 * JS showItems `minimumSpan`), so the area around a lone stop shows.
 */
export const MIN_SPAN_DEG = 0.03;
const fitOptions = (mk: MkRuntime) => (mk.CoordinateSpan ? { minimumSpan: new mk.CoordinateSpan(MIN_SPAN_DEG, MIN_SPAN_DEG) } : undefined);

export default function DeliveryRouteMap({ stops }: { stops: RouteStop[] }) {
  useLanguage();
  const status = useMapKitJs();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MkMap | null>(null);
  const me = useRef<MkAnnotation | null>(null);
  const legOverlays = useRef<unknown[]>([]);
  const pinsRef = useRef<MkAnnotation[]>([]);
  const lastRoute = useRef<{ at: LatLng; t: number } | null>(null);
  const [tracking, setTracking] = useState(false);
  const [here, setHere] = useState<LatLng | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [steps, setSteps] = useState<NavStep[]>([]);
  const [stepIdx, setStepIdx] = useState(1);
  // One pin per visit (D3-2: pickups joined into one visit share a seq and a point).
  const pinned = useMemo(() => routeVisits(stops).map((v) => v[0]).filter((s) => s.lat !== null && s.lng !== null), [stops]);
  const current = stops[0];
  const ready = status === "ready" && !!window.mapkit;

  // The map and the numbered pins.
  useEffect(() => {
    if (!ready || !el.current || pinned.length === 0) return;
    const mk = window.mapkit as unknown as MkRuntime;
    let pins: MkAnnotation[] = [];
    try {
      if (!map.current) {
        map.current = new mk.Map(el.current, {
          showsCompass: mk.FeatureVisibility?.Hidden ?? 0,
          showsScale: mk.FeatureVisibility?.Hidden ?? 0,
          showsMapTypeControl: false,
        });
      }
      pins = pinned.map((s) => new mk.MarkerAnnotation(new mk.Coordinate(s.lat as number, s.lng as number), {
        glyphText: String(s.seq),
        color: s.kind === "pickup" ? cssColor("--primary", "#4B5320") : cssColor("--burnt-sienna", "#A65A40"),
        title: `${s.seq}. ${s.kind === "pickup" ? tr("ddw.map.pickUp") : s.kind === "return" ? tr("ddv.route.returnHead") : tr("ddw.map.dropOff")}`,
        subtitle: s.title,
      }));
      map.current.addAnnotations(pins);
      pinsRef.current = pins;
      map.current.showItems(pins, fitOptions(mk));
    } catch (err) {
      console.warn("[route map] pins", err);
    }
    return () => {
      try { if (pins.length) map.current?.removeAnnotations(pins); } catch (err) { console.warn("[route map] unpin", err); }
    };
  }, [ready, pinned]);

  useEffect(() => () => {
    try { map.current?.destroy?.(); } catch (err) { console.warn("[route map] destroy", err); }
    map.current = null;
  }, []);

  // The driving line: from the Helpr (once known) through every pinned stop, one Directions request per leg.
  const hereKey = here ? `${here.lat.toFixed(3)},${here.lng.toFixed(3)}` : "";
  useEffect(() => {
    if (!ready || !map.current || pinned.length === 0) return;
    const mk = window.mapkit as unknown as MkRuntime;
    const now = Date.now();
    const last = lastRoute.current;
    if (here && last && now - last.t < REROUTE_MS) return;
    if (here && last && Math.hypot(here.lat - last.at.lat, here.lng - last.at.lng) * 111_000 < REROUTE_M && steps.length) return;
    const start = here ? { lat: Number(here.lat.toFixed(3)), lng: Number(here.lng.toFixed(3)) } : null;
    const points: LatLng[] = [...(start ? [start] : []), ...pinned.map((s) => ({ lat: s.lat as number, lng: s.lng as number }))];
    if (points.length < 2) return;
    let cancelled = false;
    void Promise.all(points.slice(1).map((to, i) => legRoute(mk, points[i], to))).then((legs) => {
      if (cancelled || !map.current) return;
      const style = new mk.Style({ lineWidth: 5, strokeColor: cssColor("--primary", "#4B5320"), strokeOpacity: 0.85 });
      const lines = legs.filter((l): l is MkRoute => !!l).map((l) => { l.polyline.style = style; return l.polyline; });
      try {
        map.current.removeOverlays(legOverlays.current);
        map.current.addOverlays(lines);
        if (!here) map.current.showItems([...pinsRef.current, ...lines], fitOptions(mk));
      } catch (err) {
        console.warn("[route map] line", err);
      }
      legOverlays.current = lines;
      if (here) {
        lastRoute.current = { at: here, t: now };
        setSteps(toSteps(legs[0]));
        setStepIdx(1);
      }
    });
    return () => { cancelled = true; };
    // hereKey (~100 m) rather than `here`, so a GPS jitter does not re-ask Directions.
  }, [ready, pinned, hereKey]);

  // Live position, only while tracking (after "Start driving"); never stored or sent to our server.
  useEffect(() => {
    if (!tracking) return;
    // FTU-1011: inside the iOS app the web API could raise a second, web-style prompt naming "localhost". The app reads
    // location through the Capacitor plugin there, as the photo steps do (position.ts), and clears the watch on Stop
    // and when the screen closes.
    if (isNativePlatform) {
      let cancelled = false;
      let stop: (() => void) | null = null;
      const denied = tr("ddw.map.denied");
      void (async () => {
        try {
          const { Geolocation } = await import("@capacitor/geolocation");
          const watchId = await Geolocation.watchPosition({ enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 }, (p, err) => {
            if (cancelled) return;
            if (err || !p) {
              // FTU-1276: in the app too, a refusal stops sharing, so the button goes back to "Start driving".
              if (/denied|permission/i.test(String((err as { message?: string } | undefined)?.message ?? ""))) { setLocError(denied); setTracking(false); }
              else setLocError(tr("ddw.map.notFound"));
              return;
            }
            setLocError(null);
            setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
          });
          stop = () => { void Geolocation.clearWatch({ id: watchId }); };
          if (cancelled) stop();
        } catch (e) {
          console.warn("[route map] native location failed:", e);
          // FTU-1276: nothing is being shared, so the button must not keep saying "Stop sharing".
          if (!cancelled) { setLocError(denied); setTracking(false); }
        }
      })();
      return () => { cancelled = true; stop?.(); };
    }
    if (!("geolocation" in navigator)) { setLocError(tr("ddw.map.noDevice")); setTracking(false); return; }
    const id = navigator.geolocation.watchPosition(
      (p) => { setLocError(null); setHere({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      (e) => {
        // FTU-1276: a refusal stops sharing, so the button goes back to "Start driving" instead of staying "Stop sharing".
        if (e.code === e.PERMISSION_DENIED) { setLocError(tr("ddv.map.locOff")); setTracking(false); }
        else setLocError(tr("ddw.map.notFound"));
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [tracking]);

  // Delivery live map: share the position while tracking (throttled); Stop and leaving the screen delete it.
  // Also on a timer, so a Helpr standing still (no new GPS fix) does not drop off the viewers' map after 2 minutes.
  const lastShare = useRef(0);
  const hereRef = useRef<LatLng | null>(null);
  hereRef.current = here;
  useEffect(() => {
    if (!tracking || !here || Date.now() - lastShare.current < SHARE_MS) return;
    lastShare.current = Date.now();
    shareMyPosition(here.lat, here.lng).catch((err) => console.warn("[route map] share", err));
  }, [tracking, here]);
  useEffect(() => {
    if (!tracking) return;
    const id = window.setInterval(() => {
      const p = hereRef.current;
      if (!p || Date.now() - lastShare.current < SHARE_MS) return;
      lastShare.current = Date.now();
      shareMyPosition(p.lat, p.lng).catch((err) => console.warn("[route map] share", err));
    }, SHARE_MS);
    return () => {
      window.clearInterval(id);
      lastShare.current = 0;
      stopSharingPosition().catch((err) => console.warn("[route map] stop sharing", err));
    };
  }, [tracking]);

  // The Helpr's own dot.
  useEffect(() => {
    if (!ready || !map.current || !here) return;
    const mk = window.mapkit as unknown as MkRuntime;
    try {
      const c = new mk.Coordinate(here.lat, here.lng);
      if (me.current) me.current.coordinate = c;
      else {
        me.current = new mk.MarkerAnnotation(c, { glyphText: "", color: "#2563EB", title: tr("ddw.map.you") });
        map.current.addAnnotation(me.current);
      }
    } catch (err) {
      console.warn("[route map] me", err);
    }
  }, [ready, here]);
  useEffect(() => { if (!tracking && me.current && map.current) { try { map.current.removeAnnotations([me.current]); } catch (err) { console.warn("[route map] me off", err); } me.current = null; } }, [tracking]);

  const nav = here && steps.length ? nextStep(steps, stepIdx, here) : null;
  useEffect(() => { if (nav && nav.index !== stepIdx) setStepIdx(nav.index); }, [nav, stepIdx]);

  if (status === "missing-token" || status === "error") {
    return <p className="text-ds-13 text-muted-foreground">{tr("ddw.map.unavailable")}</p>;
  }
  if (pinned.length === 0) return null;
  return (
    <div className="space-y-3">
      <div ref={el} className="h-64 w-full overflow-hidden rounded-2xl bg-muted lg:h-96" role="img"
        aria-label={tr("ddw.map.aria", { stops: pinned.map((s) => `${s.seq}, ${s.kind === "pickup" ? tr("ddw.map.pickUpLow") : s.kind === "return" ? tr("ddv.route.returnShort") : tr("ddw.map.dropOffLow")}`).join("; ") })} />
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        {/* FTU-1276 / FTU-0995 / FTU-0996: say plainly that Start shares your location, with every seller and buyer on the
            route, and name no one maps app (Open in Maps opens Google Maps). */}
        <p className="text-ds-13">{tr("ddv.map.consent")}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-ds-15 font-semibold" aria-live="polite">
            {!tracking ? tr("ddv.map.tapStart")
              : nav?.line ? nav.line
              : here ? tr("ddw.map.arriving", { n: current.seq }) : tr("ddw.map.finding")}
          </p>
          <Button type="button" variant="outline" size="sm" className="text-ds-13 font-semibold"
            onClick={() => setTracking((t) => !t)} aria-pressed={tracking}>
            {tracking ? tr("ddv.map.stop") : tr("ddv.map.start")}
          </Button>
        </div>
        {locError && <p className="text-ds-13" role="alert">{locError}</p>}
        {current && (
          <div className="space-y-2 border-t border-border pt-3">
            {/* Audit 1c D3-9: the photo step showed here, on the stop card and on Your deliveries. It lives on the stop
                card below; this panel names the next stop only. */}
            <p className="text-ds-13 font-semibold">
              {tr("ddw.map.next", { n: current.seq, what: current.kind === "pickup" ? tr("ddw.map.pickUpLow") : current.kind === "return" ? tr("ddv.route.returnShort") : tr("ddw.map.dropOffLow"), where: current.address ?? tr("ddw.map.near", { area: current.area }) })}
            </p>
            <p className="text-ds-12 text-muted-foreground">{tr("ddw.map.photoBelow")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
