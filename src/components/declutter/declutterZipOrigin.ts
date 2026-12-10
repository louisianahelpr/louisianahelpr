/**
 * FTU-0717 (fix queue 1203, Q4-93): a ZIP code typed into Declutter's search can be used as where the miles are
 * measured from. "Show items near 70560" resolves it with the same lookup profiles use (deriveFallbackLocation: the
 * ZIP's parish, so the miles are approximate), and Browse measures from there, nearest first, saying "Miles from 70560"
 * with Change (DeclutterMilesOrigin, source "zip").
 *
 * The typed ZIP holds until the member asks the device again ("Use my location"), which clears it.
 * Guard: src/test/fixQueue1203/q4-93.test.tsx.
 */
import { resolveParishByZip } from "@/lib/parishLookup";
import { getParishCentroid } from "@/lib/parishCentroids";
import type { DeclutterOrigin } from "./useDeclutterOrigin";

export interface TypedZipPlace {
  lat: number;
  lng: number;
  zip: string;
}

/** Thrown by placeForZip when the lookup itself failed (network or RPC), so the ZIP may be fine. */
export class ZipLookupFailedError extends Error {
  constructor(zip: string) {
    super(`ZIP lookup failed for ${zip}`);
    this.name = "ZipLookupFailedError";
  }
}

/**
 * The ZIP's area (its parish's centre, the same answer deriveFallbackLocation gives a profile ZIP), or null when
 * Louisiana has no such ZIP. A failed lookup throws ZipLookupFailedError instead of returning null, so Browse can say
 * "try again" rather than telling the person their ZIP is wrong (FTU-0717 review).
 */
export async function placeForZip(zip: string): Promise<TypedZipPlace | null> {
  const resolved = await resolveParishByZip(zip);
  if (resolved.status === "lookup-failed") throw new ZipLookupFailedError(zip);
  if (resolved.status !== "resolved") return null;
  const c = getParishCentroid(resolved.parish);
  return c ? { lat: c.lat, lng: c.lng, zip } : null;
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
