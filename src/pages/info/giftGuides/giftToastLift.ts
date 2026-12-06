import { useEffect } from "react";

/**
 * FTU-1522 (fix queue 12-03): while a gift guide toast shows, the My lists pill steps up out of its way. The body
 * carries data-gg-toast while at least one toast is up (the heart's note and My Wish List's "Removed" can overlap), and
 * the pill's lift is keyed on that attribute. Not body:has(.gg-toast): jsdom re-matches :has on every style read,
 * which made the gift guide tests time out.
 */
let open = 0;

export function useGiftToastLift(on: boolean) {
  useEffect(() => {
    if (!on || typeof document === "undefined") return;
    open += 1;
    document.body.dataset.ggToast = "";
    return () => {
      open = Math.max(0, open - 1);
      if (open === 0) delete document.body.dataset.ggToast;
    };
  }, [on]);
}
