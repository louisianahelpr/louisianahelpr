import { useEffect } from "react";
import { loadModule } from "@/lib/loadModule";

/**
 * Audit 12-1 #59: 'Skip to content' skips the public header (the handler and its reasons: ./publicHeaderSkip.ts).
 * The handler loads in its own chunk after the header draws, so the home page's first screen (Navbar is on '/'s
 * critical path) and the boot chunk (App.tsx) carry only this loader. Guard: src/test/skipLinkPastPublicHeader1201.test.tsx.
 */
export function usePublicHeaderSkipLink(): void {
  useEffect(() => {
    let on = true;
    let stop: (() => void) | undefined;
    loadModule(() => import("./publicHeaderSkip"))
      .then((m) => {
        if (on && m) stop = m.attachSkipPastPublicHeader();
      })
      .catch((e: unknown) => {
        // The link keeps its plain jump to #main-content.
        console.warn("skip link: public header handler failed to load", e);
      });
    return () => {
      on = false;
      stop?.();
    };
  }, []);
}
