import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from "react";
import { clearBackgroundedAt, isAppLockEnabled } from "@/lib/appLock";

/**
 * Nobody is signed in: there is nothing to lock, so AppLockGate's lock comes down.
 *
 * Gated on `isReady`, not just on the user. `useAuthReady` reports `{ user: null, isReady: false }` for the first few
 * milliseconds of every launch while it restores the session; treating that as "signed out" used to unlock the app before
 * auth resolved, after which nothing ever put the cover back.
 *
 * `gaveUp` (review of 2026-12-28): with no signal the app stops waiting for a saved sign-in and shows itself signed out.
 * The lock came down for that too, and when the sign-in arrived the account opened with no Face ID. So a lock taken down
 * on a guess is owed: it goes back up, and asks, with the account. (Someone who signs in with a password meanwhile is
 * asked once more.) Leaving the app while it is only a guess owes it too (the function this answers): nobody's "left at"
 * time is recorded then, so the trip could be any length. Guard: src/test/appLockWaitsForASlowSignIn.test.tsx.
 *
 * `hydrated`: on a phone restored from a backup the lock's own setting is read last, after "nobody is signed in", and
 * puts the lock up over the log-in page, as a cover with no button. So this runs again once it has been read.
 */
export function useNobodySignedIn(
  { supported, hydrated, isReady, signedIn, gaveUp }: { supported: boolean; hydrated: boolean; isReady: boolean; signedIn: boolean; gaveUp: boolean },
  { lockedNow, setLocked, setCovered, hasAutoPrompted }: {
    lockedNow: () => boolean; setLocked: (on: boolean) => void; setCovered: (on: boolean) => void; hasAutoPrompted: MutableRefObject<boolean>;
  },
): () => void {
  const owed = useRef(false);
  const guessing = useRef(false);
  // A layout effect: the lock is back in the same frame the account is.
  useLayoutEffect(() => {
    guessing.current = isReady && !signedIn && gaveUp;
    if (!supported || !isReady) return;
    if (signedIn) {
      if (!owed.current) return;
      owed.current = false;
      hasAutoPrompted.current = false;
      setLocked(true);
      return;
    }
    owed.current = gaveUp && (owed.current || lockedNow());
    setLocked(false);
    setCovered(false);
    // Explicit sign-out must not bank grace time for whoever signs in next.
    clearBackgroundedAt();
    // Signing back IN on this same launch must not then demand a biometric: the user just proved themselves with a
    // password or an OAuth round-trip, which is strictly stronger than the lock.
    hasAutoPrompted.current = true;
  }, [supported, hydrated, isReady, signedIn, gaveUp, lockedNow, setLocked, setCovered, hasAutoPrompted]);
  return useCallback(() => {
    if (guessing.current && isAppLockEnabled()) owed.current = true;
  }, []);
}
