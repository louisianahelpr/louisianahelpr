/**
 * MNO-15 (messages audit 12-27): the Declutter chats opened on their oldest message and stayed there when a new one came
 * in, so on a phone the whole chat had to be scrolled to read the last line. A chat sheet opens at its newest message,
 * stays there while its photos and cards are still being drawn, and follows a new message: always one's own, the other
 * side's only when the reader has not scrolled up to read.
 */
import { useEffect, useRef, type RefObject } from "react";

/** Closer to the end than this counts as reading the newest message. */
const NEAR_PX = 120;

export function useStayAtNewest(ref: RefObject<HTMLElement | null>, newest: { id: string; mine: boolean } | null | undefined): void {
  const atEnd = useRef(true);
  const id = newest?.id;
  const mine = newest?.mine === true;
  useEffect(() => {
    const el = ref.current;
    if (!el || !id) return;
    const toEnd = () => { if (atEnd.current) el.scrollTop = el.scrollHeight; };
    if (mine) atEnd.current = true;
    toEnd();
    const onScroll = () => { atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_PX; };
    el.addEventListener("scroll", onScroll, { passive: true });
    // The next step, the photos and the message box get their height after the messages: no scroll event says so.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(toEnd);
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    return () => { el.removeEventListener("scroll", onScroll); ro?.disconnect(); };
  }, [ref, id, mine]);
}
