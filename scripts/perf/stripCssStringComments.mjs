/**
 * Drop the CSS comments from the BUILT copy of a CSS-in-a-string module (land #5221, 2026-12-09).
 *
 * The gift guide look ships as one template string (GIFT_GUIDES_CSS in giftGuidesStyles.ts), and its comments are
 * the history of each rule (who asked, what it measured). The minifier strips JS comments but a comment INSIDE a
 * string is string text, so every visitor to /gift-guides/:slug downloaded all 81 of them: 23.8 KB raw of a 76 KB
 * file, ahead of the guide's first frame (the Q178 critical-path budget went red at 322 KB gzip of 306 + 5%).
 * The source keeps them; the build drops them.
 *
 * Only `export const NAME_CSS = \`...\`` strings with no `${` are touched, and each comment is replaced by the
 * newlines it spanned, so every line keeps its number (the transform returns no new source map). A listed module
 * with no such string is an error, not a quiet no-op.
 *
 * Guard: src/test/builtCssStringsHaveNoComments.test.ts.
 */

/** The CSS-in-a-string modules on a budgeted critical path, from the repo root. */
export const CSS_STRING_MODULES = ["src/pages/info/giftGuides/giftGuidesStyles.ts"];

const CSS_STRING = /(export const [A-Z][A-Z0-9_]*_CSS = `)([^`]*)(`)/g;
const CSS_COMMENT = /\/\*[\s\S]*?\*\//g;

/** The module's source with every comment inside its exported `*_CSS` strings blanked to its own newlines. */
export function stripCssStringComments(code, id = "module") {
  let strings = 0;
  const out = code.replace(CSS_STRING, (_, open, body, close) => {
    if (body.includes("${")) throw new Error(`stripCssStringComments: ${id} has an interpolated _CSS string`);
    strings += 1;
    return open + body.replace(CSS_COMMENT, (comment) => comment.replace(/[^\n]/g, "")) + close;
  });
  if (strings === 0) throw new Error(`stripCssStringComments: ${id} exports no \`*_CSS = \\\`...\\\`\` string`);
  return out;
}

/** Whether a Vite module id is one of CSS_STRING_MODULES. */
export function isCssStringModule(id) {
  const file = id.split("?")[0].replace(/\\/g, "/");
  return CSS_STRING_MODULES.some((m) => file.endsWith(`/${m}`));
}
