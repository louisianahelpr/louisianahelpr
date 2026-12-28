/**
 * Where a SHOPPER's miles are measured from: the ZIP or town they typed (kept for the visit, src/lib/typedPlace.ts), else
 * useDeclutterOrigin. One answer for Browse, Free, Wanted and the item page (DBR-04, audit 12-27: a typed place lived in
 * Browse's own state, so opening an item and coming back, or a refresh, forgot it and "Within 10 mi" stopped working).
 *
 * It never says where a SELLER is: selling, going online and Shops keep useDeclutterOrigin.
 * Guard: src/test/declutterBrowseWalk1227.test.tsx.
 */
import { useMemo, useSyncExternalStore } from "react";
import type { LouisianaPlace } from "@/lib/louisianaPlace";
import { onTypedPlace, parseTypedPlace, readTypedPlace, setTypedPlace } from "@/lib/typedPlace";
import { useDeclutterOrigin, type DeclutterOrigin } from "./useDeclutterOrigin";

/** An origin with a typed place on top: miles from that place, and "Use my location" clears it. */
function withTypedPlace<T extends { origin: DeclutterOrigin; zip: string | null; fromSavedSearch: boolean; askDevice: () => void }>(o: T, place: LouisianaPlace | null): T {
  if (!place) return o;
  return {
    ...o,
    origin: { status: "ready", lat: place.lat, lng: place.lng, source: "zip", approximate: true },
    zip: place.name,
    fromSavedSearch: false,
    askDevice: () => {
      setTypedPlace(null);
      o.askDevice();
    },
  };
}

/** A saved search opened from its row (`savedNear`) keeps its own place, as its alerts do. */
export function useShoppingOrigin(savedNear?: { lat: number; lng: number } | null) {
  const raw = useSyncExternalStore(onTypedPlace, readTypedPlace, () => null);
  const place = useMemo(() => parseTypedPlace(raw), [raw]);
  return { ...withTypedPlace(useDeclutterOrigin(savedNear), savedNear ? null : place), typed: !savedNear && !!place };
}
