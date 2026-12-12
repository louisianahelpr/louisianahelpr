/**
 * V-218: previous / next arrows for a sideways item row, from lg up (a phone swipes; a mouse has no way to tell the
 * row scrolls). Each arrow scrolls one card width and hides at its end.
 */
import { useCallback, useEffect, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { RoundIconButton } from "@/components/ui/RoundIconButton";

const BTN = "absolute top-1/2 z-10 hidden -translate-y-1/2 border border-border bg-card text-foreground shadow-sm lg:flex";

export function DeclutterRowArrows({ scroller }: { scroller: RefObject<HTMLElement> }) {
  const [edge, setEdge] = useState({ prev: false, next: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdge({ prev: el.scrollLeft > 1, next: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, [scroller]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [scroller, measure]);
  const go = (dir: 1 | -1) => {
    const el = scroller.current;
    const card = el?.querySelector("li");
    if (!el || !card) return;
    el.scrollBy({ left: dir * (card.getBoundingClientRect().width + 12), behavior: "smooth" });
  };
  return (
    <>
      {edge.prev && (
        <RoundIconButton size="sm" data-row-prev="" className={`${BTN} left-0`} aria-label={wordInLang("ip.rows.prev", "Previous items")} onClick={() => go(-1)}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </RoundIconButton>
      )}
      {edge.next && (
        <RoundIconButton size="sm" data-row-next="" className={`${BTN} right-0`} aria-label={wordInLang("ip.rows.next", "Next items")} onClick={() => go(1)}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </RoundIconButton>
      )}
    </>
  );
}
