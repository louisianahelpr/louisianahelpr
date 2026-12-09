/**
 * Q2705 (Slow 4G first frame, lead 11-05 "A+B now"): the HTML-drawn landing shell paints with the HTML, not after the
 * app stylesheet. scripts/inline-shell-css.mjs copies the compiled rules the #lh-landing-shell markup needs into a
 * <style id="lh-shell-css"> in dist/index.html's head, with the shell's show rule. Measured before (live, Slow 4G + 4x,
 * 375, guest "/"): LCP 2108-2168 ms while the HTML is in at ~0.9 s.
 *
 * @mutate scripts/inline-shell-css.mjs |       if (doc.querySelector(base)) return true; |       if (doc.querySelector(base) && base.includes(":")) return true;
 * Trim plan (Q2705 B, 11-05): a first frame has no hover/focus/press and no motion, so those selectors and the
 * transition/animation/will-change declarations stay in the app sheet only (":not(:focus-visible)" still applies).
 * @mutate scripts/inline-shell-css.mjs | (s) => !dynamic(s) && selectorNeeded(s, docs) | (s) => selectorNeeded(s, docs)
 * @mutate scripts/inline-shell-css.mjs | (d) => d.remove());
 | (d) => void d);

 * @mutate scripts/inline-shell-css.mjs | s.replace(/:not\([^()]*\)/g, "") | s
 * @mutate scripts/inline-shell-css.mjs |   return false;\n} | return true;\n}
 * @mutate scripts/inline-shell-css.mjs | data-theme="${theme}" ${htmlAttr}><head> | data-theme="${theme}"><head>
 * @mutate scripts/inline-shell-css.mjs | const FIXED = "{display:block; | const FIXED = "{display:none;
 * @mutate scripts/inline-shell-css.mjs | `<style id="${STYLE_ID}">${critical}${present | `<style id="${STYLE_ID}">${present
 * @mutate scripts/inline-shell-css.mjs |     if (!families.has(fam)) at.remove(); |     at.remove();
 * @mutate scripts/inline-shell-css.mjs |     if (!families.has(fam)) at.remove(); |     {}
 * @mutate scripts/inline-shell-css.mjs |   root.walkDecls((d) => { if (d.prop.startsWith("--") && !used.has(d.prop)) d.remove(); }); |
 * @mutate scripts/inline-shell-css.mjs | for (const n of refs(v)) if (!used.has(n)) { used.add(n); queue.push(n); } | {}
 * @mutate package.json | node scripts/inline-shell-css.mjs && node scripts/build-og-shell.mjs | node scripts/build-og-shell.mjs
 * Land #5223 (12-09): a face whose unicode-range covers nothing the first frame draws stays in the app sheet only.
 * @mutate scripts/inline-shell-css.mjs |     if (drawn !== null && range !== null && !rangeCoversAny(range, drawn)) at.remove(); |
 * @mutate scripts/inline-shell-css.mjs | const DRAWS_NOTHING = /[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/u; | const DRAWS_NOTHING = /[\u00ad]/u;
 * @mutate scripts/inline-shell-css.mjs |       add(el.getAttribute("placeholder")); |
 * @mutate scripts/inline-shell-css.mjs |     if (t.includes("?")) return [parseInt(t.replace(/\?/g, "0"), 16), parseInt(t.replace(/\?/g, "f"), 16)]; |
 * @mutate scripts/inline-shell-css.mjs | const drawn = allRanges ? null : drawnCodePoints(shells, root); | const drawn = drawnCodePoints(shells, root);
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inlineShellCss, SHELL_END, SHELL_START, shellCriticalCss, shellVocabulary } from "../../scripts/inline-shell-css.mjs";

const ROOT = join(__dirname, "..", "..");
const INDEX = readFileSync(join(ROOT, "index.html"), "utf8");
const SHELL = INDEX.slice(INDEX.indexOf(SHELL_START), INDEX.indexOf(SHELL_END));

// A compiled sheet in the shape Tailwind emits: the tokens, preflight, utilities the shell uses and ones it does not.
const SHEET = [
  ":root{--lp-ink:20 50% 40%}",
  // Tokens: one read by a kept rule through another token, one read by nothing in the first frame.
  ":root{--chain-a-xyz:var(--chain-b-xyz);--chain-b-xyz:3px;--unused-token-xyz:1px}",
  ".landing-h1{margin:var(--chain-a-xyz)}",
  ".not-in-the-shell-xyz{padding:var(--unused-token-xyz)}",
  '[data-theme="dark"]{--lp-ink:20 50% 60%}',
  "*,:before,:after{box-sizing:border-box}",
  "html{line-height:1.5}",
  "@font-face{font-family:Bodoni Moda;src:url(/fonts/b.woff2)}",
  "@font-face{font-family:Unused Face;src:url(/fonts/u.woff2)}",
  "@keyframes spin{to{transform:rotate(360deg)}}",
  ".landing-h1{font-size:44px}",
  ".landing-serif-text{font-family:Bodoni Moda,serif}",
  ".not-in-the-shell-xyz{color:red}",
  "table{border-collapse:collapse}",
  ".landing-h1,.not-in-the-shell-xyz{letter-spacing:-.01em}",
  "@media (min-width:1024px){.lg\\:mt-7{margin-top:1.75rem}.not-in-the-shell-xyz{margin:0}}",
  "@media (min-width:9999px){.not-in-the-shell-xyz{margin:0}}",
  "#some-other-id{display:none}",
  // Measured 11-05: matching by class names alone dropped rules like these, and the hero painted 190 px too high.
  ".landing-h1:not(.absent-xyz){padding-top:190px}",
  "[data-lh-landing-shell] .landing-page{min-height:100vh}",
  ".landing-h1:hover{color:red}",
  ".landing-h1:not(:focus-visible){outline:none}",
  ".landing-h1{transition:color .2s;-webkit-animation:spin 1s;animation:spin 1s;will-change:transform;color:#111}",
  ".landing-serif-text::before{content:''}",
  ".not-in-the-shell-xyz:hover{color:blue}",
  "div>.not-in-the-shell-xyz{color:green}",
].join("");

describe("the landing shell's own CSS rides in the HTML (Q2705)", () => {
  it("reads the classes, ids and elements of the real index.html shell", () => {
    const v = shellVocabulary(SHELL);
    expect(v.classes.size, "the shell's class inventory").toBeGreaterThan(100);
    for (const c of ["landing-h1", "landing-serif-text", "landing-page", "lg:mt-7"]) expect(v.classes.has(c), c).toBe(true);
    expect(v.ids.has("lh-landing-shell")).toBe(true);
    for (const t of ["h1", "p", "form", "nav"]) expect(v.tags.has(t), t).toBe(true);
  });

  it("keeps the rules the shell needs and drops the rest", () => {
    const out = shellCriticalCss(SHELL, SHEET);
    expect(out).toContain(":root{--lp-ink:20 50% 40%}");
    expect(out).toContain('[data-theme="dark"]{--lp-ink:20 50% 60%}');
    expect(out).toContain("box-sizing:border-box");
    expect(out).toContain("html{line-height:1.5}");
    expect(out).toContain(".landing-h1{font-size:44px}");
    expect(out).toContain(".landing-serif-text{");
    expect(out).toContain(".landing-h1{letter-spacing:-.01em}");
    expect(out).toContain("@media (min-width:1024px){.lg\\:mt-7{margin-top:1.75rem}}");
    expect(out, "a :not() of something absent still matches").toContain(".landing-h1:not(.absent-xyz){padding-top:190px}");
    expect(out, "the attribute index.html sets on <html>").toContain("[data-lh-landing-shell] .landing-page{min-height:100vh}");
    expect(out, "a first frame has no hover: the app sheet brings it").not.toContain(":hover");
    expect(out, "a :not() of a dynamic state applies at first frame").toContain(".landing-h1:not(:focus-visible){outline:none}");
    expect(out, "the colour stays, the motion goes").toContain(".landing-h1{color:#111}");
    expect(out).not.toMatch(/transition|animation|will-change/);
    expect(out).toContain(".landing-serif-text::before{content:''}");
    expect(out).not.toContain("not-in-the-shell-xyz");
    expect(out).not.toContain("9999px");
    expect(out).not.toContain("table{");
    expect(out).not.toContain("#some-other-id");
    expect(out, "the hero's own face, or it paints in a fallback and swaps").toContain("@font-face{font-family:Bodoni Moda;src:url(/fonts/b.woff2)}");
    expect(out).not.toContain("Unused Face");
    expect(out).not.toContain("@keyframes");
    expect(out, "a token read through another token stays").toContain(":root{--chain-a-xyz:var(--chain-b-xyz);--chain-b-xyz:3px}");
    expect(out, "a token nothing in the first frame reads goes (it kept the block over its byte cap)").not.toContain("--unused-token-xyz");
  });

  it("keeps only the faces whose unicode-range covers a character the first frame draws (land #5223)", () => {
    const faces = [
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/core.woff2);unicode-range:u+0000-007f}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/ext.woff2);unicode-range:u+0100-02ff}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/zw.woff2);unicode-range:u+2000-200f}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/wild.woff2);unicode-range:u+00??}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/hint.woff2);unicode-range:u+0400-04ff}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/dot.woff2);unicode-range:u+2022}",
      "@font-face{font-family:Bodoni Moda;src:url(/fonts/arrow.woff2);unicode-range:u+2192}",
      ".landing-serif-text{font-family:Bodoni Moda,serif}",
      ".landing-serif-text:after{content:'\\2022'}",
    ].join("");
    const shell = '<div id="lh-landing-shell"><p class="landing-serif-text">Hi\u200b <input placeholder="\u0416"></p></div>';
    const out = shellCriticalCss(shell, faces);
    expect(out, "ASCII text").toContain("core.woff2");
    expect(out, "a u+00?? wildcard covers ASCII too").toContain("wild.woff2");
    expect(out, "nothing drawn from latin-ext").not.toContain("ext.woff2");
    expect(out, "a zero-width character draws nothing").not.toContain("zw.woff2");
    expect(out, "a placeholder is drawn text").toContain("hint.woff2");
    expect(out, "generated content is drawn text").toContain("dot.woff2");
    expect(out).not.toContain("arrow.woff2");
    // /browse's cards carry members' titles, which the sample markup cannot list: every range stays.
    const all = shellCriticalCss([{ html: shell, htmlAttr: "" }], faces, { allRanges: true });
    for (const f of ["core", "ext", "zw", "wild", "hint", "dot", "arrow"]) expect(all, f).toContain(`/fonts/${f}.woff2`);
  });

  it("writes them with the show rule into <head>, once", () => {
    const { html } = inlineShellCss(INDEX, SHEET);
    const at = html.indexOf('<style id="lh-shell-css">');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(html.indexOf("</head>"));
    const block = html.slice(at, html.indexOf("</style>", at));
    expect(block).toContain(".landing-h1{font-size:44px}");
    expect(block).toContain("[data-lh-landing-shell] #lh-landing-shell{display:block;position:fixed;inset:0;");
    expect(() => inlineShellCss(html, SHEET)).toThrow(/already inlined/);
    expect(() => inlineShellCss("<html><head></head><body></body></html>", SHEET)).toThrow(/no #lh-landing-shell/);
  });

  it("npm run build inlines it after vite build and before the share function snapshots the shell", () => {
    const build = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.build as string;
    expect(build).toMatch(/^vite build && .*node scripts\/inline-shell-css\.mjs && node scripts\/build-og-shell\.mjs/);
  });
});
