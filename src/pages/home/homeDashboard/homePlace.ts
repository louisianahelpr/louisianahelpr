/**
 * WHERE HOME THINKS THE MEMBER IS (FTU-0069, fix queue Q3-05 review). "Jobs near you" and the Declutter strip read only
 * the device's 5-minute fix (getCachedUserLocation), which about 95% of new members have never given, so both lists
 * were the whole state. Now, with no device fix, they use the place on the member's profile: its saved position, else
 * its ZIP's parish centre, else its parish centre (deriveFallbackLocation, the order useUserLocation already uses). Never
 * asks the device and writes nothing back.
 *
 * `onFile`: Home knows any place at all (a device fix, or a position, ZIP or parish on the profile). Without one, Home
 * says "in Louisiana", never "near you".
 * `ready`: the profile's place has been worked out (or there is none to work out), so a read keyed on `place` is not
 * made twice. A profile that arrives later moves the key and the read follows.
 * Guard: src/test/fixQueue1203/q3-05.test.tsx (FTU-0069).
 */
import { useQuery } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { deriveFallbackLocation, getCachedUserLocation } from "@/hooks/useUserLocation";

export interface HomePlace {
  place: { lat: number; lng: number } | null;
  onFile: boolean;
  ready: boolean;
}

export function useHomePlace(): HomePlace {
  const device = getCachedUserLocation();
  const { profile } = useCurrentUser();
  const lat = profile?.latitude ?? null;
  const lng = profile?.longitude ?? null;
  const zip = profile?.zip_code ?? null;
  const parish = profile?.parish ?? null;
  const profileHasPlace = (lat != null && lng != null) || !!zip || !!parish;
  const fallback = useQuery({
    queryKey: ["home", "place", lat, lng, zip, parish],
    queryFn: async () => (await deriveFallbackLocation({ latitude: lat, longitude: lng, zip_code: zip, parish })) ?? null,
    enabled: !device && profileHasPlace,
    staleTime: Infinity,
  });
  const found = fallback.data ?? null;
  const place = device ? { lat: device.lat, lng: device.lng } : found ? { lat: found.lat, lng: found.lng } : null;
  return { place, onFile: !!device || profileHasPlace, ready: !!device || !profileHasPlace || fallback.isFetched };
}
