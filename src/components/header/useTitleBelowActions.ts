import { useLayoutEffect, useRef, useState } from "react";

/** Less room than this beside the buttons and a title that does not fit there gets its own row. */
const MIN_TITLE_ROOM_PX = 144;
const PHONE_BELOW_PX = 640;
const ROW_GAP_PX = 12;

/**
 * JFI-01: on a phone, a job named "Clean out a garage" had 27px beside back, share, save, report, Help and the Inbox (none
 * at all at 320), so it ran down the page a few letters a line. Only titles over 24 letters were moved under the
 * buttons. This measures instead: the buttons' own widths, never the title's box, so moving it cannot flip it back.
 * Returns refs for the row and the title, and whether the title goes under the buttons. Runs before the first paint and
 * again when the row or its buttons change size. Guard: src/test/jobTitleOwnRow1227.test.tsx.
 */
export function useTitleBelowActions(enabled: boolean, title: string) {
  const row = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLElement | null>(null);
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const el = row.current;
    if (!enabled || !el) {
      setBelow(false);
      return;
    }
    const check = () => {
      const text = heading.current;
      const column = text?.parentElement;
      if (!text || !column || window.innerWidth >= PHONE_BELOW_PX) return setBelow(false);
      const others = [...el.children].filter((c) => c !== column).map((c) => c.getBoundingClientRect().width).filter((w) => w > 0);
      // The row's own gap-3, as a number: moved below, the row closes that gap, and reading it back would flip the answer.
      const gap = ROW_GAP_PX;
      const room = el.clientWidth - others.reduce((sum, w) => sum + w, 0) - gap * others.length;
      const wrap = text.style.whiteSpace;
      text.style.whiteSpace = "nowrap";
      const needs = text.scrollWidth;
      text.style.whiteSpace = wrap;
      setBelow(el.clientWidth > 0 && room < MIN_TITLE_ROOM_PX && needs > room);
    };
    check();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(check);
    watch.observe(el);
    for (const child of el.children) if (child !== heading.current?.parentElement) watch.observe(child);
    return () => watch.disconnect();
  }, [enabled, title]);
  return { row, heading, below };
}
