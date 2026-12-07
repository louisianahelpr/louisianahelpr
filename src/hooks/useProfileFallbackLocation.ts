import { useEffect, useState } from "react";
import { deriveFallbackLocation, getCachedUserLocation, type GeoState } from "@/hooks/useUserLocation";

/** The profile fields a no-prompt position is read from (the shape deriveFallbackLocation takes). */
export type ProfilePlace = {
  latitude?: number | string | null;
  longitude?: number | string | null;
  zip_code?: string | null;
  parish?: string | null;
};

/**
 * FTU-0355 (fix queue 1203): a first-time Browse showed no distance on any card, because a position came only from a
 * Distance chip (which asks the device) or a fix some earlier screen cached. This reads the position the account
 * already gave us (stored coordinates, else the signup ZIP's parish, else the parish) with NO device prompt, so a
 * card can say "~12 mi". JobCard's distance label always reads approximate ("~"), and nothing is written back
 * (deriveFallbackLocation's header: a centroid never lands in profiles.latitude/longitude, nor in the device cache).
 * The profile is passed in (Dashboard already holds it). Null for a guest, while it resolves, or when nothing can be
 * derived.
 */
export function useProfileFallbackLocation(profile: ProfilePlace | null | undefined): { lat: number; lng: number } | null {
  const lat = profile?.latitude ?? null;
  const lng = profile?.longitude ?? null;
  const zip = profile?.zip_code ?? null;
  const parish = profile?.parish ?? null;
  const hasProfile = !!profile;
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    if (!hasProfile) {
      setLoc(null);
      return;
    }
    let alive = true;
    deriveFallbackLocation({ latitude: lat, longitude: lng, zip_code: zip, parish })
      .then((fb) => {
        if (alive) setLoc(fb ? { lat: fb.lat, lng: fb.lng } : null);
      })
      .catch((err: unknown) => {
        // No distance is the honest fallback (the cards just leave the pill out); logged for the record.
        console.warn("[location] profile fallback for Browse distances could not resolve", err);
      });
    return () => {
      alive = false;
    };
  }, [hasProfile, lat, lng, zip, parish]);
  return loc;
}

/**
 * FTU-0355: the one position Jobs > Browse measures from, used by the feed cards AND the job sheet's Where tile, so a
 * card that says "~12 mi" opens a sheet that says it too: the Distance chip's fix, else a fix an earlier screen
 * cached, else the account's own place (useProfileFallbackLocation, resolved once in Dashboard).
 */
export function resolveBrowseLoc(
  userLoc: GeoState | null | undefined,
  profileLoc: { lat: number; lng: number } | null | undefined,
): { lat: number; lng: number } | null {
  const filterLoc = userLoc?.status === "ready" ? { lat: userLoc.lat, lng: userLoc.lng } : null;
  const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? profileLoc ?? null;
  return fallbackLoc ? { lat: fallbackLoc.lat, lng: fallbackLoc.lng } : null;
}
