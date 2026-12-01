/**
 * Drops a gift guide's server-drawn first screen (audit 11-30 High #9) once the page's own first screen is drawn.
 *
 * Kept apart from guideShellHandoff.ts on purpose (lander 11-30): the hand-off runs in main.tsx at boot and the drop
 * runs only on the guide pages. One module imported by both became its own chunk on EVERY route's critical path
 * (/home went over its Q178 budget, 295 KB against 280 +5%); split, the hand-off folds into main and the drop rides in
 * the guide chunks. The id is the same overlay's (guideShell1130.test.ts pins the two equal).
 */
const GUIDE_SHELL_ID = "lh-guide-shell";

/**
 * Removes the overlay (the page's own first screen is drawn). Safe to call on every render. Audit 12-1 #26: the overlay
 * scrolls on its own, so a visitor who scrolled it lands at the same place on the page (the two draw the same top).
 */
export function dropGuideShell(doc: Document = document): void {
  const el = doc.getElementById(GUIDE_SHELL_ID);
  if (!el) return;
  const y = el.scrollTop;
  el.remove();
  // Audit 12-1: the hand-off hid the page under the live shell from screen readers and Tab (guideShellHandoff.ts).
  const root = doc.getElementById("root");
  if (root?.hasAttribute("data-lh-shell-covers")) {
    root.removeAttribute("inert");
    root.removeAttribute("aria-hidden");
    root.removeAttribute("data-lh-shell-covers");
  }
  if (y > 0) doc.defaultView?.scrollTo(0, y);
}

/**
 * Audit 12-1: gifts opened from the shell before the app was up (the hand-off notes their links in window.__lhShellOut)
 * are logged now, each once, through `send` (GiftGuides passes GiftOut's gift_out_click).
 */
export function flushShellGiftOuts(send: (href: string) => void, doc: Document = document): void {
  const outs = (doc.defaultView as (Window & { __lhShellOut?: string[] }) | null)?.__lhShellOut;
  if (!outs) return;
  for (const href of outs.splice(0)) send(href);
}
