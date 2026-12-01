/**
 * Audit 12-1 #169: a gift guide's served HTML held two H1s, the guide shell's banner title ('gifts for Her', drawn by
 * the build from the real page, src/lib/guideShell.mjs) and the pre-JS body's (#seo-page, src/lib/seoBodies.mjs
 * giftGuideBody). withGuideShell now turns the body's H1 into an H2 when the shell it puts on the page carries one, so
 * the HTML holds exactly one H1. A page with no shell keeps the body's H1 (its only heading).
 *
 * @mutate src/lib/guideShell.mjs |   const page = /<h1[\s>]/.test(shell.html) ? seoBodyHeadingAsH2(overlaid) : overlaid; |   const page = overlaid;
 */
import { describe, expect, it } from "vitest";
import { withGuideShell } from "../lib/guideShell.mjs";
import { seoPageBody } from "../lib/seoBodies.mjs";

const h1Count = (html: string) => (html.match(/<h1[\s>]/g) ?? []).length;
const body = seoPageBody([{ name: "Home", path: "/" }, { name: "Gifts for Her", path: "/gift-guides/her" }], "<h1>Gifts for Her</h1><p>Picks.</p><h2>Stocking stuffers</h2>");
const html = `<html><head></head><body><div id="root"><div id="boot-loader" role="status"><div class="boot-stack"></div></div>${body}</div></body></html>`;
const shell = { html: '<div class="gg" data-gift-guides=""><header class="gg-words"><div class="gg-banner"><h1><span class="sr-only">Gifts for</span> Her</h1></div></header></div>', preloads: [] };

describe("#169: one H1 on a guide page that carries the guide shell", () => {
  it("the served page holds one H1 (the shell's), and the body's title stays as an H2", () => {
    // Inventory floor: before the shell, the body has its own H1.
    expect(h1Count(html)).toBeGreaterThan(0);
    const out = withGuideShell(html, shell, ".gg{}");
    expect(h1Count(out)).toBe(1);
    expect(out).toContain("<h2>Gifts for Her</h2>");
    expect(out).toContain("<h2>Stocking stuffers</h2>");
  });

  it("no shell, or a shell with no H1: the body keeps its H1", () => {
    expect(withGuideShell(html, null, ".gg{}")).toBe(html);
    const out = withGuideShell(html, { html: "<p>rows</p>", preloads: [] }, ".gg{}");
    expect(h1Count(out)).toBe(1);
    expect(out).toContain("<h1>Gifts for Her</h1>");
  });
});
