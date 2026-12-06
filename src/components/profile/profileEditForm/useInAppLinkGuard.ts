import { useEffect } from "react";

/**
 * FTU-0593 (fix queue 12-3 Q4-09): while Edit profile has unsaved edits, a tap on any in-app link outside the
 * form's own buttons (the desktop left rail, the dock, the header) would unmount Profile.tsx, where the field state
 * lives, and drop the edits with no word. The app has no data router (no useBlocker), so this catches the click on
 * the document in the capture phase, before react-router's Link sees it, and hands the destination to `onBlocked`
 * so the form can ask "Discard your changes?" first.
 *
 * Left alone: modified clicks (new tab), other buttons, links that open elsewhere (target, download, other origin)
 * and a link to the page already open. Pass a stable `onBlocked` (a state setter).
 *
 * On the web, closing or reloading the tab while `active` asks the browser's own question (beforeunload).
 */
export function useInAppLinkGuard(active: boolean, onBlocked: (to: string) => void) {
  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(el instanceof HTMLAnchorElement)) return;
      if ((el.target && el.target !== "_self") || el.hasAttribute("download")) return;
      const url = new URL(el.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      const to = `${url.pathname}${url.search}${url.hash}`;
      const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (to === here) return;
      e.preventDefault();
      e.stopPropagation();
      onBlocked(to);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [active, onBlocked]);
}
