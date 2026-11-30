import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

/**
 * Q1816 a11y-webkit-prod (run 46052894433, 2026-11-27): the sweep's button-geometry check failed on every printable
 * download link ("Download the girls coloring book", "12x18 print ›", "Wide banner ›", "Print at Walgreens ›"):
 * size="inline" puts min-h-0 on them while the page's own .pr-link CSS holds them at a 44px tap height, so the class
 * asked 0px and the link rendered 44px. They use the named size inlineTap (min-h-11 = 44px), whose class says the
 * height they render.
 */
// @mutate src/pages/info/giftGuides/printables/Printables.tsx | <Button asChild variant="link" size="inlineTap" className="pr-link"> | <Button asChild variant="link" size="inline" className="pr-link">
// @mutate src/components/ui/button.tsx |         inlineTap: "h-auto min-h-11 min-w-0 p-0", |         inlineTap: "h-auto min-h-0 min-w-0 p-0",
const src = blankComments(readFileSync("src/pages/info/giftGuides/printables/Printables.tsx", "utf8"));
const button = blankComments(readFileSync("src/components/ui/button.tsx", "utf8"));

describe("the printable download links' size class matches the 44px they render", () => {
  it("the inlineTap size asks the 44px tap height", () => {
    expect(button).toMatch(/inlineTap: "h-auto min-h-11 min-w-0 p-0",/);
  });
  it("every pr-link Button uses inlineTap beside the page's 44px .pr-link rule", () => {
    expect(src).toMatch(/\.pr-card \.pr-link\{[^}]*min-height:44px/);
    const links = src.match(/<Button\b[^>]*className="pr-link[^"]*"/g) ?? [];
    expect(links.length).toBeGreaterThan(2);
    for (const l of links) expect(l).toMatch(/size="inlineTap" className="pr-link"/);
  });
});
