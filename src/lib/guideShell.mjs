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
  stripForShell(root);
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
  finishShell(root);
  return { html: root.innerHTML, preloads };
}

/**
 * The first half of every shell's trim (guide, deals day, hub; audit 12-1: one place, so a fix to the shared steps is
 * made once): no <style> (the overlay carries the kept rules), scripts or footer, and no public header or anything
 * else a phone does not draw (max-[767px]:hidden).
 */
function stripForShell(root) {
  for (const el of [...root.querySelectorAll("style, script, noscript, footer")]) el.remove();
  for (const el of [...root.querySelectorAll('[class*="max-[767px]:hidden"]')]) el.remove();
}

/** The last half of every shell's trim (see stripForShell). */
function finishShell(root) {
  // A dev-server asset path never reaches a visitor (the build's own files are hashed): drop such an image.
  for (const img of [...root.querySelectorAll('img[src^="/src/"]')]) img.remove();
  // No ids in the overlay: the app's page draws the same ones, and a #link must find the app's.
  for (const el of [...root.querySelectorAll("[id]")]) el.removeAttribute("id");
  // Audit 12-1 #26: the overlay is live (it scrolls, and a gift opens its store: its links are plain links), but its
  // buttons (heart, search, Share, the menu) have no app behind them yet, so they say so: disabled until the page's own.
  disableButtons(root);
}

/** Audit 12-1 #26: a shell's buttons have no app behind them yet; they are disabled (drawn dimmed) until the page's own. */
function disableButtons(root) {
  for (const b of [...root.querySelectorAll("button")]) {
    b.setAttribute("disabled", "");
    b.setAttribute("aria-disabled", "true");
  }
}

/** The page's menu column and disclosures (everything in the layout beside the page column), as trimGuideMarkup drops them. */
function dropMenuColumn(page) {
  for (const el of [...page.querySelectorAll(".gg-layout > *")]) if (!el.classList.contains("gg-main")) el.remove();
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The overlay: fixed over the boot loader, phones only, its own rules inside. Audit 12-1 #26: it was inert with
 * overflow:hidden, so for the 4-5 s until the app's list drew (Slow 4G) the page did not scroll and a gift did not
 * open. Now it scrolls on its own (src/boot/guideShellDrop.ts carries the scroll over to the page) and its links work;
 * its buttons are disabled and drawn dimmed until the page's own replace them.
 */
export function guideShellOverlay(markup, css) {
  return (
    `<div id="${GUIDE_SHELL_ID}" style="position:fixed;inset:0;z-index:2147483000;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:#fff;text-align:left">` +
    `<style>${css}#${GUIDE_SHELL_ID} button[disabled]{opacity:.55;cursor:progress}@media (min-width:768px){#${GUIDE_SHELL_ID}{display:none!important}}@media (max-width:767px){#boot-loader>.boot-stack,#boot-loader>.boot-foot{display:none}}</style>${markup}</div>`
  );
}

/**
 * UI-09 (audit 12-25): the shell is drawn at build time, so a card with an end date (`data-lh-until`, the last-minute card)
 * outlived it until the next deploy: the page opened with the card, the app took it out and everything jumped up. Its
 * <aside> is left out here, when the page is served. An unreadable date keeps the card, as the build drew it.
 */
export function withoutEndedCards(markup, now) {
  return markup.replace(/<aside\b[^>]*\bdata-lh-until="([^"]*)"[^>]*>[\s\S]*?<\/aside>/g, (card, until) => (Date.parse(until) <= now ? "" : card));
}

/**
 * `html` (the page api/share.ts serves) with the guide's overlay first inside #boot-loader and its first photos
 * preloaded from <head>. No shell, no CSS, or no boot loader: the page as it was.
 */
export function withGuideShell(html, shell, sharedCss, now = Date.now()) {
  // Audit 12-1 #27: a page with its own rules (the hub) carries them; the guides share one sheet.
  const css = shell && typeof shell.css === "string" && shell.css ? shell.css : sharedCss;
  if (!shell || typeof shell.html !== "string" || !shell.html || typeof css !== "string" || !css) return html;
  if (!/<div\s+id="boot-loader"[^>]*>/.test(html)) return html;
  const markup = withoutEndedCards(shell.html, now);
  const page = html.replace(/<div\s+id="boot-loader"[^>]*>/, (open) => `${open}${guideShellOverlay(markup, css)}`);
  const links = (shell.preloads ?? [])
    .filter((p) => p && p.href)
    .map((p) => `<link rel="preload" as="image" href="${esc(p.href)}"${p.srcset ? ` imagesrcset="${esc(p.srcset)}"` : ""}${p.sizes ? ` imagesizes="${esc(p.sizes)}"` : ""} fetchpriority="high" data-lh-page-preload="">`)
    .join("");
  return links ? page.replace("</head>", () => `${links}</head>`) : page;
}

/**
 * Audit 12-1 #16: a deals day's first screen (Holiday Deals, /gift-guides/cyber-monday). Measured before (www, Slow 4G
 * + calibrated 4x CPU, 375): the boot loader from 1.0 to 2.5 s, then a WHITE screen from about 3.0 to 4.5 s, the banner
 * at about 5 s. The cards change every day (each deal has its own dates), so the shell keeps the page's top only: the
 * same trim as a guide's (no styles, desktop-only parts, menu column, footer or ids; buttons disabled), down to the
 * page column's header and banner and the page's own loading line, nothing of the deals list. GiftGuides drops it on
 * its first render (a deals day is not a catalog guide), which draws the same top, so there is no white gap.
 * Returns the kept markup, or null when the page drew no deals page.
 */
export function trimDealsMarkup(doc) {
  const root = doc.body;
  stripForShell(root);
  const page = root.querySelector("[data-gift-guides]");
  const main = page?.querySelector(".gg-main");
  if (!page || !main || !main.querySelector("[data-gift-deals-loading]")) return null;
  dropMenuColumn(page);
  finishShell(root);
  return { html: root.innerHTML, preloads: [] };
}

/** The hub's key in the build's shell pages (no guide has this slug: slugs are lowercase words and dashes). */
export const HUB_SHELL_KEY = "_hub";
/** Top 10 rows kept in the hub's shell: a 375x812 phone shows the tiles and about three under them; six cover a taller one. */
export const HUB_SHELL_ROWS = 6;
/** Top 10 photos preloaded from the HTML head (the tile covers are already eager in the markup). */
export const HUB_SHELL_PRELOADS = 3;

/**
 * Audit 12-1 #27: the hub's first screen (/gift-guides, where pins and posts send people). Measured before (www, Slow
 * 4G + 4x CPU, 375): the boot loader until about 3 s, a blank white 'Loading...' screen at about 4.5 s, content at
 * about 6 s. The same trim as a guide's, down to the header, the greeting, the three guide tiles and the first
 * HUB_SHELL_ROWS of the Top 10 (their first photos eager and preloaded); everything after the Top 10 goes.
 * GiftGuides drops it once its own Top 10 is drawn. Returns null when the page drew no Top 10 row.
 * `greetAfter`: the greeting's words once its last day is past (hubShellOn), kept with the shell.
 */
export function trimHubMarkup(doc, greetAfter = null) {
  const root = doc.body;
  stripForShell(root);
  const page = root.querySelector("[data-gift-guides]");
  const landing = page?.querySelector("[data-gift-landing]");
  const top = landing?.querySelector("[data-gift-top10]");
  const rows = top ? [...top.querySelectorAll("[data-gift-pick]")] : [];
  if (!page || !landing || !top || rows.length === 0) return null;
  dropMenuColumn(page);
  // Everything after the Top 10 in the page column goes.
  let cut = false;
  for (const el of [...page.querySelectorAll("*")]) {
    if (!el.isConnected) continue;
    if (el === top) { cut = true; continue; }
    if (cut && !top.contains(el) && !el.contains(top)) el.remove();
  }
  for (const li of rows.slice(HUB_SHELL_ROWS)) li.remove();
  const preloads = [];
  for (const img of [...top.querySelectorAll("[data-gift-pick] img")].slice(0, HUB_SHELL_PRELOADS)) {
    img.setAttribute("loading", "eager");
    img.setAttribute("fetchpriority", "high");
    preloads.push({ href: img.getAttribute("src"), srcset: img.getAttribute("srcset") ?? "", sizes: img.getAttribute("sizes") ?? "" });
  }
  finishShell(root);
  return { html: root.innerHTML, preloads, ...(greetAfter ? { greetAfter } : {}) };
}

/**
 * The hub's shell as it reads on `today` (Louisiana, YYYY-MM-DD). The build draws the greeting once, so without this a
 * phone would see "Happy holidays" first from January 1 until the next deploy (NEW-09, audit 12-25).
 */
export function hubShellOn(shell, today) {
  const after = shell?.greetAfter;
  if (!after || today <= after.lastDay) return shell;
  const put = (html, cls, words) => html.replace(new RegExp(`(<p class="${cls}">)[^<]*(</p>)`), (_, open, close) => `${open}${esc(words)}${close}`);
  return { ...shell, html: put(put(shell.html, "gg-greet-h", after.title), "gg-greet-p", after.line) };
}
