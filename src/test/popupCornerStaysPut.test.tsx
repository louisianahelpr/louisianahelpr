/**
 * THE CLOSE X OF A TALL POPUP STAYS PUT WHILE THE POPUP SCROLLS.
 *
 * e2e-journeys 51059397757 (apply-sheet.spec.ts step 4) scrolled a job sheet to its note box and the X was off the top
 * of the screen. DialogContent and a bottom SheetContent are their own scrollers, and the X was an `absolute` child of
 * that scroller, so it left with the content: measured in Chrome at 375 wide, 307px of scroll moved it from y=73 to
 * y=-234. PopupCorner.tsx holds it on a zero-size sticky point.
 *
 * The browser counts a sticky offset from inside the scroller's padding: the first build of this left that out, and Chrome
 * drew every resting X 16px too low and too far in. Hence the padding cases below.
 *
 * jsdom has no layout, so this pins what the browser measurement showed to matter: the sticky point, its two-sided
 * vertical hold, the frame that draws back out by the same distance, the X still `absolute` and last in the DOM, and
 * the cover that keeps scrolled text from being read through a bare X.
 *
 * @mutate src/components/ui/PopupCorner.tsx |   position: "sticky", top: HOLD - pad.top, |   position: "absolute", top: HOLD - pad.top,
 * @mutate src/components/ui/PopupCorner.tsx | bottom: `calc(100% - ${HOLD - pad.top}px)`, | bottom: "auto",
 * @mutate src/components/ui/PopupCorner.tsx | parseFloat(css.paddingTop) \|\| 0 | 0
 * @mutate src/components/ui/PopupCorner.tsx | parseFloat(css.paddingRight) \|\| 0 | 0
 * @mutate src/components/ui/PopupCorner.tsx |   position: "absolute", top: -HOLD, right: -HOLD, |   position: "absolute", top: 0, right: 0,
 * @mutate src/components/ui/PopupCorner.tsx | marginRight: HOLD - pad.right, | right: HOLD - pad.right,
 * @mutate src/components/ui/PopupCorner.tsx | scroller.scrollTop > 0 | scroller.scrollTop < 0
 * @mutate src/components/ui/PopupCorner.tsx | invisible group-data-[scrolled]/corner:visible | invisible
 * @mutate src/components/ui/dialog.tsx |       <PopupCorner on={!!topRightSlot \|\| |       <PopupCorner on={false && !!topRightSlot \|\| false &&
 * @mutate src/components/ui/dialog.tsx |         "!gap-x-0 [&>:not(.absolute)]:col-start-1 [&>.contents>*]:col-start-1", |         "",
 * @mutate src/components/ui/dialog.tsx | [&>:not(.absolute)]:col-start-1 [&>.contents>*]:col-start-1", | [&>:not(.absolute)]:col-start-1",
 * @mutate src/components/ui/PopupCorner.tsx | marginTop: -lift, marginBottom: lift, | marginTop: -lift, marginBottom: 0,
 * @mutate src/components/ui/PopupCorner.tsx | marginTop: -lift, marginBottom: lift, | marginTop: 0, marginBottom: 0,
 * @mutate src/components/ui/PopupCorner.tsx |  className="group-data-[scrolled]/corner:[&>[data-corner-row]]:[background:inherit]" | 
 * @mutate src/components/ui/dialog.tsx |  data-corner-row="" | 
 * @mutate src/components/ui/sheet.tsx |  lift={16} | 
 * @mutate src/components/ui/sheet.tsx |           <PopupCorner on={cardScrolls} |           <PopupCorner on={false}
 * @mutate src/components/ui/sheet.tsx | const cardScrolls = side === "bottom" && | const cardScrolls = side === "bottom" \|\|
 */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Dialog, DialogContent, DialogHero, DialogPrimaryAction, DialogSecondaryAction } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { blankComments } from "@/test/helpers/blankNonCode";

const dialog = (props: Record<string, unknown> = {}, foot: ReactNode = null) => {
  render(
    <Dialog open onOpenChange={() => {}}>
      <DialogContent {...props}><DialogHero title="Yard work" /><p>Body</p>{foot}</DialogContent>
    </Dialog>,
  );
  return screen.getByRole(props.role === "alertdialog" ? "alertdialog" : "dialog");
};
const sheet = (props: Record<string, unknown>) => {
  render(
    <Sheet open onOpenChange={() => {}}>
      <SheetContent side="bottom" {...props}><SheetHero title="Yard work" /><p>Body</p></SheetContent>
    </Sheet>,
  );
  return screen.getByRole("dialog");
};
const cornerOf = (card: HTMLElement) => card.querySelector<HTMLElement>(":scope > [data-popup-corner]");

const expectHeld = (card: HTMLElement, pad = { top: 0, right: 0 }, lift = 0) => {
  const corner = cornerOf(card);
  expect(corner, "the X hangs from PopupCorner, a direct child of the scroller").not.toBeNull();
  const point = corner!.style;
  // The point's distance from the card's EDGE: its sticky offset plus the padding the browser counts it from.
  const hold = parseFloat(point.top) + pad.top;
  expect(point.position).toBe("sticky");
  // Past every card's top padding (pt-11 is 44px) and inside the shortest card's content (16px pad + 44px title row).
  expect(hold).toBeGreaterThanOrEqual(44);
  expect(hold).toBeLessThanOrEqual(60);
  // Laid out that far in from the right (the two margins cancel in a dialog's zero-width column), never `right`-held.
  expect([point.marginLeft, point.marginRight, point.right]).toEqual([`calc(100% - ${hold - pad.right}px)`, `${hold - pad.right}px`, ""]);
  expect(point.bottom, "held from below too: it sits last in a sheet's flow, far under the fold").toBe(`calc(100% - ${hold - pad.top}px)`);
  // Set, so a card's `space-y-*` adds nothing under the last row, and cancelling, so the card's height is unchanged.
  // A sheet's X reaches 16px below the point: unlifted, a floor sheet (no bottom pad) scrolled 16px past its content.
  expect([parseFloat(point.marginTop), parseFloat(point.marginBottom)]).toEqual([0 - lift, lift]);
  expect([point.width, point.height]).toEqual(["0px", "0px"]);
  const frame = corner!.firstElementChild as HTMLElement;
  expect([frame.style.position, frame.style.top, frame.style.right]).toEqual(["absolute", `-${hold}px`, `-${hold}px`]);

  const x = within(card).getByRole("button", { name: "Close" });
  expect(frame.contains(x)).toBe(true);
  expect(x.className.split(/\s+/), "apply-dialog-fit exempts frame chrome by position: absolute").toContain("absolute");
  expect(card.lastElementChild, "last in the DOM, so the tab order is unchanged").toBe(corner);

  // The cover: the card's own colour by inheritance all the way down, drawn only once the card has scrolled.
  const cover = frame.querySelector<HTMLElement>(":scope > [data-corner-cover]")!;
  for (const el of [corner!, frame, cover]) expect(el.style.background).toBe("inherit");
  expect(cover.className).toContain("invisible group-data-[scrolled]/corner:visible");
  expect(corner!.className).toContain("group/corner");
  expect(corner!.hasAttribute("data-scrolled")).toBe(false);
  card.scrollTop = 120;
  fireEvent.scroll(card);
  expect(corner!.hasAttribute("data-scrolled")).toBe(true);
  card.scrollTop = 0;
  fireEvent.scroll(card);
  expect(corner!.hasAttribute("data-scrolled")).toBe(false);
};

describe("a popup's corner controls stay put while it scrolls", () => {
  it("dialog", () => {
    const card = dialog();
    expectHeld(card);
    // The corner's own zero-width column: no row gap added, and nothing else may be placed in it.
    expect(card.className).toContain("!gap-x-0 [&>:not(.absolute)]:col-start-1");
    // JobDetailDialog's `contents` wrapper: its tiles are the card's grid items, and one landing in the second column
    // squeezed the job's title to no width at all.
    expect(card.className).toContain("[&>.contents>*]:col-start-1");
    expect([cornerOf(card)!.style.gridColumn, cornerOf(card)!.style.gridRow]).toEqual(["2", "1"]);
  });

  it("the card's own padding is taken off, so the resting X does not move", () => {
    expectHeld(dialog({ style: { paddingTop: "16px", paddingRight: "20px" } }), { top: 16, right: 20 });
    cleanup();
    expectHeld(sheet({ style: { paddingTop: "20px", paddingRight: "16px" } }), { top: 20, right: 16 }, 16);
  });

  it("dialog with a topRightSlot: the icons are held and covered with the X", () => {
    const card = dialog({ topRightSlot: <button type="button">Share</button> });
    expectHeld(card);
    const share = within(card).getByRole("button", { name: "Share" });
    expect(cornerOf(card)!.contains(share)).toBe(true);
    const row = share.parentElement!;
    expect(row.querySelector(":scope > [data-corner-cover]")).not.toBeNull();
    // The cover inherits its colour through the row: a row that did not pass it on left the icons over readable text.
    expect(row.hasAttribute("data-corner-row")).toBe(true);
    expect(row.parentElement!.className).toContain("group-data-[scrolled]/corner:[&>[data-corner-row]]:[background:inherit]");
  });

  it("a confirm that drops the X gets no corner at all", () => {
    const card = dialog({ role: "alertdialog" }, <><DialogSecondaryAction>Cancel</DialogSecondaryAction><DialogPrimaryAction>Hire</DialogPrimaryAction></>);
    expect(within(card).queryByRole("button", { name: "Close" })).toBeNull();
    expect(cornerOf(card)).toBeNull();
  });

  it("bottom sheet, and its floor form", () => {
    expectHeld(sheet({}), undefined, 16);
  });
  it("floor sheet", () => {
    expectHeld(sheet({ floor: true }), undefined, 16);
  });

  it("a sheet whose card is not the scroller keeps a bare X, a direct child of the card", () => {
    for (const props of [{ className: "flex max-h-[90dvh] flex-col overflow-hidden" }, { side: "left" }]) {
      const card = sheet(props);
      expect(cornerOf(card)).toBeNull();
      expect(within(card).getByRole("button", { name: "Close" }).parentElement).toBe(card);
      cleanup();
    }
  });

  it("every sheet laid out as a grid or column really does scroll a box inside it", () => {
    const files = execSync('git grep -l "<SheetContent" -- "src/*.tsx" ":!*.test.tsx"', { encoding: "utf8" }).trim().split("\n");
    const laidOut: string[] = [];
    for (const file of files) {
      for (const [, tag] of blankComments(readFileSync(file, "utf8")).matchAll(/<SheetContent\b([\s\S]*?)\n?\s*>\s*\n/g)) {
        const cls = tag.match(/className=(?:"|\{`)([^"`]*)/)?.[1] ?? "";
        if (!/(^|\s)(flex|grid)(\s|$)/.test(cls)) continue;
        laidOut.push(file);
        expect(/overflow-hidden|minmax\(0,1fr\)/.test(cls), `${file}: a flex or grid SheetContent that is itself the scroller loses its X`).toBe(true);
      }
    }
    expect(laidOut.length).toBeGreaterThan(3);
  });
});
