/**
 * FTU-0717 (fix queue 1203, Q4-93): a ZIP code typed into Declutter's search can be used as where the miles are
 * measured from. "Show items near 70560" resolves it with the same lookup profiles use (deriveFallbackLocation: the
 * ZIP's parish, so the miles are approximate), and Browse measures from there, nearest first, saying "Miles from 70560"
 * with Change (DeclutterMilesOrigin, source "zip").
 *
 * The typed ZIP holds until the member asks the device again ("Use my location"), which clears it.
 * Guard: src/test/fixQueue1203/q4-93.test.tsx.
 */
import { deriveFallbackLocation } from "@/hooks/useUserLocation";
import type { DeclutterOrigin } from "./useDeclutterOrigin";

export interface TypedZipPlace {
  lat: number;
  lng: number;
  zip: string;
}

/** The ZIP's area, or null when the lookup cannot place it (out of state, unknown, or the read failed). */
export async function placeForZip(zip: string): Promise<TypedZipPlace | null> {
  const fb = await deriveFallbackLocation({ zip_code: zip });
  return fb && fb.source === "zip" ? { lat: fb.lat, lng: fb.lng, zip } : null;
}

/** Browse's origin with a typed ZIP on top: miles from the ZIP's area, and "Use my location" clears it. */
export function withTypedZip<T extends { origin: DeclutterOrigin; zip: string | null; fromSavedSearch: boolean; askDevice: () => void }>(
  o: T,
  place: TypedZipPlace | null,
  clear: () => void,
): T {
  if (!place) return o;
  return {
    ...o,
    origin: { status: "ready", lat: place.lat, lng: place.lng, source: "zip", approximate: true },
    zip: place.zip,
    fromSavedSearch: false,
    askDevice: () => {
      clear();
      o.askDevice();
    },
  };
}
