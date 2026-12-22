import { useEffect, useRef, useState } from "react";
import { createLazyModule } from "@/lib/lazyModule";
import type { VirtualizedJobListProps } from "@/components/dashboard/VirtualizedJobList";

/**
 * The Jobs feed's rows: plain ones first, the virtualizer only for a long list.
 *
 * The virtualizer is ~7.5 KB gzip and a list shorter than STEP rows never needs it, so it is no longer part of the
 * first screen's download (Q178). The first STEP rows are ordinary rows in the page; a longer list fetches the
 * virtualizer once it is up and hands over to it while the feed is still at the top, where both draw the same rows
 * in the same places. Scrolled down, it stays plain (a hand-over would move the rows under the reader's thumb) and
 * adds rows as they come near. If the chunk never arrives, the plain list goes on to show every job.
 *
 * @see src/test/progressiveJobList.test.tsx
 */
const STEP = 30;

const virtualList = createLazyModule(() => import("./VirtualizedJobList"), "ProgressiveJobList.loadVirtualizer");

export function ProgressiveJobList<T>(props: VirtualizedJobListProps<T>) {
  const { items, scrollElementRef, getKey, renderItem, estimateSize = 132, className } = props;
  const long = items.length > STEP;
  const mod = virtualList.use();
  // Already here when the feed opens (a return visit): virtual from the first paint, as it always was.
  const [handedOver, setHandedOver] = useState(() => long && mod !== null);
  const [wanted, setWanted] = useState(STEP);
  const listRef = useRef<HTMLDivElement>(null);
  const restRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (long) virtualList.start();
  }, [long]);

  useEffect(() => {
    if (!long || !mod || handedOver) return;
    const scrollEl = scrollElementRef.current;
    const tryHandOver = () => {
      // Not under a keyboard reader either: the rows are drawn again, and focus would fall to the page.
      if ((scrollEl?.scrollTop ?? 0) > 0 || listRef.current?.contains(document.activeElement)) return;
      setHandedOver(true);
    };
    tryHandOver();
    scrollEl?.addEventListener("scroll", tryHandOver, { passive: true });
    return () => scrollEl?.removeEventListener("scroll", tryHandOver);
  }, [long, mod, handedOver, scrollElementRef]);

  const shown = typeof IntersectionObserver === "undefined" ? items.length : Math.min(wanted, items.length);
  const left = items.length - shown;
  const virtual = handedOver && mod !== null;

  useEffect(() => {
    const rest = restRef.current;
    if (!rest || left === 0 || virtual) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setWanted(shown + STEP);
      },
      { root: scrollElementRef.current, rootMargin: "1200px 0px" },
    );
    seen.observe(rest);
    return () => seen.disconnect();
  }, [left, shown, virtual, scrollElementRef]);

  if (virtual) return <mod.VirtualizedJobList {...props} />;

  return (
    <div ref={listRef} className={className}>
      {items.slice(0, shown).map((item, i) => (
        <div key={getKey(item, i)} data-index={i}>
          {renderItem(item, i)}
        </div>
      ))}
      {/* The room the other rows will take, so the page is as tall as it will be. */}
      {left > 0 && <div ref={restRef} aria-hidden style={{ height: left * estimateSize }} />}
    </div>
  );
}
