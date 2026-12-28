/**
 * Is the app lock (or its wordless cover) over the screen right now, and what waits until it is gone (IPH-08, audit
 * 2026-12-27).
 *
 * A phone alert that came in while the lock was up drew its toast on TOP of it: the sender, the message ("alarm code
 * 4411") and a View button, on a phone whose owner had asked for Face ID first. Toasts sit above everything by design.
 *
 *   - While the cover is up, <html data-app-covered> hides the toaster (index.css): nothing is drawn or read aloud.
 *   - A phone alert waits (whenAppUncovered) and shows once the right person has opened the app. Signed out behind the
 *     lock: it is dropped, never shown to whoever signs in next.
 *
 * Only React is imported: AppLockGate (every page's boot) and nativePush both read it.
 */
import { useLayoutEffect } from "react";

const COVERED_ATTR = "data-app-covered";
/** The newest few only: a phone left locked all day would otherwise open on a wall of old alerts. */
const KEEP = 3;

let covered = false;
let waiting: Array<() => void> = [];

/** AppLockGate says when its cover goes up and comes down. `signedIn` false drops what was waiting. */
function setAppCovered(on: boolean, signedIn: boolean): void {
  covered = on;
  document.documentElement.toggleAttribute(COVERED_ATTR, on);
  if (on) return;
  const ready = signedIn ? waiting : [];
  waiting = [];
  for (const show of ready) show();
}

/** AppLockGate's call. A layout effect, so the toaster is hidden in the same frame the cover is drawn. */
export function useAppCovered(coverUp: boolean, signedIn: boolean): void {
  useLayoutEffect(() => {
    setAppCovered(coverUp, signedIn);
  }, [coverUp, signedIn]);
}

/** Run now, or as soon as the cover is gone. */
export function whenAppUncovered(show: () => void): void {
  if (!covered) {
    show();
    return;
  }
  waiting = [...waiting, show].slice(-KEEP);
}
