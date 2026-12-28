import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useAgeGate } from "@/hooks/useAgeGate";
import { hapticMedium } from "@/lib/haptics";
import { sectionByKey, type SectionAdd, type SectionKey } from "@/components/sections/sectionsConfig";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import { setCreateSheetOpen, useCreateSheetOpen } from "@/components/mobileNav/createSheetStore";
import { useSectionCreateFabHidden } from "./createFabHidden";

/**
 * THE SECTION'S CREATE PILL (owner 11-08, the Vinted header): the top bar's green "+" became this floating pill,
 * bottom-right, 16px above the bottom bar on the shared clearance (`bottom-safe-nav`: the home-indicator inset + the
 * dock + 1rem), so it never covers the dock. "+ Sell" on Declutter, "+ Post a job" on Jobs (behind the same age gate
 * as every Post a job), the section's own create elsewhere; it goes where the bar's "+" went (sectionsConfig `add`).
 * Portaled to document.body: a fixed element inside the page is not viewport-relative (CLAUDE.md, fixed containing
 * block). SectionScreen's `fab` adds room under the last row so the pill never sits on the last row at rest.
 * Phone only: the desktop website keeps the bar's soft "+ Post a job" (etc.). Guard: src/test/declutterHeaderVinted.test.tsx.
 */
/**
 * F150 (owner UI audit 11-09: the floating "+ Create" / "+ Sell" / "+ Post a job" sat on card text; "Bottom padding =
 * dock + floating button height"). While a pill is on screen, <html> wears `has-section-fab`, which sets
 * --section-fab-clearance (index.css: the pill's 48px + its 16px gap over the dock). A list that scrolls under the pill
 * adds it to its own dock clearance, so its last row ends above the pill. SectionScreen's `pb-20` already does this.
 */
let fabsShown = 0;
function useFabClearance(on: boolean) {
  useEffect(() => {
    if (!on || typeof document === "undefined") return;
    fabsShown += 1;
    document.documentElement.classList.add("has-section-fab");
    return () => {
      fabsShown -= 1;
      if (fabsShown === 0) document.documentElement.classList.remove("has-section-fab");
    };
  }, [on]);
}

/**
 * F262 (audit 11-10): bottom room clears only the LAST row; mid-list the pill sat on a card's progress bar, its
 * "Manage job" row and Browse's town and time. While the member scrolls DOWN the pill folds to its round "+" (the
 * TaskRabbit / Gmail pattern; its name stays on aria-label), and scrolling back up (or reaching the top) opens it
 * again. The app scrolls inside its own panels, not the window, so this listens to every scroll in capture phase
 * and reads the scrolled element's own position.
 */
/**
 * Phone audit 11-25 #1: the open pill still sat on the END of a list ("That's every open job…" on Jobs, Home's last
 * card) whenever the list's end was on screen, at rest too, since nothing was scrolling. Within END_FOLD_PX of the
 * scroll's end, the pill is the round "+" as well, so the end card reads whole. Measured 11-25 at 375 (webkit, local build):
 * Declutter Browse at rest with its end card on screen had 299px left to scroll (the dock's room, the pill's room and
 * the end block's own margin), so 320.
 */
export const END_FOLD_PX = 320;
/** How far the element scrolls before its end: scrollHeight - scrollTop - clientHeight (0 for one that cannot scroll). */
function scrollLeft(el: Pick<Element, "scrollHeight" | "scrollTop" | "clientHeight">): number {
  return Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight);
}
/** The list's end is on screen (a laid-out panel only: one with no height, as before layout, is not "at its end"). */
export function endNear(el: Pick<Element, "scrollHeight" | "scrollTop" | "clientHeight">): boolean {
  return el.clientHeight > 0 && scrollLeft(el) <= END_FOLD_PX;
}
/**
 * HSU-04 (audit 12-27): a message or a sheet over the button is not the page. The button measured against the message, moved
 * out from behind it, then measured against the page and moved back, about five times a second while Home loaded.
 */
const NOT_THE_PAGE = "[data-sonner-toaster], [data-sonner-toast], [role='dialog']";
/** The panel that scrolls under the pill: the nearest scrolling ancestor of what is drawn at the pill's spot. */
function scrollerUnderPill(pill: Element | null): Element | null {
  if (!pill || typeof document.elementsFromPoint !== "function") return null;
  const r = pill.getBoundingClientRect();
  const under = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((e) => e !== pill && !pill.contains(e) && !e.closest(NOT_THE_PAGE));
  for (let e: Element | null = under ?? null; e; e = e.parentElement) {
    const oy = getComputedStyle(e).overflowY;
    if ((oy === "auto" || oy === "scroll") && e.scrollHeight > e.clientHeight + 1) return e;
  }
  return document.scrollingElement;
}

/**
 * Walk 3 (12-1) DB3-7: at rest the round "+" on Declutter Browse and Free still sat on a right-column card's save heart
 * (measured 12-1, local build, 375: the heart's centre at y=667 on Browse and y=687 on Free answered with this button),
 * so a tap meant to save an item opened Sell. Hiding on the way down (11-27 #6) covers a moving list only. Once the list
 * rests (first paint, and REST_SETTLE_MS after the last scroll), a button resting on a heart moves up until it is
 * HEART_GAP_PX above that heart; with no heart under it, it stays where it was. One fixed offset cannot do this: where
 * the hearts land depends on the phone's height and on what is above the grid.
 */
export const HEART_GAP_PX = 8;
/**
 * FTU-1725 (fix queue 12-03): at 375 the resting "+ Create" sat on Home's "For sale near you · See all" link. A section
 * link marked data-fab-clear is cleared the same way as a save heart.
 */
export const FAB_CLEAR_SELECTOR = "[data-card-heart], [data-fab-clear]";
/** After the last scroll: the button's own 200ms fade and slide is over by then, so its measured box is where it rests. */
const REST_SETTLE_MS = 280;
/** A page's rows, chips and counts land over its first second, each a new answer: the button waits them out and moves once. */
const FIRST_ROWS_MS = 1000;
/** Rows and photos arrive in bursts: the button looks once they pause, not at each one. */
const GREW_SETTLE_MS = 200;
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
/** How far (px) the resting button moves up so no heart is under it or within HEART_GAP_PX of it; 0 when none is. */
export function liftOverHearts(pill: Box, hearts: Box[]): number {
  let lift = 0;
  for (const h of hearts) {
    if (h.right <= h.left || h.right <= pill.left || h.left >= pill.right) continue;
    if (h.bottom + HEART_GAP_PX <= pill.top || h.top - HEART_GAP_PX >= pill.bottom) continue;
    lift = Math.max(lift, pill.bottom - h.top + HEART_GAP_PX);
  }
  return Math.round(lift);
}

/**
 * Polish audit 11-27 #6: folding was not enough. The round "+" on Declutter Browse sat on the right card's save heart
 * while the grid scrolled, so a heart tap opened Sell, and on Jobs Posted the folded "+" still covered "Report no-show".
 * While the list scrolls DOWN the button now hides (faded, moved down, not tappable); scrolling up or reaching the top
 * brings it back. Near the list's end it stays the round "+" (phone audit 11-25 #1).
 */
function useFoldsWhileScrollingDown(on: boolean, pill: () => Element | null): { folded: boolean; away: boolean; lift: number } {
  const [folded, setFolded] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const [lift, setLift] = useState(0);
  const [tight, setTight] = useState(false); // no gap here fits the wide button (D-051)
  useEffect(() => {
    if (!on || typeof document === "undefined") return;
    const last = new WeakMap<EventTarget, number>();
    let lifted = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let grew: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const opened = performance.now();
    let scrolled = false;
    let unwatch: (() => void) | undefined;
    let watched: Element | null = null;
    // undefined: on its way. null: it could not load (offline), so the button only clears the hearts.
    let words: typeof import("./fabClearsText") | null | undefined;
    // UI-02 (audit 12-25): ONE step from where the button is to where it rests. It used to go back to its bottom spot to
    // clear the hearts (Walk 3 DB3-7) and rise again 120 ms later to clear the words (D-051), so it jumped up and down by
    // itself while a list loaded and after every scroll. Both are worked out here, and it moves only when the answer changed.
    const place = () => {
      const el = pill();
      if (!el || gone || el.hasAttribute("data-away")) return; // hidden on the way down: placed as it comes back
      const root = scrollerUnderPill(el);
      if (root && words === undefined) return; // asked again the moment it is here
      if (root && !scrolled && performance.now() - opened < FIRST_ROWS_MS) return; // the later looks place it
      const r = el.getBoundingClientRect();
      const rest = { left: r.left, right: r.right, top: r.top + lifted, bottom: r.bottom + lifted };
      let next: number;
      if (root && words) {
        // The loading list is swapped for the real one, so the watch follows whichever list is under the button now.
        if (watched !== root) {
          unwatch?.();
          watched = root;
          unwatch = words.watchSize(root, () => { clearTimeout(grew); grew = setTimeout(look, GREW_SETTLE_MS); });
        }
        // At the list's end it is about to go round, so it is placed as the round button it will be.
        if (endNear(root)) rest.left = Math.max(rest.left, rest.right - (rest.bottom - rest.top));
        const spot = words.restingSpot(rest, words.blocksIn(root, FAB_CLEAR_SELECTOR), lifted);
        next = spot.lift;
        if (spot.round) setTight(true);
      } else {
        next = liftOverHearts(rest, Array.from(document.querySelectorAll(FAB_CLEAR_SELECTOR), (h) => h.getBoundingClientRect()));
      }
      if (next === lifted) return;
      lifted = next;
      setLift(next);
    };
    const onScroll = (e: Event) => {
      const el = e.target === document ? document.scrollingElement : (e.target as Element | null);
      if (!el || typeof (el as Element).scrollTop !== "number") return;
      const top = (el as Element).scrollTop;
      const before = last.get(el) ?? 0;
      last.set(el, top);
      setAtEnd(endNear(el as Element));
      if (top <= 8) setFolded(false);
      else if (top - before > 4) setFolded(true);
      else if (before - top > 4) setFolded(false);
      scrolled = true;
      clearTimeout(settle);
      settle = setTimeout(() => { settle = undefined; place(); }, REST_SETTLE_MS);
    };
    // At rest (nothing scrolled yet): look again as the list arrives and settles.
    const look = () => {
      const el = scrollerUnderPill(pill());
      if (el) setAtEnd(endNear(el));
      if (settle === undefined) place(); // a scroll still settling places it itself
    };
    void import("./fabClearsText").catch(() => {
      // Offline: the button still clears the hearts.
      return null;
    }).then((m) => { words = m; if (!gone) look(); });
    const timers = [0, 400, 1200, 2500].map((ms) => setTimeout(look, ms));
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", look);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", look);
      timers.forEach(clearTimeout);
      clearTimeout(settle);
      clearTimeout(grew);
      unwatch?.();
      gone = true;
      // Hidden and shown again (Declutter's map, an empty search, bulk actions) the button starts over, as this effect
      // does: a lift kept from before was taken for its resting spot, and one hidden by a scroll stayed hidden over a
      // new list too short to scroll back up.
      setLift(0);
      setFolded(false);
    };
  }, [on, pill]);
  return { folded: folded || atEnd || tight, away: folded, lift };
}

/**
 * `add`: this member's own action when it is not the section's usual one (Shops: a member who already has a shop is
 * offered "+ Add an item", not "+ Open a shop"; ShopsHomeView). Guard: src/test/shopOwnerAddNotOpenShop.test.tsx.
 */
const findPill = () => (typeof document === "undefined" ? null : document.querySelector("[data-testid='section-create-fab']"));

/**
 * `round` (lead 11-25, phone audit #1): the pill is the round "+" from the start (Declutter Browse, whose two-column
 * photo grid it sat on at rest); its name stays on aria-label.
 */
/** Phone polish C (11-25, lead): the always-round + on Declutter Browse sits 6px from the edge, not 16px. At rest on a
 * 375 phone the 16px spot covered the end of the right card's "$40.60 incl. fee" line (measured: text x232-319, + x311-359);
 * at 6px the + starts at x321. Guard: src/test/phonePolishC1125.test.tsx. */
const FAB_ROUND_RIGHT = "right-1.5";

export function SectionCreateFab({ section, text: given, add: own, round = false }: { section?: SectionKey; text?: string; add?: SectionAdd; round?: boolean }) {
  const { t: tr } = useLanguage();
  const text = own?.cta ?? own?.label ?? given ?? tr("nav.create");
  const navigate = useNavigate();
  const desktop = useIsWebDesktop();
  const gate = useAgeGate();
  const sheetOpen = useCreateSheetOpen();
  // An empty state showing its own create button hides the pill, so the action is never on screen twice (createFabHidden).
  const hidden = useSectionCreateFabHidden();
  // No section (Dashboard): the pill opens the Create sheet ("What are we doing?"), as the bar's "+" did there.
  const add = own ?? (section ? sectionByKey(section).add : null);
  const shown = !desktop && !hidden && !(section && !add);
  useFabClearance(shown);
  const scroll = useFoldsWhileScrollingDown(shown, findPill);
  const folded = scroll.folded || round;
  const away = scroll.away;
  if (!shown || typeof document === "undefined") return null;
  const isPost = add?.path === "/post-job";
  const go = () => { hapticMedium(); if (add) navigate(add.path); else setCreateSheetOpen((o) => !o); };
  return createPortal(
    <Button
      type="button"
      variant="primary"
      size="md"
      data-testid="section-create-fab"
      data-folded={folded ? "" : undefined}
      data-away={away ? "" : undefined}
      aria-hidden={away ? true : undefined}
      tabIndex={away ? -1 : undefined}
      data-create-section={section ?? "sheet"}
      aria-label={add ? add.label : text}
      {...(add ? {} : { "aria-haspopup": "dialog" as const, "aria-expanded": sheetOpen })}
      onClick={isPost ? gate.gate("post", go) : go}
      {...(isPost ? gate.gatedProps("post") : {})}
      className={`fixed bottom-safe-nav ${round ? FAB_ROUND_RIGHT : "right-4"} z-40 rounded-full font-semibold shadow-lg [&>svg]:h-5 [&>svg]:w-5 ${round ? "w-12 flex-col gap-0 px-0 leading-none [&>svg]:!h-4 [&>svg]:!w-4" : folded ? "w-12 px-0" : "gap-1.5 pl-4 pr-5"} transition-[opacity,transform] duration-200 ${away ? "pointer-events-none translate-y-4 opacity-0" : ""}`}
      data-lifted={scroll.lift > 0 ? "" : undefined}
      style={{ marginRight: "var(--safe-area-right, 0px)", marginBottom: scroll.lift > 0 ? scroll.lift : undefined }}
    >
      <Plus aria-hidden />
      {/* FTU-1061 (fix queue 12-03): the always-round button says its word under the "+" ("+ Sell"), at the same size and spot. */}
      {round ? <span aria-hidden className="text-center text-ds-11 font-semibold leading-none" data-fab-word="">{text}</span> : !folded && text}
    </Button>,
    document.body,
  );
}
