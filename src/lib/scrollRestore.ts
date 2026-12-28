/**
 * Back returns to the same place in the list (DBR-01, audit 12-27). ScrollToTop saved and put back only AppShell's
 * scroller and the window, so on every screen built on SectionScreen or AppPage (which scroll their own
 * [data-app-page-scroll] column) nothing was saved, and the one retry it made ran before the list was drawn again.
 *
 * Now each history entry keeps which scroller moved and how far; Back keeps trying until the page is tall enough, and
 * stops the moment the reader touches, scrolls or types, or something else moves the page.
 * Guard: src/test/scrollRestoreBack1227.test.tsx.
 */
const PAGE_SCROLLERS = ".app-shell-scroll, [data-app-page-scroll]";

export interface SavedScroll {
  top: number;
  /** True: the page's own column scrolled. False: the window did. */
  inPage: boolean;
}

/** The page's own column when it scrolls (the longest, if a page draws two); null when the window does. */
function pageScroller(): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const el of document.querySelectorAll<HTMLElement>(PAGE_SCROLLERS)) {
    if (el.scrollHeight - el.clientHeight < 2) continue;
    if (!best || el.scrollHeight - el.clientHeight > best.scrollHeight - best.clientHeight) best = el;
  }
  return best;
}

/** Where the page is now. */
export function readScroll(): SavedScroll {
  const el = pageScroller();
  return el && (el.scrollTop > 0 || window.scrollY === 0) ? { top: el.scrollTop, inPage: true } : { top: window.scrollY, inPage: false };
}

/** The place a scroll event says the page is at, or null when it came from something inside the page (a row of cards). */
export function scrollFrom(target: EventTarget | null): SavedScroll | null {
  if (target === document || target === window) return { top: window.scrollY, inPage: false };
  return target instanceof HTMLElement && target.matches(PAGE_SCROLLERS) ? { top: target.scrollTop, inPage: true } : null;
}

/** How long Back waits for the list to be drawn again, and how long it holds the place once it is there. */
const WAIT_MS = 4000;
const HOLD_MS = 600;
const READER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Puts the page back at `saved`; `done` runs once, when it is there or has given up. Returns a cancel. */
export function restoreScroll(saved: SavedScroll, done: () => void): () => void {
  let frame = 0;
  let over = false;
  let set: number | null = null;
  let heldUntil = 0;
  const until = performance.now() + WAIT_MS;
  const stop = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    for (const e of READER) window.removeEventListener(e, stop, true);
    done();
  };
  const place = () => {
    if (over) return;
    const el = saved.inPage ? pageScroller() : null;
    const at = el ?? document.scrollingElement ?? document.documentElement;
    if (!saved.inPage || el) {
      const room = Math.max(0, at.scrollHeight - at.clientHeight);
      const now = Math.round(el ? el.scrollTop : window.scrollY);
      // Something else moved the page after us (its own scrollIntoView): leave it there.
      if (set !== null && Math.abs(now - set) > 2 && room >= set) return stop();
      const want = Math.min(saved.top, room);
      if (Math.abs(now - want) > 1) {
        if (el) el.scrollTop = want;
        else window.scrollTo(0, want);
      }
      set = Math.round(el ? el.scrollTop : window.scrollY);
      if (Math.abs(set - saved.top) <= 2) heldUntil ||= performance.now() + HOLD_MS;
      else heldUntil = 0;
    }
    if (performance.now() >= (heldUntil || until)) return stop();
    frame = requestAnimationFrame(place);
  };
  for (const e of READER) window.addEventListener(e, stop, { capture: true, passive: true });
  place();
  return stop;
}
