/**
 * Where Declutter measures miles FROM, without asking for location on landing.
 *
 * Declutter used to call `useUserLocation(true)` on both screens, so the
 * location dialog opened the moment the tab did, with the jobs wording
 * ("show jobs near you ... confirm Helpr arrival"). Now:
 *
 *   1. On landing it uses only what it already has, and asks nobody: a fix
 *      this device gave in this session (`getCachedUserLocation`), else the
 *      position on the profile (a past grant, or the signup ZIP's area), via
 *      the same `deriveFallbackLocation` chain the job screens fall back to.
 *   2. The device is asked only when the member taps "Use my location"
 *      (`askDevice`), with Declutter's own words (permission kind
 *      `declutter_location`). The read itself is `useUserLocation`'s, so the
 *      cache, the profile write and the fallback on refusal are unchanged.
 *
 * Guarded by src/components/declutter/declutterGateAndLocation.test.tsx.
 */
import { useEffect, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { PermissionKind } from "@/hooks/usePermissionRationale";
import { deriveFallbackLocation, getCachedUserLocation, useUserLocation, type GeoSource } from "@/hooks/useUserLocation";

/** DBR-19: useUserLocation words why a read failed in English; the same reason in the reader's language. */
const LOCATION_NOTES: Readonly<Record<string, string>> = {
  "Location access is off. Turn it on in Settings to use your location.": "decl.loc.off",
  "Couldn’t get your location": "decl.loc.failed",
  "Location permission declined": "decl.loc.declined",
  "Location not supported on this device": "decl.loc.unsupported",
};
const locationNote = (english: string): string => (LOCATION_NOTES[english] ? wordInLang(LOCATION_NOTES[english], english) : english);

export type DeclutterOrigin =
  | { status: "pending" }
  /**
   * No position. `zipOnFile` says the profile HAS a ZIP code we could not turn
   * into an area (a failed or unknown lookup), so the screen must not tell
   * the member to "add your ZIP code".
   */
  | { status: "none"; zipOnFile: boolean }
  | { status: "ready"; lat: number; lng: number; source: GeoSource; approximate: boolean };

/**
 * `asked` turns true on the first tap of "Use my location". Each tap is a new
 * attempt (`attempts`), so a member who answered "Not now", or who has since
 * turned location on in Settings, can ask again: `canAskAgain` is true once a
 * read has finished without a device fix. A declined OS prompt on iOS is not
 * shown again; asking again then gives the same Settings message, which is
 * still the honest answer. `rationale` picks the explainer's words (Shops passes "shops_location", SHO-012).
 */
export function useDeclutterOrigin(savedNear?: { lat: number; lng: number } | null, rationale: PermissionKind = "declutter_location"): {
  origin: DeclutterOrigin;
  askDevice: () => void;
  asked: boolean;
  asking: boolean;
  /** True once a read finished without a device fix: offer the button again. */
  canAskAgain: boolean;
  /** Why the device read did not give a fix, once asked (null while it loads, or if it worked). */
  deviceNote: string | null;
  /** The ZIP code on the profile, so Browse can say "Miles from 70501" when the miles come from it (DA-10). */
  zip: string | null;
  /** DEC-010: the miles come from where a saved search was saved (`near=`), until the device gives a fix. */
  fromSavedSearch: boolean;
} {
  const [attempts, setAttempts] = useState(0);
  const asked = attempts > 0;
  const device = useUserLocation(asked, rationale, attempts);
  const { profile, isLoading } = useCurrentUser();
  const [known, setKnown] = useState<DeclutterOrigin>({ status: "pending" });
  // Keyed on the fields the position comes from, not the profile object, so
  // a profile refetch that changed nothing here does not redo the ZIP lookup.
  const hasProfile = !!profile;
  const lat = profile?.latitude ?? null;
  const lng = profile?.longitude ?? null;
  const zip = profile?.zip_code ?? null;
  const parish = profile?.parish ?? null;

  useEffect(() => {
    const fix = getCachedUserLocation();
    if (fix) {
      // A coarse fix is cached too: keep its own flag, so miles from it say "about".
      setKnown({ status: "ready", lat: fix.lat, lng: fix.lng, source: "device", approximate: fix.approximate });
      return;
    }
    if (!hasProfile) {
      if (!isLoading) setKnown({ status: "none", zipOnFile: false });
      return;
    }
    let alive = true;
    const zipOnFile = !!zip;
    deriveFallbackLocation({ latitude: lat, longitude: lng, zip_code: zip, parish })
      .then((fb) => {
        if (alive) setKnown(fb ? { status: "ready", ...fb } : { status: "none", zipOnFile });
      })
      .catch((err: unknown) => {
        // The ZIP lookup failed: we just don't know where they are. The screen
        // says so in those words (zipOnFile), so this is not an error page.
        console.warn("[declutter] could not work out a position from the profile", err);
        if (alive) setKnown({ status: "none", zipOnFile });
      });
    return () => {
      alive = false;
    };
  }, [hasProfile, isLoading, lat, lng, zip, parish]);

  // DEC-010: a saved search opened from its row measures from where it was saved, as its count and alerts do.
  const fromSavedSearch = device.status !== "ready" && !!savedNear;
  const origin: DeclutterOrigin =
    device.status === "ready"
      ? { status: "ready", lat: device.lat, lng: device.lng, source: device.source, approximate: device.approximate }
      : savedNear ? { status: "ready", lat: savedNear.lat, lng: savedNear.lng, source: "profile", approximate: true } : known;
  // A failed read must SAY so (silent-failure review), beside the button
  // that asks again: `useUserLocation` already words the reason (denied in Settings,
  // timed out, permission declined); a read that fell back to the ZIP/parish
  // is `ready` but not from the device.
  const deviceNote =
    asked && device.status === "error"
      ? locationNote(device.message)
      : asked && device.status === "ready" && device.source !== "device"
        ? wordInLang("decl.loc.notDevice", "We couldn't read your device's location.")
        : null;
  const asking = asked && device.status === "loading";
  const gotDeviceFix = device.status === "ready" && device.source === "device";
  const canAskAgain = asked && !asking && (device.status === "error" || (device.status === "ready" && !gotDeviceFix));
  return { fromSavedSearch, origin, askDevice: () => setAttempts((n) => n + 1), asked, asking, canAskAgain, deviceNote, zip };
}
