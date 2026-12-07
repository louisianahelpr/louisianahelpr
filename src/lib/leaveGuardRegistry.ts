/**
 * SHO-046 (fix queue 12-03 Q2-06): the one form that asks before leaving right now (useLeaveGuard), for buttons that
 * navigate in code (the phone dock). Its own tiny module so the dock, on the first paint, loads nothing else.
 */
let current: ((to: string) => void) | null = null;

/** True when a form with unsaved edits asked first, so the caller stays put. */
export function leaveIsGuarded(to: string): boolean {
  // A button to the page already open leaves nothing (as useInAppLinkGuard's links).
  if (!current || to === window.location.pathname + window.location.search + window.location.hash) return false;
  current(to);
  return true;
}

/** Sets the asking form (useLeaveGuard); returns the undo, which clears it only if it is still this one. */
export function setLeaveGuard(ask: (to: string) => void): () => void {
  current = ask;
  return () => {
    if (current === ask) current = null;
  };
}
