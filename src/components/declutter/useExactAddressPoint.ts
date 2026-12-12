/**
 * The point for a typed address, shared by the sell form, the bunch and move lists and the return address. An exact
 * match or the member's own position at the address is the point: the handover checks refuse anyone 200 m from it.
 * FTU-0850 (owner 2026-12-11): a seller whose house the map can't find may post anyway. `forPickup` (Post and Save only)
 * gives the street or town point AFTER the server has marked it as rough; until the seller confirms the spot from home
 * the buyer gets no map point, Helpr delivery isn't priced and the pickup can't be marked ready (20261211171158).
 * Any other lookup still refuses it. The return address alone may ask for allowApproximate. The lookup module is import()ed here, so it only loads when a lookup is made.
 */
import { useCallback, useRef, useState } from "react";
import { metresBetween } from "../../../supabase/functions/_shared/addressMatch";
import { track } from "@/lib/analytics";

/** `here`: the member set it by standing there ("I'm at this address"); the map can't find the address by its words. */
export interface AddressPoint { lat: number; lng: number; address: string; here?: true }

/** How far a shared location may be from the town or street we did find: a big rural parish, not a neighboring one. */
const SHARED_LOCATION_MAX_METRES = 40_000;

/** The form asks for the address's area point only while it is showing this note. */
export interface InexactAddress { address: string; near: { lat: number; lng: number } }

/**
 * Q2552: an address we cannot place is the member's to fix, and the form shows plain words for it, so the
 * QueryCache/MutationCache hooks skip it like any designed refusal (Sentry JAVASCRIPT-57 was this, from the return
 * address form). A lookup that could not answer at all is an outage and stays a plain, reported Error.
 */
function refused(code: string): Error {
  return Object.assign(new Error(code), { designedRefusal: true });
}

export function useExactAddressPoint(notFoundCode: "invalid_location" | "address_not_found" = "invalid_location") {
  const [point, setPoint] = useState<AddressPoint | null>(null);
  const [inexact, setInexact] = useState<InexactAddress | null>(null);
  const [locating, setLocating] = useState(false);
  /** The rough point already marked for this address: one Post asks for it more than once. */
  const rough = useRef<AddressPoint | null>(null);

  /** The saved point for this address, or throws Error(<code>) for declutterErrorMessage. */
  const locate = useCallback(async (raw: string, opts?: { allowApproximate?: boolean; forPickup?: boolean }): Promise<AddressPoint & { approximate?: boolean }> => {
    const address = raw.trim();
    if (point && point.address === address) {
      // FTU-0850: said to the server at Post or Save, never earlier: a guest fills the form before signing in.
      if (opts?.forPickup && point.here) {
        const { markSellerSetPoint } = await import("@/lib/declutter/confirmSpot");
        await markSellerSetPoint(point.lat, point.lng);
      }
      return point;
    }
    if (opts?.forPickup && rough.current?.address === address) return { ...rough.current, approximate: true };
    const { lookUpAddress } = await import("@/lib/addressLookup");
    const found = await lookUpAddress(address);
    if (found.status === "exact") {
      const p = { lat: found.lat, lng: found.lng, address };
      setPoint(p);
      setInexact(null);
      return p;
    }
    // Only the return address (lead 2026-10-30): return_lat feeds the seller's map link and no distance check reads it.
    if (found.status === "approximate" && opts?.allowApproximate) return { lat: found.lat, lng: found.lng, address, approximate: true };
    if (found.status === "approximate") {
      setInexact({ address, near: { lat: found.lat, lng: found.lng } });
      if (opts?.forPickup) {
        // Marked first: a rough point the server doesn't know about would be given to the buyer as the house.
        const { markRoughPickupPoint } = await import("@/lib/declutter/confirmSpot");
        if (await markRoughPickupPoint(found.lat, found.lng)) {
          rough.current = { lat: found.lat, lng: found.lng, address };
          return { ...rough.current, approximate: true };
        }
      }
      throw refused("address_not_exact");
    }
    setInexact(null);
    throw found.status === "unavailable" ? new Error("address_lookup_unavailable") : refused(notFoundCode);
  }, [point, notFoundCode]);

  /** A pick from the address list that Apple placed at the house: the point comes with it, so no lookup is made. */
  const takePicked = useCallback((p: AddressPoint) => {
    setPoint(p);
    setInexact(null);
  }, []);

  /** "I'm at this address": stores where the member is, once it is plausibly near the area we found. */
  const shareMyLocation = useCallback(async (): Promise<AddressPoint> => {
    if (!inexact) throw refused(notFoundCode);
    setLocating(true);
    try {
      const { currentPosition } = await import("@/lib/declutter/position");
      const here = await currentPosition();
      if (metresBetween(here, inexact.near) > SHARED_LOCATION_MAX_METRES) {
        track("address_location_refused", { reason: "too_far" });
        throw refused("location_far_from_address");
      }
      const p: AddressPoint = { lat: here.lat, lng: here.lng, address: inexact.address, here: true };
      setPoint(p);
      setInexact(null);
      track("address_location_used", {});
      return p;
    } finally {
      setLocating(false);
    }
  }, [inexact, notFoundCode]);

  return { point, setPoint, takePicked, inexact, locating, locate, shareMyLocation };
}
