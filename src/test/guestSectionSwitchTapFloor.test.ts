/**
 * The guest "Jobs | Declutter" switch (GuestSectionSwitch, M13 iOS design audit 11-16) once drew the shared FilterChips
 * row, whose `.chip-row > button` chips are 36px; on /browse that put two sub-44px controls on a guest's first screen
 * (e2e-journeys feed-chrome "guest sub-44px controls", run 44101977703, 2026-11-17: "Jobs @36px", "Declutter @36px").
 * A CSS rule scoped to the switch lifted them to 44px.
 *
 * First launch 12-03: the switch is underline tabs (the members' SectionTabs look) and each tab is 44px by its own class
 * (`h-11 min-h-11`), so the scoped CSS rule is gone. This holds the tap floor on the tabs themselves, the held
 * (pending) row too, and that the old rule is not left behind.
 *
 * @mutate src/components/sections/GuestSectionSwitch.tsx | const TAB = "section-tab relative inline-flex h-11 min-h-11 | const TAB = "section-tab relative inline-flex h-9 min-h-9
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments, blankCssComments } from "./helpers/blankNonCode";

const css = blankCssComments(readFileSync(join(__dirname, "..", "index.css"), "utf8"));
const src = blankComments(readFileSync(join(__dirname, "..", "components", "sections", "GuestSectionSwitch.tsx"), "utf8"));

describe("the guest Jobs | Declutter tabs clear the 44px tap floor", () => {
  it("every tab (and the held row's) wears the 44px tab class", () => {
    const tab = /const TAB = "([^"]*)"/.exec(src);
    expect(tab, "the shared tab class").toBeTruthy();
    expect(tab![1].split(/\s+/)).toEqual(expect.arrayContaining(["h-11", "min-h-11"]));
    // Both the links and the held row's words use it.
    const uses = src.match(/className=\{`\$\{TAB\} /g) ?? [];
    expect(uses.length).toBeGreaterThan(1);
  });
  it("the switch is not a chip row any more, and the chip-row rule scoped to it is gone", () => {
    expect(src).toContain('data-guest-section-switch=""');
    expect(src).not.toContain("<FilterChips");
    expect(css).not.toMatch(/\[data-guest-section-switch\] \.chip-row/);
  });
});
