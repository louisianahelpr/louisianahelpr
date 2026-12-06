import { useEffect, useState } from "react";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import { whenPageSettled } from "@/lib/pageSettled";

/**
 * V-493 (audit 12-3): the themed guides' "Back to top" button (GuideBackToTop.tsx), loaded once the page has settled
 * (whenPageSettled, like the Save for someone picker) so it never sits on the /gift-guides/:slug first load or shares
 * the link with the picks file. Until it is in, or if it fails (reported), nothing shows.
 */
const loadBackToTop = () => loadModule(() => import("./GuideBackToTop"));
type BackToTopModule = typeof import("./GuideBackToTop");

export function LazyGuideBackToTop() {
  const [Btn, setBtn] = useState<BackToTopModule["GuideBackToTop"] | null>(null);
  useEffect(() => {
    let live = true;
    const stop = whenPageSettled(() => {
      void loadBackToTop().then(
        (m) => {
          if (m && live) setBtn(() => (m as BackToTopModule).GuideBackToTop);
        },
        (e) => report(e as Error, { tags: { source: "LazyGuideBackToTop.load" } }),
      );
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  return Btn ? <Btn /> : null;
}
