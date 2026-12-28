/**
 * F262 (audit 11-10): the floating "+ Post a job" pill sat on card content mid-list (a Working card's progress bar
 * and "Manage job" row, Posted's "More options", Browse's town and time). Bottom room (F150) clears only the last
 * row. Now the pill folds to its round "+" while the member scrolls down a panel, and opens again on the way up or
 * back at the top; its name stays on aria-label, and it still goes to the same place.
 *
 * @mutate src/components/sections/SectionCreateFab.tsx |       else if (top - before > 4) setFolded(true); |       else if (top - before > 4) setFolded(false);
 * @mutate src/components/sections/SectionCreateFab.tsx |  : !folded && text} |  : text}
 * @mutate src/components/sections/SectionCreateFab.tsx |   return { folded: folded \|\| atEnd \|\| tight, away: folded, lift }; |   return { folded: folded \|\| tight, away: folded, lift };
 * @mutate src/components/sections/SectionCreateFab.tsx |   const folded = scroll.folded \|\| round; |   const folded = scroll.folded;
 *
 * Polish audit 11-27 #6: folding was not enough (the round "+" on Declutter sat on a card's save heart while the grid
 * scrolled). Scrolling DOWN now also hides it: faded, moved down, aria-hidden, untappable; up or the top brings it back.
 * @mutate src/components/sections/SectionCreateFab.tsx |   return { folded: folded \|\| atEnd \|\| tight, away: folded, lift }; |   return { folded: folded \|\| atEnd \|\| tight, away: false, lift };
 * @mutate src/components/sections/SectionCreateFab.tsx | ${away ? "pointer-events-none translate-y-4 opacity-0" : ""} | ${away ? "translate-y-4" : ""}
 * @mutate src/components/declutter/DeclutterHomeView.tsx | \|\| view === "buying" \|\| view === "selling"; | \|\| view === "buying";
 * @mutate src/components/sections/SectionCreateFab.tsx |   return el.clientHeight > 0 && scrollLeft(el) <= END_FOLD_PX; |   return false;
 *
 * Walk 3 (12-1) DB3-7: at rest the round "+" still sat on a right-column card's save heart on Declutter Browse and Free
 * (a tap meant to save opened Sell). A button resting on a heart moves up clear of it once the list rests.
 * @mutate src/components/sections/SectionCreateFab.tsx |     lift = Math.max(lift, pill.bottom - h.top + HEART_GAP_PX); |     lift = Math.max(lift, 0);
 * @mutate src/components/sections/SectionCreateFab.tsx |       if (el) setAtEnd(endNear(el));\n      if (settle === undefined) place(); |       if (el) setAtEnd(endNear(el));
 * @mutate src/components/sections/SectionCreateFab.tsx | marginBottom: scroll.lift > 0 ? scroll.lift : undefined }} | marginBottom: undefined }}
 * @mutate src/components/sections/SectionCreateFab.tsx |       settle = setTimeout(() => { settle = undefined; place(); }, REST_SETTLE_MS); |       settle = undefined;
 *
 * Phone audit 11-25 #1: the open pill sat on the END of a list ("That's every open job…") whenever the list's end was
 * on screen. Within END_FOLD_PX of the scroll's end the pill is the round "+" too, whichever way the member scrolls.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticLight: () => {} }));

import { END_FOLD_PX, HEART_GAP_PX, SectionCreateFab, endNear, liftOverHearts } from "@/components/sections/SectionCreateFab";

describe("walk 3 DB3-7: the resting + never sits on a card's save heart", () => {
  // Measured 12-1 at 375 (local build): the + rests at x321-369, y652-700; the covered heart's centre was at y=667.
  const PILL = { left: 321, right: 369, top: 652, bottom: 700 };
  const box = (b: { left: number; right: number; top: number; bottom: number }) => ({ ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b }) as DOMRect;
  function stubRects(hearts: () => { left: number; right: number; top: number; bottom: number }) {
    return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-card-heart")) return box(hearts());
      if (this.getAttribute("data-testid") === "section-create-fab") {
        // A fixed, bottom-anchored button moves up by its bottom margin.
        const up = parseFloat((this as HTMLElement).style.marginBottom || "0");
        return box({ ...PILL, top: PILL.top - up, bottom: PILL.bottom - up });
      }
      return box({ left: 0, right: 0, top: 0, bottom: 0 });
    });
  }
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("liftOverHearts: up to a gap above a heart under it; 0 for hearts beside, above or below it", () => {
    expect(liftOverHearts(PILL, [{ left: 323, right: 367, top: 645, bottom: 689 }])).toBe(700 - 645 + HEART_GAP_PX);
    // The left column's heart, one a row up and one a row down: nothing to clear.
    expect(liftOverHearts(PILL, [{ left: 138, right: 182, top: 645, bottom: 689 }])).toBe(0);
    expect(liftOverHearts(PILL, [{ left: 323, right: 367, top: 380, bottom: 424 }, { left: 323, right: 367, top: 760, bottom: 804 }])).toBe(0);
    // Within the gap counts as under it; a heart with no size (not laid out) does not.
    expect(liftOverHearts(PILL, [{ left: 323, right: 367, top: 704, bottom: 748 }])).toBe(700 - 704 + HEART_GAP_PX);
    expect(liftOverHearts(PILL, [{ left: 0, right: 0, top: 0, bottom: 0 }])).toBe(0);
  });

  it("at rest on a heart it moves up clear of it, stays put on a second look, and comes back down when the heart has gone", () => {
    vi.useFakeTimers();
    let heart = { left: 323, right: 367, top: 645, bottom: 689 };
    stubRects(() => heart);
    render(
      <MemoryRouter>
        <div data-testid="panel" style={{ overflow: "auto", height: 200 }}><div style={{ height: 2000 }}><button data-card-heart="" aria-label="Save Yoga mat" /></div></div>
        <SectionCreateFab section="declutter" text="Sell" round />
      </MemoryRouter>,
    );
    const fab = () => screen.getByTestId("section-create-fab");
    act(() => { vi.advanceTimersByTime(10); });
    expect(fab().style.marginBottom).toBe(`${700 - 645 + HEART_GAP_PX}px`);
    expect(fab().hasAttribute("data-lifted")).toBe(true);
    // The later looks (400 ms, 1.2 s, 2.5 s) measure the lifted button and must not lift it twice.
    act(() => { vi.advanceTimersByTime(3000); });
    expect(fab().style.marginBottom).toBe(`${700 - 645 + HEART_GAP_PX}px`);

    // The list scrolls up a little and rests with the heart well below the button's row: back to its own spot.
    heart = { left: 323, right: 367, top: 760, bottom: 804 };
    const panel = screen.getByTestId("panel");
    scrollTo(panel, 300);
    scrollTo(panel, 280);
    act(() => { vi.advanceTimersByTime(400); });
    expect(fab().style.marginBottom).toBe("");
    expect(fab().hasAttribute("data-lifted")).toBe(false);

    // And a heart arriving under it after a scroll lifts it again.
    heart = { left: 323, right: 367, top: 660, bottom: 704 };
    scrollTo(panel, 260);
    act(() => { vi.advanceTimersByTime(400); });
    expect(fab().style.marginBottom).toBe(`${700 - 660 + HEART_GAP_PX}px`);
  });
});

afterEach(cleanup);

function scrollTo(el: HTMLElement, top: number) {
  act(() => {
    el.scrollTop = top;
    fireEvent.scroll(el);
  });
}

describe("the create pill folds while scrolling down (F262)", () => {
  it("opens at rest, folds on the way down, opens on the way up and at the top", () => {
    render(
      <MemoryRouter>
        <div data-testid="panel" style={{ overflow: "auto", height: 200 }}><div style={{ height: 2000 }} /></div>
        <SectionCreateFab section="jobs" text="Post a job" />
      </MemoryRouter>,
    );
    const panel = screen.getByTestId("panel");
    const fab = () => screen.getByTestId("section-create-fab");
    expect(fab().textContent).toContain("Post a job");
    expect(fab().hasAttribute("data-folded")).toBe(false);

    scrollTo(panel, 300);
    expect(fab().hasAttribute("data-folded")).toBe(true);
    expect(fab().textContent).not.toContain("Post a job");
    // Still named for screen readers while folded.
    expect(fab().getAttribute("aria-label")).toBe("Post a job");

    scrollTo(panel, 200);
    expect(fab().hasAttribute("data-folded")).toBe(false);
    expect(fab().textContent).toContain("Post a job");

    scrollTo(panel, 600);
    expect(fab().hasAttribute("data-folded")).toBe(true);
    scrollTo(panel, 0);
    expect(fab().hasAttribute("data-folded")).toBe(false);
  });
});

describe("the create pill hides while scrolling down (polish audit 11-27 #6)", () => {
  it("is away (untappable, hidden) on the way down, back on the way up and at the top, round Declutter + too", () => {
    for (const round of [false, true]) {
      render(
        <MemoryRouter>
          <div data-testid="panel" style={{ overflow: "auto", height: 200 }}><div style={{ height: 2000 }} /></div>
          <SectionCreateFab section="declutter" text="Sell" round={round} />
        </MemoryRouter>,
      );
      const panel = screen.getByTestId("panel");
      const fab = () => screen.getByTestId("section-create-fab");
      expect(fab().hasAttribute("data-away"), String(round)).toBe(false);
      scrollTo(panel, 300);
      expect(fab().hasAttribute("data-away"), String(round)).toBe(true);
      expect(fab().className).toMatch(/(^|\s)pointer-events-none(\s|$)/);
      expect(fab().className).toMatch(/(^|\s)opacity-0(\s|$)/);
      expect(fab().getAttribute("aria-hidden")).toBe("true");
      expect(fab().getAttribute("tabindex")).toBe("-1");
      scrollTo(panel, 200);
      expect(fab().hasAttribute("data-away")).toBe(false);
      expect(fab().className).not.toMatch(/(^|\s)pointer-events-none(\s|$)/);
      scrollTo(panel, 600);
      scrollTo(panel, 0);
      expect(fab().hasAttribute("data-away")).toBe(false);
      cleanup();
    }
  });
});

function panelWithGeometry(el: HTMLElement, scrollHeight: number, clientHeight: number) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => clientHeight });
}

describe("the create pill folds at the end of the list (phone audit 11-25 #1)", () => {
  it("endNear: within END_FOLD_PX of the end of a laid-out panel; never for an unlaid one", () => {
    expect(END_FOLD_PX).toBeGreaterThan(100);
    expect(endNear({ scrollHeight: 2000, scrollTop: 0, clientHeight: 800 })).toBe(false);
    expect(endNear({ scrollHeight: 2000, scrollTop: 1100, clientHeight: 800 })).toBe(true);
    expect(endNear({ scrollHeight: 900, scrollTop: 0, clientHeight: 800 })).toBe(true); // a short list: its end is on screen
    expect(endNear({ scrollHeight: 0, scrollTop: 0, clientHeight: 0 })).toBe(false);
  });

  it("scrolling UP near the end keeps the round +; scrolling back up the list opens it again", () => {
    render(
      <MemoryRouter>
        <div data-testid="panel" style={{ overflow: "auto", height: 800 }}><div style={{ height: 2000 }} /></div>
        <SectionCreateFab section="jobs" text="Post a job" />
      </MemoryRouter>,
    );
    const panel = screen.getByTestId("panel");
    panelWithGeometry(panel, 2000, 800);
    const fab = () => screen.getByTestId("section-create-fab");
    scrollTo(panel, 1200); // the very end, on the way down
    expect(fab().hasAttribute("data-folded")).toBe(true);
    scrollTo(panel, 1100); // up a little: the end card is still on screen, so the pill stays round
    expect(fab().hasAttribute("data-folded")).toBe(true);
    expect(fab().textContent).not.toContain("Post a job");
    scrollTo(panel, 500); // well up the list, on the way up: open again (F262)
    expect(fab().hasAttribute("data-folded")).toBe(false);
  });
});

describe("lead 11-25 (phone audit #1): Declutter Browse's pill is round from the start; none on Selling", () => {
  it("round: the + at rest with only its small word under it (FTU-1061), still named", () => {
    render(
      <MemoryRouter>
        <SectionCreateFab section="declutter" text="Sell" round />
      </MemoryRouter>,
    );
    const fab = screen.getByTestId("section-create-fab");
    expect(fab.hasAttribute("data-folded")).toBe(true);
    // FTU-1061 (fix queue 12-03): the round button wears its word under the + and nothing else.
    expect(fab.textContent).toBe(fab.querySelector("[data-fab-word]")?.textContent);
    expect(fab.getAttribute("aria-label")).toBeTruthy();
  });

  it("Declutter's home view: no pill on Selling, round on Browse and Free (FTU-1787)", () => {
    const src = blankComments(readFileSync("src/components/declutter/DeclutterHomeView.tsx", "utf8"));
    expect(src).toContain('const ownMainButton = view === "wanted" || view === "deliver" || view === "buying" || view === "selling";');
    // Q3-37 DEC-391: Browse still reads Sell on a round pill; Free swaps in "Give something away" to the free sell path.
    expect(src).toContain('<SectionCreateFab section="declutter" text={view === "free" ? undefined : t("decl.hv.sell")} add={view === "free" ? { label: t("decl.fv.giveAwayLabel"), cta: t("decl.fv.giveAwayFab"), path: SELL_FREE_PATH } : undefined} round={view === "browse" || view === "free"} />');
  });
});
