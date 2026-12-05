import { useEffect, useState } from "react";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";

/**
 * V-493 (audit 12-3): the themed guides' "Back to top" button (GuideBackToTop.tsx), loaded after the page draws so it
 * never sits on the /gift-guides/:slug first load. Until it is in, or if it fails (reported), nothing shows.
 */
const loadBackToTop = () => loadModule(() => import("./GuideBackToTop"));
type BackToTopModule = typeof import("./GuideBackToTop");

export function LazyGuideBackToTop() {
  const [Btn, setBtn] = useState<BackToTopModule["GuideBackToTop"] | null>(null);
  useEffect(() => {
    let live = true;
    void loadBackToTop().then(
      (m) => {
        if (m && live) setBtn(() => (m as BackToTopModule).GuideBackToTop);
      },
      (e) => report(e as Error, { tags: { source: "LazyGuideBackToTop.load" } }),
    );
    return () => {
      live = false;
    };
  }, []);
  return Btn ? <Btn /> : null;
}
