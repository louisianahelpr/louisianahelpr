/**
 * A gift guide's first screen in the HTML (audit 11-30 High #9, adds to Q2705; Cyber Monday's Facebook traffic lands on
 * the guides). Measured before (local build, guest, Slow 4G + calibrated 4x CPU, 375): the page stayed on the boot
 * loader until the app had downloaded and run, and the first gift row drew at ~5.0-5.6 s.
 *
 * The build renders each live guide's REAL page (src/prerender/guideShells.tsx: the GiftGuides route itself, at phone
 * width) and trims it here to its top and first rows (trimGuideMarkup). scripts/prerender-static-pages.mjs keeps the
 * rules of the app sheet and the guides' own sheet that this markup uses (scripts/inline-shell-css.mjs
 * shellCriticalCss) and writes both into scripts/generated/seo-data.js. api/share.ts puts the overlay first inside
 * #boot-loader (withGuideShell) with preloads for its first photos, so a phone paints the guide's top and first gifts
 * with the HTML. src/boot/guideShellHandoff.ts moves it out of React's way before the first render, and the page drops
 * it once its own list is drawn. Phones only (the CSS hides it from 768px), signed-out visitors only.
 *
 * Guard: src/test/guideShell1130.test.ts.
 */

export const GUIDE_SHELL_ID = "lh-guide-shell";
/** Gift rows kept in the shell: a 375x812 phone shows about four under the banner; eight cover a taller phone. */
export const GUIDE_SHELL_ROWS = 8;
/** Photos preloaded from the HTML head (the rows a 375 phone shows first). */
export const GUIDE_SHELL_PRELOADS = 4;
/** Ceiling on one guide's overlay (markup + CSS), gzip bytes; the build drops the shell above it. Measured 11-30: 17.6-18.6 KB gz over the 15 guides. Not to be raised. */
export const MAX_GUIDE_SHELL_GZ = 20_000;

/**
 * Trims a rendered guide page (a DOM document holding the GiftGuides route's markup) to its first screen, in place:
 * no <style> (the overlay carries the kept rules), no desktop-only parts, no menu column or disclosures, the first
 * gift section only, its first GUIDE_SHELL_ROWS rows, and those rows' first photos loaded eagerly. Returns the kept
 * markup and the first photos' preloads, or null when the page drew no gift row. `themeRow` (Kids): the theme covers'
 * own markup, put where the page's lazy stand-in for them stands.
 */
export function trimGuideMarkup(doc, themeRow = null) {
  const root = doc.body;
  const wait = root.querySelector("[data-gift-theme-row-wait]");
  if (wait && themeRow) {
    wait.insertAdjacentHTML("afterend", themeRow);
    wait.remove();
  }
  for (const el of [...root.querySelectorAll("style, script, noscript, footer")]) el.remove();
  // The public header (a phone hides it: max-[767px]:hidden) and anything else a phone does not draw.
  for (const el of [...root.querySelectorAll('[class*="max-[767px]:hidden"]')]) el.remove();
  const page = root.querySelector("[data-gift-guides]");
  const main = page?.querySelector(".gg-main");
  if (!page || !main) return null;
  for (const el of [...page.querySelectorAll(".gg-layout > :not(.gg-main)")]) el.remove();
  const rows = [...main.querySelectorAll("[data-gift-pick]")];
  if (rows.length === 0) return null;
  const firstSection = rows[0].closest("section") ?? rows[0].parentElement;
  // Everything after the first gift section in the page column goes.
  let cut = false;
  for (const el of [...main.querySelectorAll("*")]) {
    if (!el.isConnected) continue;
    if (el === firstSection) { cut = true; continue; }
    if (cut && !firstSection.contains(el) && !el.contains(firstSection)) el.remove();
  }
  for (const li of rows.slice(GUIDE_SHELL_ROWS)) li.remove();
  const preloads = [];
  for (const img of [...main.querySelectorAll("[data-gift-pick] img")].slice(0, GUIDE_SHELL_PRELOADS)) {
    img.setAttribute("loading", "eager");
    img.setAttribute("fetchpriority", "high");
    preloads.push({ href: img.getAttribute("src"), srcset: img.getAttribute("srcset") ?? "", sizes: img.getAttribute("sizes") ?? "" });
  }
  // A dev-server asset path never reaches a visitor (the build's own files are hashed): drop such an image.
  for (const img of [...root.querySelectorAll('img[src^="/src/"]')]) img.remove();
  // No ids in the overlay: the app's page draws the same ones, and a #link must find the app's.
  for (const el of [...root.querySelectorAll("[id]")]) el.removeAttribute("id");
  return { html: root.innerHTML, preloads };
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The overlay: fixed over the boot loader, inert (a tap waits for the real page), phones only, its own rules inside. */
export function guideShellOverlay(markup, css) {
  return (
    `<div id="${GUIDE_SHELL_ID}" inert aria-hidden="true" style="position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:#fff;text-align:left">` +
    `<style>${css}@media (min-width:768px){#${GUIDE_SHELL_ID}{display:none!important}}@media (max-width:767px){#boot-loader>.boot-stack,#boot-loader>.boot-foot{display:none}}</style>${markup}</div>`
  );
}

/**
 * Audit 12-1 #169: the shell draws the guide's own <h1> (its banner title), and the pre-JS body (#seo-page,
 * src/lib/seoBodies.mjs) drew a second one, so the served HTML held two. With a shell on the page, the body's first
 * <h1> becomes an <h2>: one H1 per guide page. A page with no shell keeps the body's H1 (its only one).
 */
export function seoBodyHeadingAsH2(html) {
  const start = html.indexOf('<main id="seo-page"');
  if (start < 0) return html;
  const open = html.indexOf("<h1>", start);
  const close = open < 0 ? -1 : html.indexOf("</h1>", open);
  const end = html.indexOf("</main>", start);
  if (open < 0 || close < 0 || (end >= 0 && close > end)) return html;
  return `${html.slice(0, open)}<h2>${html.slice(open + 4, close)}</h2>${html.slice(close + 5)}`;
}

/**
 * `html` (the page api/share.ts serves) with the guide's overlay first inside #boot-loader and its first photos
 * preloaded from <head>. No shell, no CSS, or no boot loader: the page as it was.
 */
export function withGuideShell(html, shell, css) {
  if (!shell || typeof shell.html !== "string" || !shell.html || typeof css !== "string" || !css) return html;
  if (!/<div\s+id="boot-loader"[^>]*>/.test(html)) return html;
  const overlaid = html.replace(/<div\s+id="boot-loader"[^>]*>/, (open) => `${open}${guideShellOverlay(shell.html, css)}`);
  const page = /<h1[\s>]/.test(shell.html) ? seoBodyHeadingAsH2(overlaid) : overlaid;
  const links = (shell.preloads ?? [])
    .filter((p) => p && p.href)
    .map((p) => `<link rel="preload" as="image" href="${esc(p.href)}"${p.srcset ? ` imagesrcset="${esc(p.srcset)}"` : ""}${p.sizes ? ` imagesizes="${esc(p.sizes)}"` : ""} fetchpriority="high" data-lh-page-preload="">`)
    .join("");
  return links ? page.replace("</head>", () => `${links}</head>`) : page;
}
