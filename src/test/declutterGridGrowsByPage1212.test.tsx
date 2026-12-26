/**
 * DECLUTTER BROWSE MOUNTS ITS CARDS A PAGE AT A TIME (owner 12-12 on her iPhone: "when scrolling through declutter
 * items it's not a smooth scroll"). Prod had 400 live listings that day and the grid mounted all of them at once, so
 * every Browse re-render (save counts, watch list, ships, bundles, each heart tap) re-rendered ~400 cards mid-scroll.
 *
 * (a) a long list (ROWS) mounts GRID_PAGE cards, plus one end marker;
 * (b) the end marker coming within GROW_AHEAD_PX of the list's scroller mounts the next GRID_PAGE, up to AUTO_GROW_TO;
 *     then a "Show more" button adds each page, so the footer can be reached (V-200);
 * (c) Back to the same Browse address mounts as many as were shown (the restored scroll lands on the same card);
 * (d) with no IntersectionObserver every row shows (never a list cut short);
 * (e) Browse's grid goes through DeclutterGrowingGrid, never a bare map over every row;
 * (f) the Free tab's near and farther grids go through it too, each remembering its own count.
 *
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |       {rows.slice(0, shown).map((row, index) => ( |       {rows.map((row, index) => (
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |       const next = n + GRID_PAGE; |       const next = n;
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |       shownByAddress.set(address, next); |       shownByAddress.delete(address);
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |   const growsAlone = more && shown < AUTO_GROW_TO; |   const growsAlone = more;
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |       setShown(rows.length); |       setShown(GRID_PAGE);
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |       { root: scrollParent(el), rootMargin: `0px 0px ${GROW_AHEAD_PX}px 0px` }, |       { root: null },
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |           <DeclutterGrowingGrid className={fullGrid ? DECLUTTER_GRID_FULL : besideMap ? DECLUTTER_GRID_MAP : DECLUTTER_GRID} rows={gridRows} rowKey={(r) => r.item.id} |           <DeclutterGrowingGrid className={fullGrid ? DECLUTTER_GRID_FULL : besideMap ? DECLUTTER_GRID_MAP : DECLUTTER_GRID} rows={gridRows.slice(0, 0)} rowKey={(r) => r.item.id}
 * @mutate src/components/declutter/DeclutterFreeView.tsx |       {near.length > 0 && <DeclutterGrowingGrid className={DECLUTTER_GRID} testId="declutter-free-list" memoryKey="free-near" rows={near} | {near.length > 0 && <DeclutterGrowingGrid className={DECLUTTER_GRID} testId="declutter-free-list" memoryKey="free-near" rows={near.slice(0, 0)}
 * @mutate src/components/declutter/DeclutterFreeView.tsx | memoryKey="free-far" | memoryKey="free-near"
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |   const address = `${pathname}${search}#${memoryKey}`; |   const address = `${pathname}${search}`;
 * @mutate src/components/declutter/DeclutterGrowingGrid.tsx |     {!more && whenAll} |     {whenAll}
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, act, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { AUTO_GROW_TO, DeclutterGrowingGrid, GRID_PAGE, GROW_AHEAD_PX, resetGrowingGridMemory } from "@/components/declutter/DeclutterGrowingGrid";

const ROOT = resolve(__dirname, "../..");
const ROWS = Array.from({ length: 400 }, (_, n) => ({ id: `i${n}` }));

const observers: { cb: IntersectionObserverCallback; opts?: IntersectionObserverInit; target?: Element; live: boolean }[] = [];
class FakeIO {
  private me: (typeof observers)[number];
  constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
    this.me = { cb, opts, live: true };
    observers.push(this.me);
  }
  observe(t: Element) { this.me.target = t; }
  disconnect() { this.me.live = false; }
  unobserve() {}
  takeRecords() { return []; }
}

const grid = (path = "/declutter") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <DeclutterGrowingGrid className="grid" rows={ROWS} rowKey={(r) => r.id} renderRow={(r) => <a data-item-card="" href={`/declutter/item/${r.id}`}>{r.id}</a>} />
    </MemoryRouter>,
  );
const cards = (c: HTMLElement) => c.querySelectorAll("[data-item-card]").length;
const nearEnd = () => {
  const liveOnes = observers.filter((x) => x.live);
  const o = liveOnes[liveOnes.length - 1];
  act(() => o.cb([{ isIntersecting: true, target: o.target! } as unknown as IntersectionObserverEntry], o as unknown as IntersectionObserver));
};

const showMore = (c: HTMLElement) => fireEvent.click(c.querySelector("[data-grid-show-more]")!);

beforeEach(() => {
  observers.length = 0;
  resetGrowingGridMemory();
  vi.stubGlobal("IntersectionObserver", FakeIO);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Declutter Browse grid grows a page at a time (owner 12-12, not a smooth scroll)", () => {
  it("(a) a long list mounts one page of cards and an end marker", () => {
    const { container } = grid();
    expect(GRID_PAGE).toBeGreaterThan(11);
    expect(GRID_PAGE).toBeLessThan(ROWS.length / 4);
    expect(cards(container)).toBe(GRID_PAGE);
    expect(container.querySelectorAll("[data-grid-end]").length).toBe(1);
  });

  it("(b) the end coming near mounts the next page, watched ahead of the scroller", () => {
    const { container } = grid();
    expect(observers[observers.length - 1].opts?.rootMargin).toBe(`0px 0px ${GROW_AHEAD_PX}px 0px`);
    nearEnd();
    expect(cards(container)).toBe(GRID_PAGE * 2);
  });

  it("(b) past AUTO_GROW_TO cards a Show more button adds each page, never the scroll (V-200)", () => {
    const { container, getByRole } = grid();
    expect(container.querySelector("[data-grid-show-more]")).toBeNull();
    nearEnd();
    expect(cards(container)).toBe(AUTO_GROW_TO);
    expect(container.querySelectorAll("[data-grid-end]").length).toBe(0);
    expect(observers.filter((x) => x.live).length).toBe(0);
    expect(getByRole("button", { name: "Show more" })).toBeTruthy();
    showMore(container);
    expect(cards(container)).toBe(GRID_PAGE * 3);
    expect(container.querySelector("[data-grid-show-more]")).not.toBeNull();
  });

  // NEW-07 (audit 2026-12-25): "That's everything for now. Check back soon." stood under 48 of 269 items.
  it("(g) the end card waits for the last row, and until then the list says how many there are", () => {
    const { container, queryByText } = render(
      <MemoryRouter initialEntries={["/declutter?g=1"]}>
        <DeclutterGrowingGrid className="grid" rows={ROWS} rowKey={(r) => r.id} renderRow={(r) => <a data-item-card="" href="/x">{r.id}</a>} above={8} whenAll={<p>That is everything</p>} />
      </MemoryRouter>,
    );
    expect(queryByText("That is everything")).toBeNull();
    nearEnd();
    expect(container.querySelector("[data-grid-count]")?.textContent).toBe(`Showing ${AUTO_GROW_TO + 8} of ${ROWS.length + 8}`);
    let taps = 0;
    while (container.querySelector("[data-grid-show-more]")) {
      expect(queryByText("That is everything")).toBeNull();
      showMore(container);
      if (++taps > ROWS.length) throw new Error("Show more never ends");
    }
    expect(cards(container)).toBe(ROWS.length);
    expect(queryByText("That is everything")).not.toBeNull();
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterBrowseView.tsx"), "utf8"));
    expect(src).toMatch(/whenAll=\{preview \? undefined : \(\s*<BrowseEndCard/);
    expect(src.match(/<BrowseEndCard/g)).toHaveLength(1);
  });

  it("(c) Back to the same address mounts as many cards as were shown", () => {
    const first = grid("/declutter?q=lamp");
    nearEnd();
    showMore(first.container);
    first.unmount();
    const { container } = grid("/declutter?q=lamp");
    expect(cards(container)).toBe(GRID_PAGE * 3);
  });

  it("(d) without IntersectionObserver every row shows", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { container } = grid();
    expect(cards(container)).toBe(ROWS.length);
    expect(container.querySelectorAll("[data-grid-end]").length).toBe(0);
  });

  it("(e) Browse's grid goes through DeclutterGrowingGrid", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterBrowseView.tsx"), "utf8"));
    expect(src).toMatch(/<DeclutterGrowingGrid\b[^>]*\brows=\{gridRows\}/);
    expect(src).not.toMatch(/gridRows\.map\(/);
  });

  it("(f) Free's near and farther grids grow by page too, each with its own remembered count", () => {
    const src = blankComments(readFileSync(resolve(ROOT, "src/components/declutter/DeclutterFreeView.tsx"), "utf8"));
    const grids = [...src.matchAll(/<DeclutterGrowingGrid\b(?:(?!\/>)[\s\S])*?\brows=\{(\w+)\}(?:(?!\/>)[\s\S])*\/>/g)];
    expect(grids.length).toBeGreaterThan(1);
    expect(grids.map((m) => m[1]).sort()).toEqual(["far", "near"]);
    const keys = grids.map((m) => /memoryKey="([^"]+)"/.exec(m[0])?.[1]);
    expect(new Set(keys).size).toBe(2);
    expect(src).not.toMatch(/\b(near|far)\.map\(/);
    // Two grids on one address keep separate counts.
    const two = (path: string) =>
      render(
        <MemoryRouter initialEntries={[path]}>
          <DeclutterGrowingGrid className="g" memoryKey="free-near" rows={ROWS} rowKey={(r) => r.id} renderRow={(r) => <a data-item-card="" data-near="" href="#">{r.id}</a>} />
          <DeclutterGrowingGrid className="g" memoryKey="free-far" rows={ROWS} rowKey={(r) => `f${r.id}`} renderRow={(r) => <a data-item-card="" data-far="" href="#">{r.id}</a>} />
        </MemoryRouter>,
      );
    const first = two("/declutter?tab=free");
    nearEnd(); // grows the second (far) grid's observer only
    first.unmount();
    const { container } = two("/declutter?tab=free");
    expect(container.querySelectorAll("[data-near]").length).toBe(GRID_PAGE);
    expect(container.querySelectorAll("[data-far]").length).toBe(GRID_PAGE * 2);
  });
});
