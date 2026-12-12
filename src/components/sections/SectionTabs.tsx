import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { hapticLight } from "@/lib/haptics";
import { BROWSE } from "./sectionsConfig";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

export interface SectionTabDef<T extends string> {
  value: T;
  label: string;
  /** The dictionary key of the shown word (Spanish option, 2026-10-29); `label` stays the English config name. */
  labelKey?: MsgKey;
  count?: number;
  /** A plain number beside the label, not a to-do (owner 11-05: Selling shows how many items are for sale). */
  quiet?: number;
  /** The to-do count draws as a small dot beside `quiet` instead of a second number (still counted by the chevrons). */
  countAsDot?: boolean;
  /** V-202: one plain line saying what the tab is, on the button as its title and aria-description (the name stays one word). */
  hint?: string;
}

/**
 * The section's tab, read from `?tab=`. EVERY SECTION OPENS ON BROWSE (owner,
 * 2026-10-19): no tab, or an unknown one, is Browse. Changing tab drops the
 * other tab's `?status=` filter so a stale filter never hides a list.
 */
export function useSectionTab<T extends string>(valid: readonly T[]) {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab = (raw && (valid as readonly string[]).includes(raw) ? raw : BROWSE) as T | typeof BROWSE;
  const setTab = useCallback(
    (next: string) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === BROWSE) p.delete("tab");
          else p.set("tab", next);
          p.delete("status");
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return [tab, setTab] as const;
}

/**
 * The section's tabs (Browse | Posted | Working ...). BROWSE IS ALWAYS LEFTMOST: it is not a prop, so no caller can
 * move it (guard: src/test/sectionDashboards.test.tsx).
 *
 * THIN UNDERLINE TABS (owner, 2026-10-22, the Explore header): the section chips above are the one filled control,
 * so these are words with a 2px olive underline under the selected one, not a second pill track. Still 44px tall
 * (the tap floor), the visual weight is what got smaller. Arrow keys move between tabs (automatic activation, the
 * panels are cheap to swap), one tab stop for the row (roving tabindex), as SegmentedControl did.
 */
/** From this many tabs (Browse included) a phone row sets its words by the screen's width (A3-6). */
export const DENSE_TAB_COUNT = 5;
/**
 * Deep audit 11-22 #16: Declutter's six tabs ran 71px past a 375 screen; "Free" was out of sight and, with the Buying
 * dot, "Wanted" read "Wante", with nothing to say the row scrolls. A row that can overflow (five tabs or more) fades its
 * right edge, as the status chips do (AUD31-4): the cut tab reads as "more to scroll". The end padding (>= the fade) lets
 * the last tab scroll clear of it, so nothing stays faded at the row's end, and a row that fits fades only empty space.
 * No chevron and no "N more" (owner 11-12). Guard: src/test/sectionTabsNeverCutAWord.test.tsx.
 */
const TABS_EDGE_FADE = "pr-10 [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)]";
/**
 * Both edges, once the row is scrolled off its start (screenshot check of #16, 11-22): with Free selected the row scrolls
 * to its end and Buying was cut hard to "ng" at the left. A row scrolled away from its start fades its left edge too, so
 * the cut tab there reads as "more this way" as well.
 */
const TABS_BOTH_FADE = "pr-10 [mask-image:linear-gradient(to_right,transparent,#000_40px,#000_calc(100%-40px),transparent)]";
/** The fade's width in TABS_EDGE_FADE (40px, the pr-10 that lets the last tab scroll clear of it). */
const TABS_FADE_PX = 40;
/**
 * From this many a phone row sets its words smaller still and closer (OWN-FREE, 2026-10-30): Declutter's sixth tab,
 * Free, was 357px of row in a 335px track at 375 with the five-tab sizes, so Browse showed "Fre" at the edge.
 */
export const DENSER_TAB_COUNT = 6;

export function SectionTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  end,
  browseCount,
  onlySelected = false,
  showHint = false,
}: {
  label: string;
  tabs: readonly SectionTabDef<T>[];
  value: T | typeof BROWSE;
  onChange: (v: string) => void;
  /** A control at the row's right end (Jobs settings' gear on a phone). */
  end?: ReactNode;
  /** How many results Browse lists, shown quietly beside its label (owner 2026-10-28: "move the 1 next to browse"). */
  browseCount?: number;
  /** A phone's open search takes the row: only the selected tab stays, whole, as Posted / Working's lit chip does (audit F20). */
  onlySelected?: boolean;
  /** FTUD-190: the selected tab's one-line `hint` shows under the row (a phone has no hover for its title). */
  showHint?: boolean;
}) {
  const { t: tr } = useLanguage();
  const options = [{ value: BROWSE as string, label: tr("tabs.browse") }, ...tabs.map((t) => ({ value: t.value as string, label: t.labelKey ? tr(t.labelKey) : t.label, count: t.count, quiet: t.quiet, countAsDot: t.countAsDot, hint: t.hint }))] as Array<{ value: string; label: string; count?: number; quiet?: number; countAsDot?: boolean; hint?: string }>;
  options[0].quiet = browseCount;
  const dense = options.length >= DENSE_TAB_COUNT;
  const denser = options.length >= DENSER_TAB_COUNT;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // OWNER 11-12 (iPhone screenshot, Declutter "3 more >"): no "N more" pill and no chevrons. A row that does not fit is
  // ONE sideways strip of every tab: swipeable, no visible scrollbar (no-scrollbar), every tab painted (a tab the edge
  // cuts shows it scrolls), keyboard reachable (arrow keys, Home, End; roving tabindex), and the selected tab is kept in
  // view on load, on a new tab and when a search opens or closes. Guard: sectionTabsOneScrollStrip.
  const listRef = useRef<HTMLDivElement>(null);
  const [offStart, setOffStart] = useState(false);
  const readOffStart = useCallback(() => setOffStart((listRef.current?.scrollLeft ?? 0) > 0), []);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const selected = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!selected) return;
    const box = list.getBoundingClientRect();
    const t = selected.getBoundingClientRect();
    // 16px of the next tab stays visible past the selected one, so the strip still reads as one that scrolls. #16: on a
    // row with the edge fade the selected tab stops short of the fade, never under it.
    const right = box.right - (dense && !onlySelected ? TABS_FADE_PX : 0);
    if (t.right > right) list.scrollLeft += t.right - right + 16;
    else if (t.left < box.left) list.scrollLeft -= box.left - t.left + 16;
    readOffStart();
  }, [options.length, value, onlySelected, dense, readOffStart]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const at = options.findIndex((o) => o.value === value);
    let next = -1;
    if (step) next = (at + step + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    if (options[next].value !== value) { hapticLight(); onChange(options[next].value); }
    refs.current[next]?.focus();
  };
  const selectedHint = showHint && !onlySelected ? options.find((o) => o.value === value)?.hint : undefined;
  const row = (
    <div data-testid="section-tabs" className="flex items-end gap-1 border-b border-border/60">
      {/* A row that also carries controls at its end (Jobs: search, filters, gear; owner 2026-10-28) packs its tabs
          8px apart below 420px, so "Browse Posted Working" and three 44px controls fit a 375 phone without the last
          tab scrolling out of sight (measured: 218px of tabs in a 191px track at 375 with 20px gaps). */}
      {/* FIVE OR MORE TABS ON A PHONE (A3-6, Declutter audit 3, 2026-10-28): Browse Buying Selling Deliver Wanted were
          362px of row in 280 / 335 / 350px at 320 / 375 / 390, so the last tab read "Wante" at the scroll edge. Below
          420px such a row sets its words by the screen's width (.section-tabs-dense in index.css: 12px at 320, 14px at
          390, never over 15px) 12px apart, and fits (measured 0 overflow at 320/375/390, ~/.lh-shots/b3-1028/a3-6). A
          row that still overflows (two to-do counts at 320) keeps scrolling, as before. */}
      {/* SIDEWAYS ONLY (owner bug 2026-10-30, iPhone Safari: "the tabs disappear when the page scrolls"). overflow-x:auto
          alone computes overflow-y to auto, and the selected tab's underline (::after, bottom -1px) made the row 45px
          of content in a 44px box, so the row was a VERTICAL scroller too: a vertical swipe on it moved its words
          (measured in WebKit: scrollTop 0 -> 1 on a wheel over the row) and on iOS rubber-banded them out of the clip,
          leaving the border and the icons beside it. overflow-y:hidden makes it a sideways-only scroller.
          Guard: e2e/sectionTabsStayPut.spec.ts (WebKit 375 + 1440). */}
      {/* M4 (iOS design audit 11-16): a row of five or six tabs keeps Jobs' 20px spacing (it was 6-12px, crammed);
          the dense words still size by the screen, and a row that does not fit is the one sideways strip (owner 11-12). */}
      <div ref={listRef} role="tablist" aria-label={label} onKeyDown={onKeyDown} onScroll={readOffStart} data-tabs-strip=""
        className={cn("flex min-w-0 items-end overflow-x-auto overflow-y-hidden no-scrollbar", onlySelected ? "flex-none" : "flex-1", end ? "gap-2 min-[420px]:gap-5" : "gap-5", dense && "section-tabs-dense", denser && "section-tabs-denser", dense && !onlySelected && (offStart ? TABS_BOTH_FADE : TABS_EDGE_FADE))}>
        {options.map((o, i) => {
          const active = o.value === value;
          if (onlySelected && !active) return null;
          // V-202: the to-do dot's count rides on the whole tab as its title too, so it reads without hovering an 8px dot.
          const toDo = o.countAsDot && o.count !== undefined && o.count > 0 ? tr("tabs.nToDo", { n: o.count }) : undefined;
          const title = [o.hint, toDo].filter(Boolean).join(" ") || undefined;
          return (
            <button
              key={o.value}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              data-section-tab={o.value}
              title={title}
              aria-description={o.hint}
              data-tab-count={o.count && o.count > 0 ? o.count : undefined}
              onClick={() => { if (!active) { hapticLight(); onChange(o.value); } }}
              className={cn(
                "section-tab relative inline-flex h-11 min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap font-sans text-ds-13 min-[420px]:text-ds-15 font-semibold",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--bark))] rounded-sm",
                active ? "text-foreground section-tab-selected" : "text-muted-foreground",
              )}
            >
              {o.value === BROWSE ? tr("tabs.browse") : o.label}
              {o.quiet !== undefined && o.value === BROWSE && (
                <span data-testid="browse-count" className="tabular-nums text-ds-13 font-medium text-muted-foreground">{o.quiet}</span>
              )}
              {o.quiet !== undefined && o.value !== BROWSE && o.quiet > 0 && (
                <span data-testid="tab-quiet-count" data-tab-quiet={o.value} className="tabular-nums text-ds-13 font-medium text-muted-foreground">{o.quiet}</span>
              )}
              {o.countAsDot && o.count !== undefined && o.count > 0 && (
                <>
                  {/* FTUD-191: the to-do count sits IN the dot, so a number beside the label never reads as the to-dos. */}
                  <span data-testid="tab-todo-dot" aria-hidden title={tr("tabs.nToDo", { n: o.count })} className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--burnt-sienna))] px-1 text-ds-11 font-bold leading-none tabular-nums text-white">{o.count}</span>
                  <span className="sr-only">{tr("tabs.nToDo", { n: o.count })}</span>
                </>
              )}
              {!o.countAsDot && o.count !== undefined && o.count > 0 && (
                <span className="segmented-count-attention tabular-nums text-ds-11 font-bold rounded-full px-1.5 min-w-[1.25rem] leading-5 text-center">{o.count}</span>
              )}
            </button>
          );
        })}
      </div>
      {end}
    </div>
  );
  if (!selectedHint) return row;
  return (
    <div>
      {row}
      <p className="pt-1.5 text-ds-13 text-muted-foreground" data-tab-hint="">{selectedHint}</p>
    </div>
  );
}
