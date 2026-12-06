import { useEffect, useRef } from "react";
import { useInAppLinkGuard } from "@/components/profile/profileEditForm/useInAppLinkGuard";
import { setLeaveGuard } from "@/lib/leaveGuardRegistry";

/**
 * SHO-046 (deep audit 12-03, fix queue Q2-06): a form with unsaved edits asks before a way out drops them, not only
 * its own header back arrow. The app mounts <BrowserRouter> (no data router, so no useBlocker), so the ways out are
 * caught one by one while `active`:
 *   * Back, Android back and iOS swipe-back: one copy of the current history entry (same URL and router state, plus a
 *     marker) sits on top. Back pops it, React Router sees no navigation, and `onBlocked(null)` asks first.
 *   * In-app links (the desktop rail, links on the page): useInAppLinkGuard catches the click, `onBlocked(to)`.
 *   * The phone dock's tab buttons and quick menus (MobileNav) and the bell's rows and buttons (NotificationPanel), the top bar's
 *     Inbox, Help and photo menu (InboxButton, HelpEntry, DesktopTopNav) and the Create sheet
 *     navigate in code, so they ask `leaveIsGuarded(to)` first (src/lib/leaveGuardRegistry.ts). Any other button that
 *     navigates in code has to ask too.
 *   * Closing or reloading the tab: the browser's own question (beforeunload, in useInAppLinkGuard).
 * The caller turns `active` off while its "Leave without saving?" dialog is open and once the member chose Leave, then
 * navigates itself (`null` = back). `rearm`: a new value puts the history copy on top of the CURRENT entry, for a page
 * that moved on (#add-item) while it stayed active, where Back would otherwise leave without popping the copy. Pass a stable `onBlocked` (a state setter or a useCallback).
 */
const MARK = "lhLeaveGuard";

const markedOnTop = () => {
  const s = window.history.state as Record<string, unknown> | null;
  return !!s && s[MARK] === true;
};

/**
 * True while a guard's history copy is the current entry. A page that navigates on its own while guarded (a save
 * that opens the shop page) replaces the copy instead of pushing past it, so Back then lands on the page once.
 */
export function leaveGuardOnTop(): boolean {
  return typeof window !== "undefined" && markedOnTop();
}

export function useLeaveGuard(active: boolean, onBlocked: (to: string | null) => void, rearm: unknown = null): void {
  const ref = useRef(onBlocked);
  ref.current = onBlocked;
  useInAppLinkGuard(active, onBlocked);
  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const unregister = setLeaveGuard((to) => ref.current(to));
    let onTop = true;
    const prev = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.pushState({ ...prev, [MARK]: true }, "");
    const onPop = () => {
      // A sheet's own copy entry (useCloseOnBack) carries this marker too: popping back onto ours is not leaving.
      if (!onTop || markedOnTop()) return;
      onTop = false;
      ref.current(null);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      unregister();
      // Turned off without Back (saved, or the dialog opened from the header arrow or a link): take our copy back off,
      // unless the page already navigated away from it.
      if (onTop && markedOnTop()) window.history.back();
    };
  }, [active, rearm]);
}
