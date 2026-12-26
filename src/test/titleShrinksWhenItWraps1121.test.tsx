/**
 * Jobs audit 11-21 (L23): "Saved Helprs" and "Host automation" wrapped to two lines at the large title size at 375
 * (beside search and Help), though shorter than LONG_TITLE_CHARS. PageHeader measures a wrapping title: more than one
 * line at the large size sets `page-title-wraps`, which index.css sets at the long-title size on a phone.
 *
 * @mutate src/components/header/useTitleShrinksWhenItWraps.ts |       el.classList.toggle(TITLE_WRAPS_CLASS, wraps); |       void wraps;
 * @mutate src/components/PageHeader.tsx | <h1 ref={titleRef} className= | <h1 className=
 * @mutate src/index.css |   [data-app-page-scroll] h1.text-page-title.page-title-wraps,\n |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { blankCssComments } from "@/test/helpers/blankNonCode";

/** jsdom has no layout: the title's box is `lines` lines of 31px. */
function layout(lines: number) {
  const real = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((el, p) => {
    const st = real(el, p);
    return el instanceof HTMLHeadingElement ? ({ ...st, lineHeight: "31px" } as CSSStyleDeclaration) : st;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const h = this instanceof HTMLHeadingElement ? 31 * lines : 0;
    return { x: 0, y: 0, width: 183, height: h, top: 0, left: 0, right: 183, bottom: h, toJSON: () => ({}) } as DOMRect;
  });
}
const page = (title: string) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ProfileTabHeader title={title} backTo="/profile" /></MemoryRouter></QueryClientProvider>);

afterEach(() => vi.restoreAllMocks());

describe("a page title that wraps at the large size is set at the long-title size (L23)", () => {
  it("two lines at the large size: page-title-wraps", () => {
    layout(2);
    page("Saved Helprs");
    expect(screen.getByRole("heading", { level: 1 }).className.split(/\s+/)).toContain("page-title-wraps");
  });

  it("one line: the full size stays", () => {
    layout(1);
    page("Saved Helprs");
    expect(screen.getByRole("heading", { level: 1 }).className.split(/\s+/)).not.toContain("page-title-wraps");
  });

  // UI-23 (audit 12-25): "Edit profile" at 320 broke inside the word ("profil / e").
  // @mutate src/components/header/useTitleShrinksWhenItWraps.ts |       if (room <= 0 \|\| needs <= room) return; |       return;
  it("a word wider than the title's room is set small enough to stay whole; a title that only wraps is left alone", () => {
    layout(3);
    const styles = vi.mocked(window.getComputedStyle).getMockImplementation()!;
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(54);
    const needs = vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(66);
    vi.mocked(window.getComputedStyle).mockImplementation((el, p) => (el instanceof HTMLHeadingElement ? (Object.assign({ ...styles(el, p) }, { ["fontSize"]: "20px" }) as CSSStyleDeclaration) : styles(el, p)));
    page("Edit profile");
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.style.getPropertyValue("font-size")).toBe("16px"); // 20 x 54 / 66
    expect(title.style.getPropertyPriority("font-size")).toBe("important"); // index.css sets page titles !important
    expect(title.style.overflowWrap).toBe("");
    needs.mockReturnValue(54);
    page("My pets");
    expect(screen.getAllByRole("heading", { level: 1 })[1].style.fontSize).toBe("");
  });

  it("index.css sets page-title-wraps at the long-title size, phones only, in both selectors", () => {
    const css = blankCssComments(readFileSync("src/index.css", "utf8"));
    const block = /@media \(max-width: 639px\) \{([^@]*?page-title-wraps[^}]*\})/.exec(css)?.[1] ?? "";
    const selectors = block.match(/h1\.text-page-title\.page-title-(long|wraps)/g) ?? [];
    expect(selectors.length).toBeGreaterThan(3);
    expect(block).toMatch(/\[data-app-page-scroll\] h1\.text-page-title\.page-title-wraps,/);
    expect(block).toMatch(/font-size:\s*1\.25rem\s*!important/);
  });
});
