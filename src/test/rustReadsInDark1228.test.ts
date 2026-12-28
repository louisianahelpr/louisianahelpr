/**
 * The stylesheet's answers for members who set their device a certain way (audit 2026-12-28). Each reads index.css's own
 * rules and does the sum, so a changed color or a dropped rule turns it red.
 * SPQ-17: rust text in the dark theme. SPQ-08 / SPQ-09: Bigger text leaves no words small, and the largest phone sizes
 * get a bigger step. SPQ-10: Windows high contrast. SPQ-22: a page zoomed to 400%.
 *
 * @mutate src/index.css | .segmented-count-attention) { color: hsl(var(--accent-ink)); } | .segmented-count-attention) { color: hsl(var(--burnt-sienna)); }
 * @mutate src/index.css | .text-white { background-color: hsl(19 70% 40%); } | .text-white { background-color: hsl(19 65% 52%); }
 * @mutate src/index.css | html.senior-mode :is(.text-xs, .text-sm) { font-size: 16px !important; | html.senior-mode :is(.text-xs, .text-sm) { font-size: 13px !important;
 * @mutate src/lib/simpleMode.ts |   if (on && (osBodyPx() ?? 0) >= IOS_DEFAULT_BODY_PX * LARGEST_TEXT_SCALE) document |   if (false) document
 * @mutate src/index.css | @media (forced-colors: active) { | @media (forced-colors: none) {
 * @mutate src/pages/info/giftGuides/biggerGuideText.ts |     small.add(selectors.trim()); |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss, { type AtRule, type Rule } from "postcss";
import { walkSource } from "./helpers/walkSource";
import { biggerGuideText } from "@/pages/info/giftGuides/biggerGuideText";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";

const ROOT = resolve(__dirname, "../..");
const css = postcss.parse(readFileSync(resolve(ROOT, "src/index.css"), "utf8"));
const rules: Rule[] = [];
css.walkRules((r) => { rules.push(r); });
const declared = (r: Rule, prop: string) => r.nodes.flatMap((d) => (d.type === "decl" && d.prop === prop ? [d.value] : []))[0];

/** hsl("H S% L%") to relative luminance. */
function luminance(hsl: string): number {
  const [h, s, l] = hsl.replace(/%/g, "").trim().split(/\s+/).map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(0) + 0.7152 * f(8) + 0.0722 * f(4);
}
const contrast = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
/** A theme token's value in the dark block. */
const dark = (token: string) => {
  const own = rules.filter((r) => /data-theme="dark"/.test(r.selector) && declared(r, token)).map((r) => declared(r, token) as string);
  expect(own.length, token).toBeGreaterThan(0);
  return own[0].replace(/\/\*.*?\*\//g, "").trim();
};

describe("rust in the dark theme (SPQ-17)", () => {
  const card = luminance("33 8% 14%"); // #272520, the card axe measured
  it("a price or a count reads at 4.5 to 1 or better; the plain rust did not", () => {
    const rule = rules.find((r) => r.selector.includes("data-theme") && r.selector.includes(".text-\\[hsl\\(var\\(--burnt-sienna\\)\\)\\]"));
    const token = /var\((--[\w-]+)\)/.exec(declared(rule as Rule, "color") ?? "")?.[1] ?? "";
    expect(contrast(luminance(dark("--burnt-sienna")), card)).toBeLessThan(4.5);
    expect(contrast(luminance(dark(token)), card)).toBeGreaterThanOrEqual(4.5);
  });
  it("white on rust reads too", () => {
    const rule = rules.find((r) => r.selector.includes("data-theme") && r.selector.endsWith(".bg-\\[hsl\\(var\\(--burnt-sienna\\)\\)\\].text-white"));
    const fill = /hsl\(([^)]+)\)/.exec(declared(rule as Rule, "background-color") ?? "")?.[1] ?? "";
    expect(contrast(1, luminance(fill))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("Bigger text (SPQ-08)", () => {
  const sized = (sel: string) => rules.filter((r) => r.selector.includes("html.senior-mode") && !r.selector.includes("data-text-step") && r.selector.includes(sel)).map((r) => parseFloat(declared(r, "font-size") ?? "0"));
  it("every small size the app writes grows to 16 or more, the chip rows too", () => {
    for (const sel of [".text-xs", ".text-sm", ".text-ds-11", ".text-ds-12", ".text-ds-13", ".text-ds-14", ".chip-row"]) expect(Math.max(...sized(sel)), sel).toBeGreaterThanOrEqual(16);
  });
  it("the gift guides' own small letters grow as well, every one", () => {
    const small = [...GIFT_GUIDES_CSS.matchAll(/([^{}]+)\{[^{}]*font-size:\s*1[0-5](?:\.\d+)?px[^{}]*\}/g)].map((m) => m[1].trim());
    expect(small.length).toBeGreaterThan(50);
    expect(biggerGuideText(GIFT_GUIDES_CSS), "nothing for everyone else").toBe("");
    document.documentElement.classList.add("senior-mode");
    const out = biggerGuideText(GIFT_GUIDES_CSS);
    document.documentElement.classList.remove("senior-mode");
    for (const s of small) expect(out).toContain(`html.senior-mode :is(${s}){font-size:16px;`);
    expect(() => postcss.parse(out)).not.toThrow();
  });
  it("and so does every part of a guide that brings its own styles", () => {
    const parts = walkSource([resolve(ROOT, "src/pages/info")]).filter((f: string) => f.endsWith(".tsx") && !f.includes(".test."));
    const styled = parts.map((f: string) => [f.slice(ROOT.length + 1), [...readFileSync(f, "utf8").matchAll(/<style>.*<\/style>/g)].map((m) => m[0])] as const).filter(([, s]) => s.length > 0);
    expect(styled.length).toBeGreaterThan(8);
    // Pages made to be printed, on paper of one size, and a row of pictures with no small words.
    const NOT_READ_ON_SCREEN = ["src/pages/info/giftGuides/GiftGuideThemeRow.tsx", "src/pages/info/giftGuides/printables/NameMaker.tsx", "src/pages/info/giftGuides/printables/Printables.tsx"];
    const without = styled.filter(([, s]) => s.some((x) => !x.includes("biggerGuideText("))).map(([f]) => f).sort();
    expect(without).toEqual(NOT_READ_ON_SCREEN);
  });
});

describe("the phone's largest text sizes (SPQ-09)", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.resetModules(); document.documentElement.className = ""; document.documentElement.removeAttribute("data-text-step"); localStorage.clear(); });
  const open = async (bodyPx: number) => {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, p) => (/apple-system-body/.test((el as HTMLElement).style?.cssText ?? "") || el.textContent === "M" ? ({ fontSize: `${bodyPx}px` } as CSSStyleDeclaration) : real(el, p)));
    vi.resetModules();
    (await import("@/lib/simpleMode")).setSimpleMode(true);
    return document.documentElement.getAttribute("data-text-step");
  };
  it("iOS's accessibility sizes get the second step; its ordinary sizes do not", async () => {
    expect(await open(23)).toBeNull();
    expect(await open(28)).toBe("2");
  });
  it("pinch to zoom is on in the iPhone app", () => {
    expect(readFileSync(resolve(ROOT, "capacitor.config.ts"), "utf8")).toMatch(/^ {2}zoomEnabled: true,/m);
  });
});

describe("what else a device can ask for", () => {
  const media = (params: string) => { const out: AtRule[] = []; css.walkAtRules("media", (a) => { if (a.params === params) out.push(a); }); return out.map(String).join("\n"); };
  it("high contrast marks what is chosen, edges the filled buttons and keeps a focus line (SPQ-10)", () => {
    const hc = media("(forced-colors: active)");
    for (const s of ['[aria-selected="true"]', '[aria-pressed="true"]', '[aria-checked="true"]', "Highlight !important", "HighlightText", ".btn-grad-primary", ":focus-visible"]) expect(hc).toContain(s);
  });
  it("at 400% zoom a pop-up's buttons scroll with its form and the round button is gone (SPQ-22)", () => {
    const short = media("(max-height: 319px)");
    expect(short).toMatch(/\[role="dialog"\][^{]*\.sticky \{ position: static !important; \}/);
    expect(short).toMatch(/section-create-fab"\] \{ display: none !important; \}/);
  });
});
