// Moved unchanged out of GiftGuideView.tsx (2026-12-03) to keep that view under the 600-line component threshold.
/**
 * Scroll an element into view and keep it there while the rows above it draw (guide audit 1123 I8: each row skips
 * layout off screen, content-visibility, so one scroll on a full page load landed 46px past the $25 to $50 header as
 * the rows above took their real heights). Re-aligns each frame for SETTLE_MS, and stops the moment the reader scrolls.
 */
const SETTLE_MS = 1500;
export function settleScroll(id: string, block: ScrollLogicalPosition, onFirst?: (el: HTMLElement) => void) {
  const until = Date.now() + SETTLE_MS;
  let first = true;
  let stopped = false;
  // A reader who touches, scrolls or types is left where they are. (Not a scrollY check: the browser's own scroll
  // anchoring moves scrollY as the rows above draw, which is exactly the drift this corrects.)
  const INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const stop = () => { stopped = true; INPUT.forEach((t) => window.removeEventListener(t, stop)); };
  INPUT.forEach((t) => window.addEventListener(t, stop, { passive: true }));
  const step = () => {
    if (stopped) return;
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ block });
      if (first) onFirst?.(el);
      first = false;
    }
    if (Date.now() < until) requestAnimationFrame(step);
    else stop();
  };
  requestAnimationFrame(step);
}
