/**
 * FTU-0106 (fix queue Q3-05): the short tour was finished or skipped on this device (helpr_tour_seen_<id>), so Get
 * started's "Take a quick tour" row ticks itself. Written by TourReplayHost when the tour closes; small, imports
 * nothing heavy.
 */
import { safeStorage } from "@/lib/safeStorage";

export const tourSeenKey = (userId: string) => `helpr_tour_seen_${userId}`;
/** Fired on window when the tour closes, so a Get started already on screen ticks its row. */
export const TOUR_SEEN_EVENT = "helpr:tour-seen";

export function readTourSeen(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    return safeStorage.getItem(tourSeenKey(userId)) === "1";
  } catch {
    return false; // blocked storage: the row stays to do, which only offers the tour again
  }
}

export function markTourSeen(userId: string | undefined) {
  if (!userId) return;
  try {
    safeStorage.setItem(tourSeenKey(userId), "1");
  } catch {
    /* best-effort: blocked storage only leaves the tour row unticked */
  }
  try {
    window.dispatchEvent(new Event(TOUR_SEEN_EVENT));
  } catch {
    /* no window (tests outside a DOM) */
  }
}
