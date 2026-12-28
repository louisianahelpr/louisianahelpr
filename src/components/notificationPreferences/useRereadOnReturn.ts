import { useEffect, useRef } from "react";

/**
 * SET-02: a settings page left open kept showing what it read when it opened, while another device or an email's
 * unsubscribe link had changed it. `reread` runs when the page comes back into view (a phone app reopened, a tab
 * brought back), never while `busy` (a save is still on its way).
 */
export function useRereadOnReturn(reread: () => void, busy: boolean): void {
  const latest = useRef({ reread, busy });
  latest.current = { reread, busy };
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && !latest.current.busy) latest.current.reread();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
}
