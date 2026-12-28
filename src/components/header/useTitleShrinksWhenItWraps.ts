import { useLayoutEffect, useRef } from "react";

/** The smallest a title is set to keep a word whole; the page's own text size. */
const MIN_TITLE_PX = 14;

/** The class index.css sets smaller on a phone, beside `.page-title-long` (JA-14). */
const TITLE_WRAPS_CLASS = "page-title-wraps";

/**
 * Jobs audit 11-21 (L23): a short title still wrapped at the large size on a phone when the row's icons left it
 * little room ("Saved Helprs" and "Host automation" on two lines at 375, beside search and Help). The length rule
 * (LONG_TITLE_CHARS) guessed from the character count; this measures: a wrapping title that takes more than one
 * line at the large size gets TITLE_WRAPS_CLASS, which sets it at the long-title size (index.css, phones only).
 * UI-23 (audit 12-25): at 320 a word was still wider than its room and broke in the middle ("profil / e"). Then the title
 * is set just small enough for its longest word.
 * Re-measured when the row's width changes. Guard: src/test/titleShrinksWhenItWraps1121.test.tsx.
 */
export function useTitleShrinksWhenItWraps<T extends HTMLElement>(enabled: boolean, title: unknown) {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const check = () => {
      el.classList.remove(TITLE_WRAPS_CLASS);
      el.style.removeProperty("font-size");
      const line = parseFloat(getComputedStyle(el).lineHeight);
      const wraps = Number.isFinite(line) && line > 0 && el.getBoundingClientRect().height > line * 1.5;
      el.classList.toggle(TITLE_WRAPS_CLASS, wraps);
      if (!wraps) return;
      // With words kept whole, what sticks out is a word wider than the room.
      el.style.overflowWrap = "normal";
      const [room, needs] = [el.clientWidth, el.scrollWidth];
      el.style.removeProperty("overflow-wrap");
      if (room <= 0 || needs <= room) return;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(size)) el.style.setProperty("font-size", `${Math.max(MIN_TITLE_PX, Math.floor((size * room) / needs))}px`, "important");
    };
    check();
    if (typeof ResizeObserver === "undefined") return;
    let width = el.parentElement?.clientWidth ?? 0;
    const ro = new ResizeObserver(() => {
      const next = el.parentElement?.clientWidth ?? 0;
      if (next === width) return; // only the row's width changes what fits (our own class changes the height)
      width = next;
      check();
    });
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [enabled, title]);
  return ref;
}
