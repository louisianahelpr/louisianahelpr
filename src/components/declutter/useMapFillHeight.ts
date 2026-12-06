// Declutter Browse's desktop map column height, split out of DeclutterBrowseView.tsx for the component size ratchet
// (land #5149).
import { useLayoutEffect, useRef, useState } from "react";
import { mapFillHeight } from "@/lib/declutter/mapFillHeight";

/**
 * The desktop map column's height: the scroll column's visible height, so the sticky map fills the screen beside
 * the list while the list scrolls under the steady header (the Jobs map column fills its panel the same way), less
 * the padding around the list (mapFillHeight), so a short list beside the map does not scroll (DA-8).
 */
export function useFillHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const scroller = ref.current?.closest<HTMLElement>("[data-app-page-scroll]");
    if (!scroller) return;
    const measure = () => setHeight(mapFillHeight(scroller));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, []);
  return { ref, height };
}
