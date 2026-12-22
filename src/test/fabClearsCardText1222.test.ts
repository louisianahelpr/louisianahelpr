import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { liftClearOf, restingSpot, blocksIn, MAX_TEXT_LIFT_PX } from "@/components/sections/fabClearsText";

/**
 * D-051 (design audit 12-21): the resting Post / Sell button sat on a card's title, town or price.
 *
 * @mutate src/components/sections/fabClearsText.ts | const clear = spots.find((l) => covered(l) === 0); | const clear = spots.find(() => true);
 * @mutate src/components/sections/fabClearsText.ts | (b.control ? CONTROL_WEIGHT : 1) | 1
 * @mutate src/components/sections/fabClearsText.ts | : { lift: small.lift, round: true } | : { lift: wide.lift, round: false }
 * @mutate src/components/sections/SectionCreateFab.tsx | folded: folded \|\| atEnd \|\| tight | folded: folded \|\| atEnd
 */
const pill = { left: 200, right: 360, top: 700, bottom: 748 };
const line = (top: number, left = 16, right = 360, height = 20) => ({ left, right, top, bottom: top + height });

describe("the floating button keeps off card text", () => {
  it("stays put when nothing is behind it", () => {
    expect(liftClearOf(pill, [line(600)])).toEqual({ lift: 0, clear: true });
  });
  it("rises just past the words, and lands on nothing", () => {
    const { lift, clear } = liftClearOf(pill, [line(720)]);
    expect(clear).toBe(true);
    expect(lift).toBe(28);
  });
  it("never rises farther than its limit", () => {
    const wall = [{ left: 0, right: 390, top: 0, bottom: 760 }];
    expect(liftClearOf(pill, wall)).toEqual({ lift: 0, clear: false });
    expect(MAX_TEXT_LIFT_PX).toBeLessThanOrEqual(220);
  });
  it("with no clear spot, covers words sooner than a save heart", () => {
    const wall = { left: 0, right: 390, top: 0, bottom: 760 };
    const heart = { left: 320, right: 350, top: 715, bottom: 745, control: true };
    const { lift } = liftClearOf(pill, [wall, heart, line(710)]);
    expect(pill.bottom - lift).toBeLessThanOrEqual(heart.top);
  });
  it("goes round when only a small gap at the right is free", () => {
    const rows = Array.from({ length: 30 }, (_, i) => line(200 + i * 20, 16, 300));
    expect(restingSpot(pill, rows)).toEqual({ lift: 0, round: true });
    expect(restingSpot(pill, [])).toEqual({ lift: 0, round: false });
  });
  it("reads save hearts and small controls out of the list", () => {
    document.body.innerHTML = `<div id="l"><button data-card-heart></button></div>`;
    const el = document.querySelector("button") as HTMLElement;
    el.getBoundingClientRect = () => ({ left: 10, right: 40, top: 10, bottom: 40, width: 30, height: 30 }) as DOMRect;
    const found = blocksIn(document.getElementById("l") as HTMLElement, "[data-card-heart]").filter((b) => b.control);
    expect(found).toContainEqual({ left: 10, right: 40, top: 2, bottom: 48, control: true });
  });
  it("is wired to the shared button, loaded after the page", () => {
    const src = readFileSync("src/components/sections/SectionCreateFab.tsx", "utf8");
    expect(src).toContain('import("./fabClearsText")');
    expect(src).not.toMatch(/^import .*fabClearsText/m);
    expect(src).toContain("folded: folded || atEnd || tight");
    expect(src).toContain("if (spot.round) setTight(true)");
  });
});
