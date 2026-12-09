#!/usr/bin/env node
/**
 * Q2705 (Slow 4G first frame; lead 11-05: "A+B now"): put the CSS that the HTML-drawn first screen needs INTO
 * dist/index.html, so that screen paints with the HTML instead of waiting on the app stylesheet.
 *
 * index.html's #lh-landing-shell (B100) is the guest landing's top bar and LOCKED hero, drawn by the HTML. Until now it
 * was shown only by the app stylesheet (src/index.css, `[data-lh-landing-shell] #lh-landing-shell`), which loads
 * without blocking (vite.config.ts html-async-entry-css). On Slow 4G that sheet (~40 KB gz) shares the 180 KB/s link
 * with the boot JavaScript, so the shell painted at ~2.1 s live although the HTML is in at ~0.9 s.
 *
 * This step reads the built sheet, keeps only the rules whose selector matches something in the first-frame page (the
 * shell inside the boot document, <html> marked as index.html marks it; :hover/:focus and pseudo-elements read as their
 * element), plus the @font-face of every family those rules name, and writes them, with
 * the shell's show rule, into a <style id="lh-shell-css"> in <head>. They are the app's own compiled rules, in the
 * app's own order, so the shell looks exactly as it did; the full sheet still loads as before and repeats them.
 *
 * Wired into `npm run build` after `vite build` and before build-og-shell.mjs, so api/share.ts serves the same head.
 * Guard: src/test/shellCriticalCss.test.ts.
 *
 *   node scripts/inline-shell-css.mjs            # rewrite dist/index.html
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { JSDOM } from "jsdom";
import { BROWSE_SHELL_SHOW_RULE, browseShellHtml } from "../src/lib/browseShellCards.mjs";
import { JOB_CATEGORY_TINT_NAMES } from "../src/lib/jobCategoryTint.mjs";

export const SHELL_START = '<div id="lh-landing-shell"';
export const SHELL_END = '<span data-lh-shell="end" hidden></span>';
export const STYLE_ID = "lh-shell-css";
const FIXED = "{display:block;position:fixed;inset:0;z-index:2147483000;overflow:hidden}";
/** The show rule that src/index.css also carries; inline it too, or the inlined rules style a hidden block. */
export const SHOW_RULE = `[data-lh-landing-shell] #lh-landing-shell${FIXED}`;
/**
 * Every HTML-drawn first screen in index.html (Q2705 A): its block id, the attribute index.html's inline scripts set
 * on <html> when it is shown, and its show rule (src/index.css carries the same rules). The landing comes first and
 * must be there; the /login and /signup shells (src/test/authShellsMatchPages.test.tsx) are read when present.
 */
/** What index.html's guest /declutter script draws into a photo slot (same classes; src/boot/guestDeclutterEarly.test.ts). */
export const DECLUTTER_PHOTO_MARKUP =
  '<div class="relative overflow-hidden aspect-[3/4] w-full rounded-2xl bg-photo-empty lg:aspect-square"><img class="relative h-full w-full object-cover"></div>';
/** src/index.css carries the same rule (src/boot/memberDeclutterEarly.test.ts holds the two equal). */
export const DECLUTTER_GUEST_JOIN_RULE = "@media (max-width:899px){[data-lh-declutter-guest] #lh-declutter-shell [data-lh-guest-join]{display:block!important}}";
/** F153 (11-09): src/index.css carries the same rule. A guest has no section tabs, so the member tab bones hide. */
export const DECLUTTER_GUEST_NO_TABS_RULE = "[data-lh-declutter-guest] #lh-declutter-shell [data-lh-member-tabs]{display:none!important}";
/**
 * Q2784 (11-15): a guest's /declutter wears the public frame, so the guest's copy of the skeleton sits below the
 * public header's height, on its 20px gutters, and its sign-up line has no H. Review 12-03: phone-web guest Declutter
 * has no tab row (site bar, owner 11-27), so the row's bones hide too. src/index.css carries the same rule.
 */
export const DECLUTTER_GUEST_FRAME_RULE =
  "@media (max-width:899px){[data-lh-declutter-guest] #lh-declutter-shell .app-shell-frame{top:calc(max(env(safe-area-inset-top,0px),0.25rem) + 3.5rem)!important;padding-top:.5rem!important}[data-lh-declutter-guest] #lh-declutter-shell .container{padding-left:1.25rem!important;padding-right:1.25rem!important}[data-lh-declutter-guest] #lh-declutter-shell [data-app-page-scroll]{padding-top:.5rem!important}[data-lh-declutter-guest] #lh-declutter-shell [data-guest-brand]{display:none!important}[data-lh-declutter-guest] #lh-declutter-shell [data-declutter-switch-bones]{display:none!important}}";
export const SHELLS = [
  { id: "lh-landing-shell", htmlAttr: 'data-lh-landing-shell=""', show: SHOW_RULE },
  { id: "lh-login-shell", htmlAttr: 'data-lh-auth-shell="login"', show: `[data-lh-auth-shell="login"] #lh-login-shell${FIXED}` },
  { id: "lh-signup-shell", htmlAttr: 'data-lh-auth-shell="signup"', show: `[data-lh-auth-shell="signup"] #lh-signup-shell${FIXED}` },
  // Q2705 B: a signed-in phone's /home (src/test/homeShellMatchesSkeleton.test.tsx). No greeting drawn into it since
  // owner 11-14 (a phone's Home has none), so it carries no extra markup.
  { id: "lh-home-shell", htmlAttr: 'data-lh-app-shell="home"', show: `[data-lh-app-shell="home"] #lh-home-shell${FIXED}` },
  // Q2705 B: and its /jobs (src/test/jobsShellMatchesSkeleton.test.tsx).
  { id: "lh-jobs-shell", htmlAttr: 'data-lh-app-shell="jobs"', show: `[data-lh-app-shell="jobs"] #lh-jobs-shell${FIXED}` },
  // Q2705 B: its /messages and /declutter (src/test/messagesDeclutterShellsMatchSkeletons.test.tsx).
  { id: "lh-messages-shell", htmlAttr: 'data-lh-app-shell="messages"', show: `[data-lh-app-shell="messages"] #lh-messages-shell${FIXED}` },
  // Q2705 (11-08): a guest's /declutter shell gets the first card photos drawn into its photo slots by index.html's
  // inline script (src/boot/guestDeclutterEarly.test.ts), so those <img>s and their bare tiles count as markup.
  // Q2705 (11-09): a guest's copy also shows the sign-up line Browse draws above the cards (hidden in the markup;
  // index.html's guest script marks <html> data-lh-declutter-guest), so the drawn photos sit where Browse's land.
  { id: "lh-declutter-shell", htmlAttr: 'data-lh-app-shell="declutter"', show: `[data-lh-app-shell="declutter"] #lh-declutter-shell${FIXED}${DECLUTTER_GUEST_JOIN_RULE}${DECLUTTER_GUEST_NO_TABS_RULE}${DECLUTTER_GUEST_FRAME_RULE}`, extra: DECLUTTER_PHOTO_MARKUP },
];
/**
 * Ceiling on the inlined block, gzip bytes; the build fails above it. This is a cap on what every page's HTML
 * carries; not raised (lead 11-05). The landing alone measured 8,113 B on the 2026-11-05 build of c477530839; with
 * the /login and /signup shells it was 9,888 B, and dropping the tokens no kept rule reads brought all three to 7,730 B
 * (2026-11-05 build of 8acdf7446d + this change).
 */
export const MAX_INLINE_BYTES = 8_500;

/** The markup of the shell with this id in `html` (start of its div up to its end marker), or null when absent. */
export function shellBlock(html, id) {
  const a = html.indexOf(`<div id="${id}"`);
  if (a < 0) return null;
  const b = html.indexOf(SHELL_END, a);
  return b < 0 ? null : html.slice(a, b);
}

/** Classes, ids and element names the shell markup uses (the test's inventory of what the shell is made of). */
export function shellVocabulary(shellHtml) {
  const classes = new Set();
  for (const m of shellHtml.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (c) classes.add(decodeEntities(c));
  const ids = new Set([...shellHtml.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]));
  const tags = new Set([...shellHtml.matchAll(/<([a-z][a-z0-9-]*)/g)].map((m) => m[1]));
  return { classes, ids, tags };
}

function decodeEntities(s) {
  // &amp; last, so "&amp;lt;" decodes once to "&lt;", never twice to "<" (CodeQL js/double-escaping).
  return s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

// A first frame has no hover, focus or press, and a pseudo-element hangs off a real element: match each selector with
// those taken out, so ".x:hover" and ".x::before" are kept exactly when ".x" is on the page.
const PSEUDO_ELEMENT = /::?(?:before|after|placeholder|selection|marker|backdrop|file-selector-button|first-line|first-letter|-webkit-[\w-]+|-moz-[\w-]+|-ms-[\w-]+)(?![\w-])/g;
const DYNAMIC = /:(?:hover|focus|focus-visible|focus-within|active|visited|target|autofill)(?![\w-])/g;

/**
 * The page at its first frame: the shell inside the boot document, with <html> marked the way index.html's inline
 * scripts mark it for a guest on "/" (data-lh-landing-shell), once per theme.
 */
export function shellDocuments(shellHtml, htmlAttr = SHELLS[0].htmlAttr) {
  return ["light", "dark"].map(
    (theme) =>
      new JSDOM(`<!doctype html><html lang="en" data-theme="${theme}" ${htmlAttr}><head></head><body><div id="root"></div>${shellHtml}</div></body></html>`).window.document,
  );
}

/** True when one selector matches something in the first-frame page, in either theme. */
export function selectorNeeded(sel, docs) {
  const base = sel.replace(PSEUDO_ELEMENT, "").replace(DYNAMIC, "").trim().replace(/[>+~]\s*$/, "").trim() || "*";
  for (const doc of docs) {
    try {
      if (doc.querySelector(base)) return true;
    } catch {
      // A selector the DOM engine cannot parse (a vendor pseudo-class): keep it rather than lose a rule the browser applies.
      return true;
    }
  }
  return false;
}

/**
 * Characters that draw nothing (zero-width and format characters, the soft hyphen): no face is needed for them. The
 * job row bones use U+200B to give a line box its height (JobCardSkeleton); that height comes from the element's own
 * font (its first available font, the one covering U+0020), not from the face a zero-width character would use.
 */
const DRAWS_NOTHING = /[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/u;

/**
 * Every character a first frame can draw: the shells' text, the text an input or image shows from its attributes
 * (placeholder, value, alt), and the generated content of the kept rules (`content: "…"`). U+0020 always counts: the
 * face that covers the space is the one that sets a line's metrics.
 */
export function drawnCodePoints(shells, root) {
  const cps = new Set([0x20]);
  const add = (text) => { for (const ch of text ?? "") if (!DRAWS_NOTHING.test(ch)) cps.add(ch.codePointAt(0)); };
  for (const s of shells) {
    const doc = new JSDOM(`<!doctype html><body>${s.html}</body>`).window.document;
    add(doc.body.textContent);
    for (const el of doc.querySelectorAll("[placeholder],[value],[alt]")) {
      add(el.getAttribute("placeholder"));
      add(el.getAttribute("value"));
      add(el.getAttribute("alt"));
    }
  }
  root?.walkDecls("content", (d) => {
    for (const m of d.value.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)) {
      add((m[1] ?? m[2]).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))));
    }
  });
  return cps;
}

/** True when a CSS unicode-range ("u+0000-007f,u+00??,u+2026") covers one of the code points. */
export function rangeCoversAny(range, cps) {
  const spans = range.split(",").map((part) => {
    const t = part.trim().toLowerCase().replace(/^u\+/, "");
    if (t.includes("?")) return [parseInt(t.replace(/\?/g, "0"), 16), parseInt(t.replace(/\?/g, "f"), 16)];
    const [a, b] = t.split("-");
    return [parseInt(a, 16), parseInt(b ?? a, 16)];
  });
  return [...cps].some((cp) => spans.some(([a, b]) => cp >= a && cp <= b));
}

/**
 * The subset of `css` the shell markup needs, in source order. `shellHtml` is one shell's markup (the landing), or a
 * list of { html, htmlAttr } for several shells: a rule is kept when it matches in any of their first frames.
 */
export function shellCriticalCss(shellHtml, css, { allRanges = false } = {}) {
  const shells = typeof shellHtml === "string" ? [{ html: shellHtml, htmlAttr: SHELLS[0].htmlAttr }] : shellHtml;
  const docs = shells.flatMap((s) => shellDocuments(s.html, s.htmlAttr));
  const root = postcss.parse(css);
  root.walkAtRules((at) => {
    // Animations are not part of a first frame.
    if (/keyframes$/.test(at.name)) at.remove();
  });
  // A first frame has no hover, focus or press (the trim plan, Q2705 B): a selector that needs one is dropped here
  // (".x" stays, ".x:hover" goes); the full app sheet brings it back when it arrives, before anyone can use it.
  // Inside :not() it is the other way round: ".x:not(:focus-visible)" applies at first frame, so it is judged as before.
  const dynamic = (s) => new RegExp(DYNAMIC.source).test(s.replace(/:not\([^()]*\)/g, ""));
  root.walkRules((rule) => {
    const keep = rule.selectors.filter((s) => !dynamic(s) && selectorNeeded(s, docs));
    if (keep.length === 0) rule.remove();
    else rule.selectors = keep;
  });
  // Nor motion: with the @keyframes gone an animation draws nothing, and a transition only acts on a later change.
  root.walkDecls(/^(?:-webkit-)?(?:transition|animation)(?:-[\w-]+)?$|^will-change$/, (d) => d.remove());
  // The @font-face of every family a kept rule names stays: without it the hero paints in a fallback face and
  // swaps when the app sheet arrives (measured 11-05 without it: LCP 1972 -> 3408 ms, CLS 0 -> 0.2254, one run).
  const families = new Set();
  root.walkDecls(/^font-family$/, (d) => {
    if (d.parent?.type === "atrule") return;
    for (const f of d.value.split(",")) families.add(f.trim().replace(/^["']|["']$/g, "").toLowerCase());
  });
  // And of those, only the faces whose unicode-range covers a character the first frame draws (land #5223, 12-09):
  // Montserrat's latin-ext and latin-rest subsets (eight faces, ~290 B gz) were inlined for shells that draw neither,
  // and the inlined block is capped (MAX_INLINE_BYTES). A face with no unicode-range covers everything and stays.
  // `allRanges` keeps them all, for markup whose real text is not the sample's (/browse's cards draw members' titles).
  const drawn = allRanges ? null : drawnCodePoints(shells, root);
  root.walkAtRules("font-face", (at) => {
    let fam = "";
    let range = null;
    at.walkDecls("font-family", (d) => { fam = d.value.trim().replace(/^["']|["']$/g, "").toLowerCase(); });
    at.walkDecls("unicode-range", (d) => { range = d.value; });
    if (!families.has(fam)) at.remove();
    if (drawn !== null && range !== null && !rangeCoversAny(range, drawn)) at.remove();
  });
  // A custom property no kept declaration and no shell style="" reads (directly or through another property) is not
  // part of the first frame: the token blocks (:root, [data-theme=dark]) carry hundreds the shells never use. The full
  // sheet still defines every one when it arrives.
  const used = new Set();
  const refs = (v) => [...v.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
  for (const s of shells) for (const n of refs(s.html)) used.add(n);
  const custom = new Map();
  root.walkDecls((d) => {
    if (d.prop.startsWith("--")) {
      if (!custom.has(d.prop)) custom.set(d.prop, []);
      custom.get(d.prop).push(d.value);
    } else for (const n of refs(d.value)) used.add(n);
  });
  for (const queue = [...used]; queue.length; ) {
    for (const v of custom.get(queue.pop()) ?? []) for (const n of refs(v)) if (!used.has(n)) { used.add(n); queue.push(n); }
  }
  root.walkDecls((d) => { if (d.prop.startsWith("--") && !used.has(d.prop)) d.remove(); });
  root.walkRules((rule) => { if (rule.nodes.length === 0) rule.remove(); });
  // Drop at-rules left empty (twice: an @media inside an emptied @supports).
  for (let i = 0; i < 2; i++) root.walkAtRules((at) => { if (at.nodes && at.nodes.length === 0) at.remove(); });
  return root.toString().replace(/\n+/g, "");
}

/** index.html with every present shell's critical CSS and show rule in <head>. */
export function inlineShellCss(html, css) {
  if (shellBlock(html, SHELLS[0].id) === null) throw new Error("inline-shell-css: index.html has no #lh-landing-shell block");
  if (html.includes(`<style id="${STYLE_ID}">`)) throw new Error("inline-shell-css: already inlined (run once per build)");
  const present = SHELLS.map((s) => ({ ...s, html: shellBlock(html, s.id) }))
    .filter((s) => s.html !== null)
    .map((s) => (s.extra ? { ...s, html: s.html + s.extra } : s));
  const critical = shellCriticalCss(present, css);
  const block = `<style id="${STYLE_ID}">${critical}${present.map((s) => s.show).join("")}</style>`;
  const head = html.indexOf("</head>");
  if (head < 0) throw new Error("inline-shell-css: no </head>");
  // BEFORE the app stylesheet, never after it (live 11-05: the desktop rail vanished on every page). The block is a
  // subset of that sheet, so the sheet must come LATER and repeat every rule in its own order. Placed after it, the
  // block's `.hidden{display:none}` (the landing and auth shells use `hidden`) out-ranked the sheet's
  // `@media (min-width:1024px){.lg\:flex{display:flex}}`, so the rail (`hidden lg:flex`) stayed display:none.
  // Guard: src/test/inlineShellCssBeforeAppSheet.test.ts.
  const sheet = html.indexOf('<link rel="stylesheet" href="/assets/');
  const at = sheet >= 0 && sheet < head ? sheet : head;
  return { html: html.slice(0, at) + block + html.slice(at), bytes: block.length };
}

/**
 * /browse's server-drawn overlay (api/share.ts, src/lib/browseShellCards.mjs) is not in index.html, so its rules are
 * built here from its own markup (one card, and the empty feed, each with the footer) and written beside the build for
 * api/share.ts (via scripts/build-og-shell.mjs) and the lab's dist server to put into /browse's inlined block
 * (withBrowseShellCss). Measured 2026-11-14: about 5,450 B gz, against the 8,231 B every other page carries.
 */
export const BROWSE_CSS_FILE = "lh-browse-shell-css.txt";
/** Ceiling on /browse's block, gzip bytes; the build fails above it (not to be raised). */
export const MAX_BROWSE_INLINE_BYTES = 6_000;
const SAMPLE_NOW = Date.UTC(2026, 10, 14, 18);
const SAMPLE_EMBLEM = { src: "/assets/helpr-logo-256.webp", srcset: "/assets/helpr-logo-96.webp 96w, /assets/helpr-logo-256.webp 256w" };
const SAMPLE_ROW = {
  title: "Help move furniture", category: "moving", budget: 80, location: "Baton Rouge, LA", status: "open",
  created_at: new Date(SAMPLE_NOW - 3_600_000).toISOString(), expires_at: null, is_urgent: false, is_group_job: false, helpers_needed: 1,
  date_needed: "2026-11-29", start_time: "09:00",
};
/** A second card with no day or time set: the "Flexible" form of the date group. */
const SAMPLE_ROW_FLEXIBLE = { ...SAMPLE_ROW, title: "Wrap gifts", date_needed: null, start_time: null };

/** The overlay's subset of the app sheet, plus its show rule. */
export function browseShellCriticalCss(css) {
  const cards = browseShellHtml([SAMPLE_ROW, SAMPLE_ROW_FLEXIBLE], SAMPLE_NOW, SAMPLE_EMBLEM);
  const empty = browseShellHtml([], SAMPLE_NOW, SAMPLE_EMBLEM);
  if (!cards.includes("job-card-title") || !empty.includes("data-shell-empty")) throw new Error("inline-shell-css: the /browse sample markup drew no card or no empty feed");
  // Every category tint the card tile can wear (owner 11-17, src/lib/jobCategoryTint.mjs), not only the sample's, so a
  // real card's tile is never blank before the app sheet arrives.
  const tints = JOB_CATEGORY_TINT_NAMES.map((n) => `<i style="background:hsl(var(--cat-tint-${n}-bg))"></i>`).join("");
  return shellCriticalCss([{ html: cards + empty + tints, htmlAttr: "" }], css, { allRanges: true }) + BROWSE_SHELL_SHOW_RULE;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dist = path.join(root, "dist");
  const indexPath = path.join(dist, "index.html");
  const html = readFileSync(indexPath, "utf8");
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="(\/assets\/[^"]+\.css)"[^>]*data-async-css>/g)].map((m) => m[1]);
  if (hrefs.length === 0) throw new Error("inline-shell-css: no async app stylesheet in dist/index.html");
  const css = hrefs.map((h) => readFileSync(path.join(dist, h), "utf8")).join("\n");
  const { html: out, bytes } = inlineShellCss(html, css);
  const { gzipSync } = await import("node:zlib");
  const from = out.indexOf(`<style id="${STYLE_ID}">`);
  const gz = gzipSync(out.slice(from, out.indexOf("</style>", from) + "</style>".length)).length;
  if (gz > MAX_INLINE_BYTES) throw new Error(`inline-shell-css: inlined block is ${gz} B gz, over ${MAX_INLINE_BYTES}`);
  writeFileSync(indexPath, out);
  console.log(`inline-shell-css: ${bytes} B (${gz} B gz) of the app sheet inlined for the HTML-drawn first screen`);
  const browse = browseShellCriticalCss(css);
  const browseGz = gzipSync(`<style id="${STYLE_ID}">${browse}</style>`).length;
  if (browseGz > MAX_BROWSE_INLINE_BYTES) throw new Error(`inline-shell-css: /browse's block is ${browseGz} B gz, over ${MAX_BROWSE_INLINE_BYTES}`);
  writeFileSync(path.join(dist, BROWSE_CSS_FILE), browse);
  console.log(`inline-shell-css: /browse's overlay block ${browse.length} B (${browseGz} B gz) -> dist/${BROWSE_CSS_FILE}`);
}
