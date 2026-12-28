/**
 * IPH-13 and IPH-14 (audit 2026-12-27).
 *
 * IPH-13: on Help, Terms, Contact support and Gift guides the strip behind the clock was another color than the page
 *         (brown in the dark). It wears the page's own background now.
 * IPH-14: with "Bigger text" on, a wrapping page title flipped between two sizes many times a second: the page
 *         eases a title's size, so it was measured halfway between the two. No easing while it is measured, and its own
 *         change of size never calls for another measuring. And the language switch goes under its label when the two do not fit.
 *
 * @mutate src/components/marketing/PublicLayout.tsx |         className="bg-premium-page" // IPH-13 |         className="bg-card" // IPH-13
 * @mutate src/pages/info/Legal.tsx |         className="bg-premium-page" // IPH-13 |         className="bg-card" // IPH-13
 * @mutate src/components/header/useTitleShrinksWhenItWraps.ts |       el.style.setProperty("transition", "none", "important"); |
 * @mutate src/components/header/useTitleShrinksWhenItWraps.ts |       check();\n      settled = widths(); |       settled = widths();\n      check();
 * @mutate src/components/header/useTitleShrinksWhenItWraps.ts |     const watched = row ? [row, ...row.children] : |     const watched = row ? [row] :
 * @mutate src/components/profile/SettingsTab.tsx | label={t("lang.label")} rightWraps right= | label={t("lang.label")} right=
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useTitleShrinksWhenItWraps } from "@/components/header/useTitleShrinksWhenItWraps";
import { blankComments } from "./helpers/blankNonCode";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function Header() {
  const ref = useTitleShrinksWhenItWraps<HTMLHeadingElement>(true, "Contact support");
  return <div data-testid="row"><button>Back</button><div data-testid="column"><h1 ref={ref}>Contact support</h1></div><div data-testid="buttons" /></div>;
}

describe("IPH-14: a page title is measured once per change of its room", () => {
  it("its own change of size never calls for another measuring; a wider row, or its font arriving, does", () => {
    const watched: Element[] = [];
    let fire = () => {};
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: () => void) { fire = cb; }
      observe(el: Element) { watched.push(el); }
      disconnect() {}
    });
    // The title's column is as wide as the title: wider at the large size, narrower at the size the hook sets.
    let row = 320;
    let letters = 160;
    const h1 = () => document.querySelector("h1")!;
    const wrapped = () => h1().classList.contains("page-title-wraps");
    const easing: string[] = [];
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === h1()) easing.push(h1().style.getPropertyValue("transition"));
      const id = this.getAttribute("data-testid");
      const width = id === "row" ? row : id === "column" ? (wrapped() ? letters - 3 : letters) : 40;
      return { width, height: this === h1() && letters > row / 2 && !wrapped() ? 62 : 31 } as DOMRect;
    });
    const real = window.getComputedStyle;
    const measured = vi.spyOn(window, "getComputedStyle").mockImplementation((el, p) => (el === h1() ? ({ ...real(el, p), lineHeight: "31px", ["fontSize"]: "28px" } as CSSStyleDeclaration) : real(el, p)));
    render(<Header />);
    expect(watched).toEqual([screen.getByTestId("row"), screen.getByRole("button"), screen.getByTestId("column"), screen.getByTestId("buttons")]);
    // The font arrives: the letters are wider, and the title wraps.
    letters = 200;
    fire();
    expect(wrapped()).toBe(true);
    measured.mockClear();
    for (let i = 0; i < 5; i++) fire();
    expect(measured, "the title was measured again though nothing but its own size had changed").not.toHaveBeenCalled();
    expect(wrapped()).toBe(true);
    row = 600;
    fire();
    expect(wrapped()).toBe(false);
    expect(easing.length).toBeGreaterThan(0);
    expect(new Set(easing), "the title was measured while its size was still easing").toEqual(new Set(["none"]));
    expect(h1().style.getPropertyValue("transition")).toBe("");
  });
});

describe("IPH-14: the language switch never covers its label", () => {
  it("the row wraps, and the label keeps its own width", () => {
    const src = code("src/components/profile/SettingsTab.tsx");
    expect(src).toMatch(/<Row testId="language" label=\{t\("lang\.label"\)\} rightWraps right=\{<LanguageToggle variant="segmented" \/>\} \/>/);
    expect(src).toContain('rightWraps ? "flex-[1_0_auto] max-w-full" : "flex-1 min-w-0"');
    expect(src).toContain('${rightWraps ? " flex-wrap" : ""}');
  });
});

describe("IPH-13: one color behind the clock", () => {
  it.each(["src/components/marketing/PublicLayout.tsx", "src/pages/info/Legal.tsx"])("%s: the strip wears the page's background", (file) => {
    const src = code(file);
    const cap = src.slice(src.indexOf("const statusBarCap = ("), src.indexOf(");", src.indexOf("const statusBarCap = (")));
    expect(cap).toContain('className="bg-premium-page"');
    expect(cap).not.toMatch(/background|surface-band/);
    expect(src.slice(src.indexOf("header={statusBarCap}"))).toMatch(/className="bg-premium-page"/);
  });
});
