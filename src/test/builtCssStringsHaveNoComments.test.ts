/**
 * Land #5221 (2026-12-09): the built gift guide look ships without its CSS comments. GIFT_GUIDES_CSS is one template
 * string, and a comment inside a string is string text the minifier keeps: its 81 rule histories were 23.8 KB raw of
 * the 76 KB file on every /gift-guides/:slug visit, and the Q178 critical-path budget went red (322 KB gzip against
 * 306 + 5%). scripts/perf/stripCssStringComments.mjs blanks them in the build (vite.config.ts
 * css-string-strip-comments); the source keeps them.
 *
 * The class: a build that ships CSS-string comments again (the plugin unwired, a listed module renamed, or the strip
 * missing some), or a strip that changes a rule or moves a line.
 *   (a) vite.config.ts registers a build transform that returns stripCssStringComments(code, id) for listed modules;
 *   (b) on every listed module: there were comments to strip (floor), none is left in the string, every line keeps its
 *       number, and with comments taken out of both sides the CSS is unchanged;
 *   (c) a listed module that no longer exports a `*_CSS` string, or interpolates one, is an error, not a no-op.
 *
 * @mutate vite.config.ts | (isCssStringModule(id) ? { code: stripCssStringComments(code, id), map: null } : null) | (isCssStringModule(id) ? { code, map: null } : null)
 * @mutate scripts/perf/stripCssStringComments.mjs | return open + body.replace(CSS_COMMENT, (comment) => comment.replace(/[^\n]/g, "")) + close; | return open + body + close;
 * @mutate scripts/perf/stripCssStringComments.mjs | return open + body.replace(CSS_COMMENT, (comment) => comment.replace(/[^\n]/g, "")) + close; | return open + body.replace(CSS_COMMENT, "") + close;
 * @mutate scripts/perf/stripCssStringComments.mjs |   if (strings === 0) throw | if (false) throw
 * @mutate scripts/perf/stripCssStringComments.mjs | return CSS_STRING_MODULES.some((m) => file.endsWith(`/${m}`)); | return false;
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { CSS_STRING_MODULES, isCssStringModule, stripCssStringComments } from "../../scripts/perf/stripCssStringComments.mjs";

const CSS_STRING = /export const [A-Z][A-Z0-9_]*_CSS = `([^`]*)`/g;
const cssStrings = (code: string) => [...code.matchAll(CSS_STRING)].map((m) => m[1]);
/** The CSS with each comment taken out, found by index (a CSS string holds no JS, so no quote can hide a comment start). */
const dropComments = (css: string) => {
  let out = "";
  let at = 0;
  for (let open = css.indexOf("/*"); open >= 0; open = css.indexOf("/*", at)) {
    out += css.slice(at, open);
    at = css.indexOf("*/", open + 2) + 2;
  }
  return out + css.slice(at);
};
const commentCount = (css: string) => css.split("/*").length - 1;

describe("the built CSS-in-a-string modules carry no CSS comments (land #5221)", () => {
  it("(a) vite.config.ts strips them in a build-time transform of the listed modules", () => {
    const cfg = blankComments(readFileSync(resolve("vite.config.ts"), "utf8"));
    const plugin = cfg.slice(cfg.indexOf('name: "css-string-strip-comments"'));
    expect(cfg).toContain('import { isCssStringModule, stripCssStringComments } from "./scripts/perf/stripCssStringComments.mjs"');
    expect(plugin.slice(0, 400)).toMatch(
      /apply: "build",\s*enforce: "pre",\s*transform: \(code: string, id: string\) => \(isCssStringModule\(id\) \? \{ code: stripCssStringComments\(code, id\), map: null \} : null\)/,
    );
  });

  it("(b) every listed module: comments gone from its CSS, lines and rules unchanged", () => {
    expect(CSS_STRING_MODULES.length).toBeGreaterThan(0);
    for (const file of CSS_STRING_MODULES) {
      expect(existsSync(resolve(file)), file).toBe(true);
      expect(isCssStringModule(`${resolve(file)}?v=1`), file).toBe(true);
      const source = readFileSync(resolve(file), "utf8");
      const out = stripCssStringComments(source, file);
      const before = cssStrings(source);
      const after = cssStrings(out);
      // Inventory floor: the module documents its rules in comments; a strip with nothing to strip proves nothing.
      expect(commentCount(before.join("")), file).toBeGreaterThan(20);
      expect(commentCount(after.join("")), file).toBe(0);
      expect(out.split("\n").length, file).toBe(source.split("\n").length);
      expect(after.map((css) => css.replace(/\s+/g, ""))).toEqual(before.map((css) => dropComments(css).replace(/\s+/g, "")));
      expect(out.length, file).toBeLessThan(source.length);
    }
    expect(isCssStringModule("/repo/src/pages/info/giftGuides/GiftGuideView.tsx")).toBe(false);
  });

  it("(c) a module with no *_CSS string, or an interpolated one, throws", () => {
    expect(() => stripCssStringComments("export const x = 1;\n", "x.ts")).toThrow(/exports no/);
    expect(() => stripCssStringComments("export const A_CSS = `.a{color:${c}}`;\n", "a.ts")).toThrow(/interpolated/);
    expect(stripCssStringComments("export const A_CSS = `\n/* why\n   two */\n.a{b:c}/* x */\n`;\n")).toBe("export const A_CSS = `\n\n\n.a{b:c}\n`;\n");
  });
});
