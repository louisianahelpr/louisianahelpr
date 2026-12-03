/**
 * DEC-218 (audit 12-03, review): a screen that pins its own bar to the bottom of a phone screen (checkout's sticky Pay
 * bar) marks the page with `data-own-bottom-bar` on <html> while that bar is pinned, so the floating "Online for
 * deliveries" chip stays off it on any URL, not only `?checkout=`. A count, so two pinned bars never unmark each other.
 */
import { useEffect, useSyncExternalStore } from "react";

let pinned = 0;
const listeners = new Set<() => void>();

function publish(): void {
  if (typeof document !== "undefined") {
    if (pinned > 0) document.documentElement.dataset.ownBottomBar = "";
    else delete document.documentElement.dataset.ownBottomBar;
  }
  for (const l of listeners) l();
}

/** Marks the page while `active` is true and the calling component is mounted. */
export function useOwnBottomBar(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    pinned += 1;
    publish();
    return () => {
      pinned -= 1;
      publish();
    };
  }, [active]);
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const read = () => pinned > 0;

/** True while any screen has its own pinned bottom bar. */
export function useHasOwnBottomBar(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
