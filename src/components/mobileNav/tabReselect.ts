import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@/lib/accessibility";

/**
 * "You tapped the tab you are already on." The bottom nav and the desktop rail
 * announce it; a screen that resets on a re-tap listens. Home uses it to fold
 * its To do list back up (owner, 2026-10-19: Home always arrives collapsed,
 * including on tapping the Home tab).
 *
 * A re-tap also scrolls the page back to the top, like every phone tab bar (FTU-0180): the page's own scroller
 * (AppShell's `.app-shell-scroll` or AppPage's `[data-app-page-scroll]`) and the window.
 */
const EVENT = "helpr:tab-reselect";

export function announceTabReselect(path: string) {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: path }));
  const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
  document.querySelectorAll<HTMLElement>("[data-app-page-scroll], .app-shell-scroll").forEach((el) => {
    if (typeof el.scrollTo === "function") el.scrollTo({ top: 0, behavior });
  });
  if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior });
}

export function useOnTabReselect(path: string, onReselect: () => void) {
  const cb = useRef(onReselect);
  cb.current = onReselect;
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === path) cb.current();
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [path]);
}
