/*
 * The H emblem is one plain `src`, picked by the screen's own density; it never carries a `srcset`.
 *
 * Why: Chromium keeps an <img> that has a `srcset` on the document's viewport listeners and releases it only when the
 * node is REMOVED from the page. React sets attributes before it places a node, so an emblem built in a render React
 * then threw away (the page suspended) was never placed, never removed, and stayed held for the life of the tab together
 * with the whole page built around it. The 12-2 fix moved the emblem from `w` to `x` descriptors; ERR-03 (audit 12-25)
 * found 52 of the last 60 main runs of e2e/memory/route-retention.spec.ts still red with the emblem as the holder
 * (MediaQueryMatcher -> HTMLImageElement::ViewportChangeListener). Measured 12-26 in a blank page (20 unplaced images a
 * case, three forced GCs, DOM.getDetachedDomNodes): `x` and `w` images both stay behind, a plain `src` never does.
 *
 * The file is the one `96w, 256w` picks at the emblem's width, which is what index.html preloads: the small one while
 * its 96 px cover the emblem on this screen, else the large one.
 *
 * @mutate src/components/HelprMark.tsx |         alt="Helpr"\n |         srcSet={`${helprLogoSm} 1x, ${helprLogoMd} 3x`}\n        alt="Helpr"\n
 * @mutate src/components/HelprMark.tsx | <= 96 ? helprLogoSm : helprLogoMd | <= 96 ? helprLogoMd : helprLogoSm
 * @mutate src/components/HelprMark.tsx | const emblemPx = size === "lg" ? 56 : size === "md" ? 40 : 32; | const emblemPx = size === "lg" ? 56 : size === "md" ? 32 : 32;
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelprMark } from "@/components/HelprMark";

const emblem = (size: "sm" | "md" | "lg", dpr: number) => {
  vi.stubGlobal("devicePixelRatio", dpr);
  const { container } = render(
    <MemoryRouter>
      <HelprMark size={size} emblemOnly />
    </MemoryRouter>,
  );
  const img = container.querySelector("img");
  if (!img) throw new Error("HelprMark drew no emblem");
  return img;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the H emblem is one plain src", () => {
  it.each([
    ["sm", 1, "helpr-logo-96"],
    ["sm", 3, "helpr-logo-96"], // 32 px x 3 = 96
    ["md", 1, "helpr-logo-96"],
    ["md", 2, "helpr-logo-96"], // 80
    ["md", 2.4, "helpr-logo-96"], // 96, the last one it covers
    ["md", 2.625, "helpr-logo-256"], // 105 (Android)
    ["md", 3, "helpr-logo-256"], // 120 (iPhone)
    ["lg", 1, "helpr-logo-96"],
    ["lg", 2, "helpr-logo-256"], // 112
  ] as const)("%s at %sx draws %s, with no srcset or sizes", (size, dpr, file) => {
    const img = emblem(size, dpr);
    expect(img.getAttribute("src")).toContain(file);
    expect(img.hasAttribute("srcset"), "a srcset keeps an unplaced emblem alive").toBe(false);
    expect(img.hasAttribute("sizes")).toBe(false);
  });
});
