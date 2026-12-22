import { useSyncExternalStore } from "react";

/**
 * Owner 12-21 (quiet list): the signed-out tab row says "Jobs (4)". Both guest screens draw that row, but only the Jobs
 * list reads jobs, so it leaves its count here and guest Declutter shows the same words without a second request.
 * Memory only (nothing stored on the device). `null` = not known, and a zero is never said ("Jobs (0)" over "No open
 * jobs right now." said it twice, D-145).
 */
let label: string | null = null;
const listeners = new Set<() => void>();

export function setGuestJobsCount(next: string | null): void {
  if (next === label) return;
  label = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** "4", "40+", or null when there is nothing to say yet. */
export function useGuestJobsCount(): string | null {
  return useSyncExternalStore(subscribe, () => label, () => null);
}

/** The words in the brackets: null at zero and until the list is on screen; "40+" while more pages are still unread. */
export function guestJobsCountLabel({ listedCount, capped, ready }: { listedCount: number; capped: boolean; ready: boolean }): string | null {
  if (!ready || listedCount === 0) return null;
  return capped ? `${listedCount}+` : String(listedCount);
}
