/**
 * GUARD (exec review 12-07 E3, part 1): the top bars are position: fixed and the page had no scroll-padding, so
 * anything the browser scrolls into view (keyboard focus, find-in-page, #hash and focus() jumps) landed at top 0 under
 * the bar. Measured on live www at 390: Shift+Tab put "Continue with Apple" and "See all fees" at top 0-44px under the
 * 60px bar (WCAG 2.4.11; ~/.lh-shots/exec-review-1207/shots/E3-focus-under-nav-390.png). index.css now gives <html> a
 * scroll-padding-top of the public bar's height (plus notch inset, offline banner and one shell gap), and the
 * signed-in desktop shell (html.web-desktop.desktop-rail) its own bar's height. jsdom cannot lay out, so this reads
 * the sheet: the declarations exist, unconditionally (not inside a media query or @supports), and use the shared
 * bar tokens rather than a hand-typed pixel number.
 *
 * @mutate src/index.css | html {\n  scroll-padding-top: calc( | html {\n  scroll-margin-top: calc(
 * @mutate src/index.css | html.web-desktop.desktop-rail {\n  scroll-padding-top: calc(var(--desktop-bar-h) | html.web-desktop.desktop-rail {\n  scroll-padding-top: calc(var(--public-nav-h)
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const css = blankComments(readFileSync(resolve(import.meta.dirname, "../index.css"), "utf8"));

/** Top-level rules only (depth 0): selector -> body. A rule inside @media/@supports is not "every page, every width". */
function topLevelRules(src: string): Array<{ sel: string; body: string }> {
  const out: Array<{ sel: string; body: string }> = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "{") {
      if (depth === 0) {
        out.push({ sel: src.slice(start, i).trim(), body: "" });
        start = i + 1;
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        out[out.length - 1].body = src.slice(start, i);
        start = i + 1;
      }
    } else if (c === ";" && depth === 0) {
      start = i + 1;
    }
  }
  return out;
}

const rules = topLevelRules(css);
const padding = (sel: string) =>
  rules.filter((r) => r.sel.split(",").map((s) => s.trim()).includes(sel)).map((r) => /scroll-padding-top:\s*([^;]+);/.exec(r.body)?.[1]?.replace(/\s+/g, " ").trim()).filter(Boolean) as string[];

describe("fixed top bars: the browser stops scrolled-to content below them", () => {
  it("the sheet has many top-level rules (the parser read index.css)", () => {
    expect(rules.length).toBeGreaterThan(50);
  });

  it("html: scroll-padding-top is the public bar height plus the notch inset, the offline banner and a gap", () => {
    const p = padding("html");
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("var(--public-nav-h)");
    expect(p[0]).toContain("var(--safe-area-top");
    expect(p[0]).toContain("var(--offline-banner-offset");
    expect(p[0]).not.toMatch(/\d+px\s*\+|^\d/); // tokens, not a hand-typed bar height
  });

  it("signed-in desktop (rail + DesktopTopNav): scroll-padding-top is the desktop bar's height", () => {
    const p = padding("html.web-desktop.desktop-rail");
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("var(--desktop-bar-h)");
  });
});
