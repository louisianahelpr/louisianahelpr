/**
 * BROWSE MOUNTS ITS CARDS A PAGE AT A TIME (owner 12-12, on her iPhone: "when scrolling through declutter items it's
 * not a smooth scroll"). Measured 2026-12-12: prod had 400 live listings (SELECT count(*) FROM declutter_items WHERE
 * status = 'live'); fetchLiveItems reads up to 500, and the grid mounted every one of them at once, so opening the tab
 * built ~400 cards (a link, a photo, an icon, a heart button, an IntersectionObserver and a store listener each), and
 * every later re-render of Browse (save counts, the watch list, ships and bundles arriving just after the first paint,
 * each heart tap) re-rendered all ~400 while the member was scrolling. Thumbnails were not the cause: the card already
 * asks for the 340/480 px WebP square (13-24 KB, curl the same day, against 359-447 KB originals).
 *
 * Now the grid mounts GRID_PAGE cards, and the next GRID_PAGE once its end comes within GROW_AHEAD_PX of the bottom of
 * the list's scroller (further than useLoadPhotoAhead's LOAD_AHEAD_PX, so the next cards' photos still start early).
 * How many were shown is kept per Browse address for the visit, so Back from an item page finds the card it left from
 * (ScrollToTop restores the offset into a grid that is as long as before). With no IntersectionObserver every card
 * shows, as before. The Free tab's near and farther grids use it too (12-12). Guard:
 * src/test/declutterGridGrowsByPage1212.test.tsx.
 *
 * V-200 (visual audit 12-3): the list grows on its own only to AUTO_GROW_TO cards; past that a "Show more" button adds
 * each page, so what sits under the list (the end card, the footer) can be reached.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

/** Cards mounted at first, and added each time the end comes near: about six screens of two-column cards at 375. */
export const GRID_PAGE = 24;
/** V-200: past this many cards the member asks for more with a button. */
export const AUTO_GROW_TO = GRID_PAGE * 2;
/** How far below what the list shows the grid's end may be before the next page mounts. */
export const GROW_AHEAD_PX = 2000;

/** Cards shown per Browse address during this visit (Back restores the scroll into a grid as long as before). */
const shownByAddress = new Map<string, number>();

/** Tests only. */
export function resetGrowingGridMemory() {
  shownByAddress.clear();
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if (y === "auto" || y === "scroll") return p;
  }
  return null;
}

export function DeclutterGrowingGrid<T>({ rows, rowKey, renderRow, className, memoryKey = "", testId, above = 0, whenAll }: {
  rows: T[];
  rowKey: (row: T) => string;
  renderRow: (row: T, index: number) => ReactNode;
  className: string;
  /** Two grids on one address (Free's near + farther) each remember their own count. */
  memoryKey?: string;
  testId?: string;
  /** Items already drawn above this grid (New this week, Because you looked), so "Showing 48 of 269" matches the count on top. */
  above?: number;
  /**
   * NEW-07 (audit 12-25): drawn under the grid once every row is shown (Browse's end card), never while "Show more" has
   * more: "That's everything for now" stood under 48 of 269 items.
   */
  whenAll?: ReactNode;
}) {
  const { t } = useLanguage();
  const { pathname, search } = useLocation();
  const address = `${pathname}${search}#${memoryKey}`;
  const [shown, setShown] = useState(() => Math.max(GRID_PAGE, shownByAddress.get(address) ?? 0));
  const end = useRef<HTMLLIElement>(null);
  const more = rows.length > shown;
  const growsAlone = more && shown < AUTO_GROW_TO;
  const grow = useCallback(() => {
    setShown((n) => {
      const next = n + GRID_PAGE;
      shownByAddress.set(address, next);
      return next;
    });
  }, [address]);
  useEffect(() => {
    const el = end.current;
    if (!growsAlone || !el) return;
    if (typeof IntersectionObserver === "undefined") {
      setShown(rows.length);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) grow();
      },
      { root: scrollParent(el), rootMargin: `0px 0px ${GROW_AHEAD_PX}px 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
    // `shown` re-arms the observer after each page, so an end still in reach grows again.
  }, [growsAlone, shown, rows.length, grow]);
  return (
    <>
    <ul className={className} data-testid={testId} data-growing-grid="" data-grid-shown={Math.min(shown, rows.length)}>
      {rows.slice(0, shown).map((row, index) => (
        <li key={rowKey(row)} className="min-w-0">{renderRow(row, index)}</li>
      ))}
      {growsAlone && <li ref={end} aria-hidden data-grid-end="" className="col-span-full h-px" />}
      {more && !growsAlone && (
        <li className="col-span-full flex flex-col items-center gap-1 pt-2">
          <Button type="button" variant="outline" data-grid-show-more="" onClick={grow}>{t("decl.showMore")}</Button>
          <span className="text-ds-13 text-muted-foreground tabular-nums" data-grid-count="">{t("decl.showingOf", { shown: shown + above, total: rows.length + above })}</span>
        </li>
      )}
    </ul>
    {!more && whenAll}
    </>
  );
}
