import { useEffect, useRef, useState, type RefObject } from "react";
import { report } from "@/lib/errorLogger";
import { busyAreaCircles, busyAreas, busyCirclesDimmed } from "@/lib/busyAreas";
import { drawBusyAreas } from "@/components/busyAreas/busyAreaOverlays";
import { colorSchemeFor, getMapKit, type MKMap } from "./mapkitRuntime";
import { MAP_EDGE_PAD_PX, readIsDark, type MapJob } from "./config";
import { fitToPins } from "./MapLayers";

/**
 * Two map-wide layers BrowseMap keeps in step with the page, lifted out of
 * BrowseMap.tsx (componentSizeRatchet) when Q2435 added the second.
 */

/**
 * Follow the app's light/dark theme. `useDarkMode` writes the resolved theme
 * to `<html data-theme>`, so an attribute observer catches both an explicit
 * toggle and a system-preference flip while the map is open. (Moved verbatim
 * from BrowseMap.tsx.)
 */
export function useMapFollowsTheme(mapRef: RefObject<MKMap | null>, mapReady: boolean) {
  const [isDark, setIsDark] = useState(readIsDark);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const obs = new MutationObserver(() => setIsDark(readIsDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const mk = getMapKit();
    const map = mapRef.current;
    if (!mk || !map) return;
    try {
      map.colorScheme = colorSchemeFor(mk, isDark);
    } catch { /* older runtimes may not allow reassignment — leave as built */ }
  }, [isDark, mapReady, mapRef]);
}

/** How long a just-built map may still be drawing its tiles before the veil lifts anyway (see useMapSettled). */
const MAP_SETTLE_FALLBACK_MS = 1200;

/**
 * Owner 2026-11-17 (signed-in tweaks, item 2): on /jobs the map was a grey grid with the busy circles floating on it
 * while Apple's tiles were still arriving, which read as a broken map. MapKit JS has no "tiles loaded" event, so the
 * map counts as settled at its first `region-change-end` after it is built (the first framing has finished) or after
 * MAP_SETTLE_FALLBACK_MS, whichever comes first. Until then BrowseMap keeps a flat solid veil ("Loading map…", as
 * Declutter's map does, F122) over the grid, and draws no circles.
 */
export function useMapSettled(mapRef: RefObject<MKMap | null>, mapReady: boolean): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || settled) return;
    const done = () => setSettled(true);
    const timer = window.setTimeout(done, MAP_SETTLE_FALLBACK_MS);
    map.addEventListener("region-change-end", done);
    return () => {
      window.clearTimeout(timer);
      map.removeEventListener("region-change-end", done);
    };
  }, [mapReady, mapRef, settled]);
  return settled;
}

/**
 * Q2435 "Busy right now": shade each parish where the pins on this map are
 * waiting (counts by the job's parish, drawn at the parish centroid), so the
 * busy areas read at a glance before zooming in. Follows the filtered pins.
 */
export function useBusyAreaShading(mapRef: RefObject<MKMap | null>, mapReady: boolean, jobs: ReadonlyArray<{ parish?: string | null }>): boolean {
  const overlaysRef = useRef<Parameters<MKMap["addOverlays"]>[0]>([]);
  // NIGHT-JOBSMA5-4: whether any circle is on the map, so BrowseMap can say what the circles are (BusyAreasMapKey).
  const [shown, setShown] = useState(false);
  // NIGHT-JOBSMA5-4: dim the circles at street zoom (busyCirclesDimmed), re-read after every pan or zoom.
  const [dimmed, setDimmed] = useState(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const onRegion = () => setDimmed(busyCirclesDimmed(map.region?.span?.latitudeDelta));
    map.addEventListener("region-change-end", onRegion);
    return () => map.removeEventListener("region-change-end", onRegion);
  }, [mapReady, mapRef]);
  useEffect(() => {
    const mk = getMapKit();
    const map = mapRef.current;
    if (!mk || !map || !mapReady) return;
    try {
      overlaysRef.current = drawBusyAreas(mk, map, busyAreas(jobs, []).areas, overlaysRef.current, dimmed);
      setShown(overlaysRef.current.length > 0);
    } catch (e) {
      // Not silent; the pins still show every job, so the map stays usable.
      report(e instanceof Error ? e : new Error("busy-area shading failed"), { tags: { source: "BrowseMap.busyAreas" } });
    }
  }, [jobs, mapReady, mapRef, dimmed]);
  return shown;
}

/**
 * V-101 (fix queue 12-03 Q4-35): whether a numbered cluster bubble is on the map right now, so the key can say what
 * the number means even when no area is shaded. MapKit builds a cluster's element (clusterElement, class
 * `browse-map-cluster`) inside the map's own element only while that cluster is shown, so a childList observer on
 * the map element sees each one come and go; pans that only move elements change no children and cost nothing.
 */
export function useClustersShown(mapRef: RefObject<MKMap | null>, mapReady: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = mapRef.current?.element;
    if (!el || !mapReady || typeof MutationObserver === "undefined") return;
    const check = () => setShown(el.querySelector(".browse-map-cluster") !== null);
    check();
    const obs = new MutationObserver(check);
    obs.observe(el, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [mapReady, mapRef]);
  return shown;
}

/**
 * Frame the pins whenever the visible set changes (FitToPins' old job), with
 * the dock band excluded so an auto-framed pin is never parked underneath it.
 * Lifted out of BrowseMap.tsx (componentSizeRatchet) when A2-L14 added the circles.
 */
export function useFitPinsOnChange(
  mapRef: RefObject<MKMap | null>,
  mapReady: boolean,
  visibleJobs: ReadonlyArray<Pick<MapJob, "latitude" | "longitude" | "parish">>,
  clearanceProbeRef: RefObject<HTMLDivElement | null>,
) {
  // NIGHT-JOBSMA5-3: at 375 Apple's "Maps" logo and "Legal" link sat under the dock. MapKit's own padding lifts its
  // controls (logo and Legal included) and frames every region inside the padded area, so the dock band is padded
  // once, here, and fitToPins no longer insets the same band itself. Re-measured on resize (rotation, a dock that
  // comes or goes). Measured 10-31 (B37): padding bottom 112 moved the logo and Legal up by exactly 112 CSS px.
  const padded = useRef(false);
  useEffect(() => {
    const mk = getMapKit();
    const map = mapRef.current;
    if (!mk?.Padding || !map) return;
    const apply = () => {
      const band = clearanceProbeRef.current?.offsetHeight ?? 0;
      // V-101: 48 px on the other three sides too, so a framed pin and its city label clear the edge.
      map.padding = new mk.Padding!(MAP_EDGE_PAD_PX, MAP_EDGE_PAD_PX, band, MAP_EDGE_PAD_PX);
      padded.current = true;
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [mapReady, mapRef, clearanceProbeRef]);
  useEffect(() => {
    const mk = getMapKit();
    const map = mapRef.current;
    if (!mk || !map) return;
    const band = padded.current ? 0 : clearanceProbeRef.current?.offsetHeight ?? 0;
    // With the busy-area circles, so the busiest is never cut at the edge (A2-L14).
    fitToPins(mk, map, visibleJobs, false, band, busyAreaCircles(busyAreas(visibleJobs, []).areas));
  }, [visibleJobs, mapReady, mapRef, clearanceProbeRef]);
}
