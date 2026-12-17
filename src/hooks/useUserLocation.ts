import { useEffect, useRef, useState } from "react";
import { usePermissionRationale, type PermissionKind } from "@/hooks/usePermissionRationale";
import { isNativePlatform } from "@/lib/nativeInit";
import { persistUserLocation } from "@/lib/persistUserLocation";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { deriveFallbackLocation, fallbackKey } from "@/lib/deriveFallbackLocation";
import { isPreciseFixAccuracy } from "@/lib/geo";

/**
 * Where a "ready" position came from, in the order the product wants them
 * tried: real geodata first, the signup ZIP second, and the parish only as the
 * last thing before giving up.
 *
 * This exists because "we don't know where you are" was the answer for most of
 * the account base. Measured against prod 2026-09-06: of 8 profiles only 2
 * carry `latitude`/`longitude`, while 4 more carry a `zip_code` that resolves
 * to a parish we hold a centroid for. Those four had a usable position on file
 * and were still told nothing — the radius filter silently kept every job.
 */
export type GeoSource = "device" | "profile" | "zip" | "parish";

export type GeoState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ready";
      lat: number;
      lng: number;
      source: GeoSource;
      /**
       * True for a centroid — a parish-scale point, not a fix. The radius
       * filter still runs on it (a rough "here" beats no "here"), but a
       * surface quoting a small number of miles must say it is approximate
       * rather than implying a GPS-grade measurement.
       */
      approximate: boolean;
    }
  | { status: "error"; message: string };

let cached: { lat: number; lng: number; ts: number; approximate: boolean } | null = null;
const TTL = 5 * 60 * 1000;

/**
 * Read the module-level location cache WITHOUT triggering the permission
 * prompt. Used by surfaces that want to surface a "~X mi" distance pill
 * for users who've already granted location elsewhere (the dashboard
 * filter, the BrowseMap, etc.) but should NOT ask just to render a pill.
 *
 * Returns null when no cache exists or the cached entry is older than the
 * 5-minute TTL. The caller silently hides the pill in that case.
 *
 * `approximate` is the platform's own confidence in the fix (a coarse fix is
 * cached too), handed on so a caller quoting miles can say "about".
 */
export function getCachedUserLocation(): { lat: number; lng: number; approximate: boolean } | null {
  if (!cached) return null;
  if (Date.now() - cached.ts >= TTL) return null;
  return { lat: cached.lat, lng: cached.lng, approximate: cached.approximate };
}

// FTU-0355: the no-prompt chain lives in src/lib/deriveFallbackLocation.ts, so Browse can read it without this hook
// (and without the device). Re-exported here for every existing caller.
export { deriveFallbackLocation, fallbackKey } from "@/lib/deriveFallbackLocation";

/**
 * `rationale` picks the "why we want location" copy shown before the OS
 * prompt. Every job surface uses the default ("location": jobs near you,
 * Helpr arrival); Declutter passes its own kind so its explanation talks
 * about items and miles, not jobs. The fetch, cache, profile write and
 * fallback chain are identical whichever copy is shown.
 *
 * `attempt` asks again: each new value re-runs the read (and so the rationale
 * dialog, if it was answered "Not now"). Only a caller's tap should move it.
 *
 * The read does NOT re-run when the profile changes: a refetch handing back
 * a new profile object used to re-run it, which after a "Not now" reopened
 * the dialog with no tap (silent-failure review of declutter-loading,
 * finding 7). The fallback reads the LATEST profile through a ref, and a
 * profile that arrives after a read already failed is still used (the
 * second effect below), without asking the device again.
 */
export function useUserLocation(enabled: boolean, rationale: PermissionKind = "location", attempt = 0): GeoState {
  const [state, setState] = useState<GeoState>({ status: "idle" });
  const { request } = usePermissionRationale();
  const { profile } = useCurrentUser();
  const hasProfile = !!profile;
  const pLat = profile?.latitude ?? null;
  const pLng = profile?.longitude ?? null;
  const pZip = profile?.zip_code ?? null;
  const pParish = profile?.parish ?? null;
  const onFileRef = useRef<Parameters<typeof deriveFallbackLocation>[0]>(null);
  onFileRef.current = hasProfile ? { latitude: pLat, longitude: pLng, zip_code: pZip, parish: pParish } : null;
  // The profile fields the last failed read already fell back from, so the
  // effect below does not repeat the same ZIP lookup.
  const triedRef = useRef<string | null>(null);

  // A read that failed before the profile arrived (or before its ZIP was
  // saved) still falls back to it once it does, with no new ask.
  const failedNoFallback = enabled && state.status === "error";
  useEffect(() => {
    if (!failedNoFallback || !hasProfile) return;
    const onFile = { latitude: pLat, longitude: pLng, zip_code: pZip, parish: pParish };
    if (triedRef.current === fallbackKey(onFile)) return;
    triedRef.current = fallbackKey(onFile);
    let alive = true;
    void deriveFallbackLocation(onFile)
      .then((fb) => {
        if (alive && fb) setState({ status: "ready", ...fb });
      })
      .catch((err: unknown) => {
        // Nothing derivable is the state we are already in ("error"), so the
        // honest message stays on screen; logged for the record.
        console.warn("[location] fallback after a failed read could not resolve", err);
      });
    return () => {
      alive = false;
    };
  }, [failedNoFallback, hasProfile, pLat, pLng, pZip, pParish]);

  useEffect(() => {
    // Each run is a new ask (first enable, or a tap that moved `attempt`):
    // drop the last answer so the screen shows this one, not the old one.
    if (!enabled) return;
    setState({ status: "idle" });
    let alive = true;

    /**
     * Every path that used to end in `status: "error"` now comes through here
     * first. A denied permission is not the same as an unknown location: the
     * account may well have told us where it is at signup, and answering
     * "we don't know" while a ZIP sits on the profile is the defect this
     * closes. Only when nothing can be derived do we keep the original error,
     * so the honest "no radius could run" case still reaches the toolbar.
     */
    const failWith = (message: string) => {
      // The profile as it is NOW (a ref), not as it was when the read began.
      const onFile = onFileRef.current;
      triedRef.current = fallbackKey(onFile);
      void deriveFallbackLocation(onFile)
        .then((fb) => {
          if (!alive) return;
          if (fb) {
            // NOT written to the module `cached`: that cache feeds
            // getCachedUserLocation(), whose callers render a precise "~X mi"
            // pill and are entitled to assume a real fix.
            setState({ status: "ready", ...fb });
          } else {
            setState({ status: "error", message });
          }
        })
        .catch(() => {
          if (alive) setState({ status: "error", message });
        });
    };

    if (cached && Date.now() - cached.ts < TTL) {
      setState({
        status: "ready",
        lat: cached.lat,
        lng: cached.lng,
        source: "device",
        approximate: cached.approximate,
      });
      return;
    }
    if (!isNativePlatform && (typeof navigator === "undefined" || !navigator.geolocation)) {
      failWith("Location not supported on this device");
      return () => { alive = false; };
    }

    /**
     * A SUCCESS IS KEPT. WHAT VARIES IS HOW MUCH WE CLAIM ABOUT IT.
     *
     * fecdbf6e7 routed any fix outside Louisiana+2° — and any fix the platform
     * called coarse — to `failWith`, i.e. threw the coordinates away and
     * derived a parish centroid from the signup ZIP instead. That was built on
     * a misdiagnosis: the owner really was in Menlo Park (see geo.ts). The
     * result was an app that answered "we don't know where you are" to a user
     * whose browser had just told it exactly where they were, and then
     * substituted a point 1,600 miles from them.
     *
     * So there is no geography test here at all, and the accuracy test no
     * longer discards. A position we received is a position we keep:
     *
     *   • It is always cached and always surfaced, whatever its accuracy and
     *     wherever on earth it is. Downstream (the radius filter, the pill,
     *     applicant proximity) gets the viewer's real origin.
     *   • `approximate` carries the platform's own confidence forward, so a
     *     surface quoting a small number of miles can say it is rough instead
     *     of implying a GPS-grade measurement.
     *   • Only the PROFILE WRITE is gated. `profiles.latitude/longitude` is
     *     documented in persistUserLocation.ts as "A PRECISE DEVICE FIX, and
     *     nothing else" and `get_neighbor_hire_count` runs a sub-mile test on
     *     it, so a 40 km-accurate point must not land there. A coarse fix
     *     lives for this session and is not made permanent.
     *
     * `failWith` is for a position we never received. It is not reachable from
     * here, and the class guard asserts that.
     */
    const onSuccess = (lat: number, lng: number, accuracyMeters?: number | null) => {
      const precise = isPreciseFixAccuracy(accuracyMeters);
      cached = { lat, lng, ts: Date.now(), approximate: !precise };
      setState({ status: "ready", lat, lng, source: "device", approximate: !precise });
      // Deliberately not awaited: the radius filter the user actually asked
      // for must not wait on a round trip, and `persistUserLocation` reports
      // its own failures rather than swallowing them.
      if (precise) void persistUserLocation(lat, lng);
    };

    // Native (Capacitor) reads through @capacitor/geolocation so iOS/Android
    // get the OS-native CLLocationManager prompt + accuracy, not the WKWebView
    // navigator.geolocation shim (which is unreliable inside the native shell).
    // Dynamic import keeps the plugin chunk off the web critical-path bundle.
    const fetchNative = async () => {
      setState({ status: "loading" });
      try {
        const { Geolocation } = await import("@capacitor/geolocation");
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 5 * 60 * 1000,
        });
        onSuccess(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      } catch (err) {
        const msg = String((err as { message?: string })?.message ?? "");
        failWith(
          /denied|permission/i.test(msg) ? "Location access is off. Turn it on in Settings to use your location." : "Couldn't get your location",
        );
      }
    };

    const fetchWeb = () =>
      new Promise<void>((resolve) => {
        setState({ status: "loading" });
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            onSuccess(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
            resolve();
          },
          (err) => {
            failWith(
              err.code === err.PERMISSION_DENIED ? "Location access is off. Turn it on in Settings to use your location." : "Couldn't get your location",
            );
            resolve();
          },
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
        );
      });

    const fetchLocation = () => (isNativePlatform ? fetchNative() : fetchWeb());

    // Show the friendly "why we want location" dialog before triggering
    // the OS prompt. The rationale hook session-gates itself, so this
    // only renders once per session per kind. iOS only shows its system
    // alert ONCE per install — a soft pre-prompt protects that one shot.
    request(rationale, fetchLocation).then((granted) => {
      if (!granted) {
        failWith("Location permission declined");
      }
    });

    return () => {
      alive = false;
    };
  }, [enabled, request, rationale, attempt]);

  return state;
}

