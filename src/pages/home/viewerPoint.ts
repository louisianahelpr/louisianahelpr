import { getCachedUserLocation } from "@/hooks/useUserLocation";
import type { Point } from "@/lib/jobDistance";

type Loc = { status: string; lat?: number; lng?: number } | null | undefined;

/**
 * Where Browse measures a job's distance FROM. The list, its groups and the job sheet all read this one answer (JFI-05,
 * JFI-20: the sheet skipped the device spot the row used, so the two could differ): the distance filter's location, else
 * a device spot already read this session (never a new prompt), else the profile's own area (FTU-0355).
 */
export function viewerPoint(userLoc: Loc, profileLoc: Point | null | undefined): Point | null {
  if (userLoc?.status === "ready" && userLoc.lat != null && userLoc.lng != null) return { lat: userLoc.lat, lng: userLoc.lng };
  const at = getCachedUserLocation() ?? profileLoc;
  return at ? { lat: at.lat, lng: at.lng } : null;
}
