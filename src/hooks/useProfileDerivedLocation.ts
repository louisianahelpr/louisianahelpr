import { useEffect, useState } from "react";
import { deriveFallbackLocation, fallbackKey } from "@/lib/deriveFallbackLocation";
/**
 * FTU-0355: a first-time Browse showed no distance on any card, though the signup ZIP was known: the profile-derived
 * point was only read inside useUserLocation, which runs only once a Distance chip is picked. This reads the same
 * no-prompt chain (stored coordinates, then ZIP, then parish centroid) from the profile it is handed, never the device,
 * and writes nothing back. Cards already print every distance as approximate ("~12 mi").
 */
export function useProfileDerivedLocation(
  profile: Parameters<typeof deriveFallbackLocation>[0],
): { lat: number; lng: number; approximate: boolean } | null {
  const onFile = profile ? { latitude: profile.latitude ?? null, longitude: profile.longitude ?? null, zip_code: profile.zip_code ?? null, parish: profile.parish ?? null } : null;
  const key = fallbackKey(onFile);
  const [found, setFound] = useState<{ key: string; lat: number; lng: number; approximate: boolean } | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const [latitude, longitude, zip_code, parish] = JSON.parse(key) as [number | string | null, number | string | null, string | null, string | null];
    void deriveFallbackLocation({ latitude, longitude, zip_code, parish })
      .then((fb) => { if (alive) setFound(fb ? { key, lat: fb.lat, lng: fb.lng, approximate: fb.approximate } : null); })
      .catch((err: unknown) => {
        // No distance is what the card shows without one; logged for the record.
        console.warn("[location] profile-derived position could not resolve", err);
      });
    return () => { alive = false; };
  }, [key]);
  return found && found.key === key ? { lat: found.lat, lng: found.lng, approximate: found.approximate } : null;
}
