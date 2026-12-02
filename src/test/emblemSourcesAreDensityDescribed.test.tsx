/*
 * The H emblem names its two files with density (`x`) descriptors, never
 * width (`w`) descriptors plus `sizes`.
 *
 * Why: Chromium registers an <img> that has a `w` source with the document as
 * soon as `srcset` is set and releases it only when the node is REMOVED from
 * the page. React sets attributes before it places a node, so an emblem built
 * in a render React then threw away (the page suspended) was never placed,
 * never removed, and stayed held for the life of the tab together with the
 * whole page built around it. Measured 12-1 in Chromium: an unplaced
 * `96w, 256w` image stays in DOM.getDetachedDomNodes after three forced GCs,
 * the same image with `x` descriptors does not; the heap snapshot of a red
 * PD-009 run (e2e/memory/route-retention.spec.ts, 309 detached nodes) showed
 * MediaQueryMatcher -> HTMLImageElement::ViewportChangeListener -> this
 * emblem as the only holder of the retained landing page.
 *
 * The densities are 96 / px and 256 / px, which is what `96w, 256w` came to
 * at `sizes` = px, so the file each screen picks does not change. The small
 * file is also named at `1x`: with no 1x entry the browser adds `src` as one,
 * and `src` is the large file on the header emblem, so a 1x screen would
 * download 256 px for a 40 px mark (measured 2026-12-01: without it Chromium
 * at DPR 1 picked the 256 px file where `96w, 256w` picked the 96 px file).
 *
 * @mutate src/components/HelprMark.tsx | ${helprLogoSm} ${96 / emblemPx}x, | ${helprLogoSm} 96w,
 * @mutate src/components/HelprMark.tsx | ${helprLogoSm} 1x, ${helprLogoSm} ${96 | ${helprLogoSm} ${96
 * @mutate src/components/HelprMark.tsx | const emblemPx = size === "lg" ? 56 : size === "md" ? 40 : 32; | const emblemPx = size === "lg" ? 56 : size === "md" ? 32 : 32;
 */
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelprMark } from "@/components/HelprMark";

const emblem = (size: "sm" | "md" | "lg") => {
  const { container } = render(
    <MemoryRouter>
      <HelprMark size={size} emblemOnly />
    </MemoryRouter>,
  );
  const img = container.querySelector("img");
  if (!img) throw new Error("HelprMark drew no emblem");
  return img;
};

const sources = (img: HTMLImageElement) =>
  (img.getAttribute("srcset") ?? "").split(",").map((s) => s.trim().split(/\s+/)).map(([url, d]) => ({ url, d }));

describe("the H emblem's sources are density-described", () => {
  it.each([
    ["sm", 32],
    ["md", 40],
    ["lg", 56],
  ] as const)("%s: small file at 1x, then x descriptors equal to 96/px and 256/px, no sizes", (size, px) => {
    const img = emblem(size);
    const list = sources(img);
    expect(list.length, "the emblem names 1x plus its two files").toBe(3);
    for (const s of list) expect(s.d, `"${s.d}" is not a density descriptor`).toMatch(/^\d+(\.\d+)?x$/);
    expect(list[0].d).toBe("1x");
    expect(list[0].url).toContain("helpr-logo-96");
    expect(parseFloat(list[1].d)).toBeCloseTo(96 / px, 6);
    expect(parseFloat(list[2].d)).toBeCloseTo(256 / px, 6);
    expect(list[1].url).toContain("helpr-logo-96");
    expect(list[2].url).toContain("helpr-logo-256");
    expect(img.hasAttribute("sizes"), "`sizes` only means something beside w descriptors").toBe(false);
  });
});
