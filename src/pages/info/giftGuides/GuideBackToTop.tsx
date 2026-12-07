import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { giftGuides as G } from "@/content/giftGuides";

/** Every element that scrolls a guide page: the document on the web, the app shell's scroller in the app. */
const SCROLLERS = "#main-content, .app-shell-scroll, [data-app-page-scroll]";

/** How far the page is scrolled, whichever element scrolls it. */
function scrolledBy(): number {
  let top = window.scrollY || document.documentElement.scrollTop || 0;
  document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => {
    top = Math.max(top, el.scrollTop);
  });
  return top;
}

/** Shown once the reader is past about two screens. Exported for its test. */
export function backToTopShown(scrolled: number, screen: number): boolean {
  return screen > 0 && scrolled > screen * 2;
}

/**
 * V-493 (audit 12-3): a themed guide (Bluey has about 300 gifts) is a very long scroll, so after about two screens a
 * "Back to top" button shows at the bottom right and takes the reader back up. Loaded after the page draws
 * (LazyGuideBackToTop), portaled to the body so `fixed` is the screen's, and placed above the My lists pill.
 */
export function GuideBackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(backToTopShown(scrolledBy(), window.innerHeight));
    check();
    // A scroll event does not bubble, but the capture phase sees the app shell's scroller too.
    document.addEventListener("scroll", check, { capture: true, passive: true });
    window.addEventListener("resize", check);
    return () => {
      document.removeEventListener("scroll", check, { capture: true });
      window.removeEventListener("resize", check);
    };
  }, []);
  if (!shown) return null;
  const toTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    document.querySelectorAll<HTMLElement>(SCROLLERS).forEach((el) => {
      if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "smooth" });
    });
  };
  return createPortal(
    <Button
      type="button"
      variant="outline"
      size="wrapSm"
      onClick={toTop}
      data-gift-back-to-top=""
      className="fixed right-4 z-40 gap-1.5 rounded-full bg-card font-semibold text-[hsl(var(--olivewood))] shadow-md"
      style={{ bottom: "calc(72px + var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px))" }}
    >
      <ArrowUp className="h-4 w-4 shrink-0" aria-hidden />
      {G.backToTop}
    </Button>,
    document.body,
  );
}
