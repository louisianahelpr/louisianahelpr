import { useCallback, useRef, useState } from "react";
import { clearBackgroundedAt } from "@/lib/appLock";

/**
 * Whether AppLockGate's lock is up, and the one place it goes up or down.
 *
 * With the lock up, leaving the app used to record a new "left at" time, and coming back inside the grace minutes read it
 * and opened the account: cancel Face ID, press Home, come back (review of 2026-12-28). So:
 *   - the lock going up spends the stored time, wherever it came from: an empty time always locks;
 *   - `lockedNow` is read by the phone's leave/return events, which run outside React: locked, nothing is recorded, and
 *     coming back never opens anything. Only `setLocked(false)` does: Face ID or the passcode passed, or nobody is
 *     signed in.
 * Guard: src/test/appLockNeverOpensByLeaving.test.tsx.
 */
export function useLockState(lockedAtStart: () => boolean) {
  const [locked, setState] = useState(() => {
    const on = lockedAtStart();
    if (on) clearBackgroundedAt();
    return on;
  });
  const now = useRef(locked);
  const setLocked = useCallback((on: boolean) => {
    now.current = on;
    if (on) clearBackgroundedAt();
    setState(on);
  }, []);
  const lockedNow = useCallback(() => now.current, []);
  return { locked, setLocked, lockedNow };
}
