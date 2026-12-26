/**
 * Audit 11-30 High #9 (adds to Q2705): a gift guide stayed on the boot loader ~5 s on Slow 4G, its first row at
 * 4.8-5.2 s (local build, guest, Slow 4G + calibrated 4x CPU, 375). Now the HTML carries the guide's first screen
 * (src/lib/guideShell.mjs, drawn by the build from the real page), it survives React's first commit
 * (src/boot/guideShellHandoff.ts) until the guide's own list is drawn, and a guest on a guide or the Holiday Hub warms
 * no Jobs / sign-up chunks beside it (src/lib/routePrefetch.ts).
 *
 * @mutate src/lib/guideShell.mjs |   for (const li of rows.slice(GUIDE_SHELL_ROWS)) li.remove(); |   void rows;
 * @mutate src/lib/guideShell.mjs |   for (const el of [...page.querySelectorAll(".gg-layout > :not(.gg-main)")]) el.remove(); |   void page;
 * @mutate src/lib/guideShell.mjs |   const page = html.replace(/<div\s+id="boot-loader"[^>]*>/, (open) => `${open}${guideShellOverlay(markup, css)}`); |   const page = html;
 * @mutate src/boot/guideShellHandoff.ts |   if (!/^\/gift-guides(\/[^/]+)?$/.test(path) \|\| signedIn \|\| !plain \|\| startsSpanish(doc)) { |   if (!/^\/gift-guides(\/[^/]+)?$/.test(path) \|\| !plain \|\| startsSpanish(doc)) {
 * @mutate src/boot/guideShellHandoff.ts |   doc.body.appendChild(el); |   void doc.body;
 * @mutate src/boot/guideShellHandoff.ts |   setTimeout(() => {\n    // Audit 12-1: a visitor who scrolled |   void (() => {\n    // Audit 12-1: a visitor who scrolled
 * @mutate src/pages/info/GiftGuides.tsx |     if (!guideSlug \|\| listDrawn) dropGuideShell(); |     if (!guideSlug) dropGuideShell();
 * @mutate src/lib/routePrefetch.ts |   if (!signedIn && GUEST_NO_WARM_PAGE.test(currentPath)) return () => {}; |   void GUEST_NO_WARM_PAGE;
 * @mutate api/share.ts |       return respond(withGuideShellFor(page, url), meta.cdnCache, 200, meta.noindexHeader === true); |       return respond(page, meta.cdnCache, 200, meta.noindexHeader === true);
 * @mutate src/main.tsx | adoptGuideShell(window.location.pathname, tokenProbeAtBoot(), document, window.location.search, window.location.hash); | void adoptGuideShell;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
import { blankComments } from "./helpers/blankNonCode";
import { GUIDE_SHELL_ID, GUIDE_SHELL_PRELOADS, GUIDE_SHELL_ROWS, trimGuideMarkup, withGuideShell, withoutEndedCards } from "@/lib/guideShell.mjs";
import { GUIDE_SHELL_ELEMENT_ID, SHELL_MAX_MS, adoptGuideShell } from "@/boot/guideShellHandoff";
import { dropGuideShell } from "@/boot/guideShellDrop";
import { GUEST_NO_WARM_PAGE } from "@/lib/routePrefetch";

const src = (f: string) => blankComments(readFileSync(f, "utf8"));

/** The rendered page's shape (GiftGuides: the header, the banner, the list in sections, the menu column, the disclosures). */
const rendered = (rows: number) => {
  const li = (i: number) => `<li data-gift-pick="" id="pick-${i}"><a class="gg-item"><span class="gg-photo"><img class="gg-thumb" loading="lazy" src="/p${i}.webp" srcset="/p${i}.webp 128w" sizes="72px"></span><span class="gg-nm">Gift ${i}</span></a></li>`;
  return parse(
    `<!doctype html><html><body><style>.x{}</style><nav class="max-[767px]:hidden"><img src="/src/assets/logo.webp"></nav>` +
      `<div class="gg" data-gift-guides=""><header class="gg-words"><h1 id="gift-guide-title">Her</h1></header><div class="gg-layout"><div class="gg-main"><article>` +
      `<section id="gg-sec-a"><ol class="gg-list">${Array.from({ length: rows }, (_, i) => li(i)).join("")}</ol></section>` +
      `<section id="gg-sec-b"><ol class="gg-list">${li(99)}</ol></section><p data-later="">later</p></article></div>` +
      `<aside class="gg-side" data-sidebar="">menu</aside><p class="gg-disclose">disclosure</p></div></div><footer>f</footer></body></html>`,
  );
};

describe("the guide's first screen in the HTML (audit 11-30 #9)", () => {
  afterEach(() => vi.useRealTimers());

  it("is not vacuous: the build renders every live guide and api/share.ts serves it", () => {
    expect(src("scripts/prerender-static-pages.mjs")).toContain('viteServer.ssrLoadModule("/src/prerender/guideShells.tsx")');
    expect(src("src/prerender/guideShells.tsx")).toContain("<GiftGuides />");
    expect(src("api/share.ts")).toContain("return respond(withGuideShellFor(page, url), meta.cdnCache, 200, meta.noindexHeader === true);");
    expect(src("src/main.tsx")).toContain("adoptGuideShell(window.location.pathname, tokenProbeAtBoot(), document, window.location.search, window.location.hash);");
    expect(GUIDE_SHELL_ELEMENT_ID).toBe(GUIDE_SHELL_ID);
    expect(GUIDE_SHELL_ROWS).toBeGreaterThan(3);
  });

  it("trims the page to its top and first rows: no menu, no later sections, no ids, the first photos eager and preloaded", () => {
    const doc = rendered(12);
    const out = trimGuideMarkup(doc);
    expect(out).not.toBeNull();
    const kept = parse(`<!doctype html><html><body>${out!.html}</body></html>`);
    expect(kept.querySelectorAll("[data-gift-pick]")).toHaveLength(GUIDE_SHELL_ROWS);
    expect(kept.querySelector("[data-sidebar]")).toBeNull();
    expect(kept.querySelector(".gg-disclose")).toBeNull();
    expect(kept.querySelector("[data-later]")).toBeNull();
    expect(kept.querySelector("footer, style, nav")).toBeNull();
    expect(kept.querySelector('img[src^="/src/"]')).toBeNull();
    expect(kept.querySelector("[id]")).toBeNull();
    expect(kept.querySelector("h1")?.textContent).toBe("Her");
    const imgs = [...kept.querySelectorAll("[data-gift-pick] img")];
    expect(imgs.slice(0, GUIDE_SHELL_PRELOADS).every((i) => i.getAttribute("loading") === "eager")).toBe(true);
    expect(out!.preloads.map((p) => p.href)).toEqual(["/p0.webp", "/p1.webp", "/p2.webp", "/p3.webp"]);
    const empty = rendered(0);
    const picks = [...empty.querySelectorAll("[data-gift-pick]")];
    expect(picks).toHaveLength(1);
    for (const li of picks) li.remove();
    expect(trimGuideMarkup(empty)).toBeNull();
  });

  it("goes first inside #boot-loader with its preloads in <head>; without a shell the page is unchanged", () => {
    const html = `<html><head></head><body><div id="root"><div id="boot-loader" role="status"><div class="boot-stack"></div></div></div></body></html>`;
    const shell = { html: "<p>rows</p>", preloads: [{ href: "/p0.webp", srcset: "/p0.webp 128w", sizes: "72px" }] };
    const out = withGuideShell(html, shell, ".gg{}");
    expect(out).toContain(`<div id="boot-loader" role="status"><div id="${GUIDE_SHELL_ID}"`);
    expect(out).toMatch(/<link rel="preload" as="image" href="\/p0\.webp" imagesrcset="\/p0\.webp 128w" imagesizes="72px"[^>]*><\/head>/);
    // Phones only, and the boot loader's H under it never paints.
    expect(out).toContain(`@media (min-width:768px){#${GUIDE_SHELL_ID}{display:none!important}}`);
    expect(out).toContain("#boot-loader>.boot-stack");
    expect(withGuideShell(html, null, ".gg{}")).toBe(html);
    expect(withGuideShell(html, shell, "")).toBe(html);
  });

  // UI-09 (audit 12-25).
  // @mutate src/lib/guideShell.mjs | (Date.parse(until) <= now ? "" : card) | (Date.parse(until) <= now ? card : card)
  it("a card whose last day has passed since the build is left out of the page the server sends", async () => {
    const { lastMinuteEnds, lastMinuteOn } = await import("@/content/giftGuideShipping");
    const built = new Date("2026-12-25T18:00:00Z");
    const until = lastMinuteEnds(built);
    // The end is the first moment the app itself stops drawing the card.
    expect(lastMinuteOn(new Date(Date.parse(until) - 1000))).toBe(true);
    expect(lastMinuteOn(new Date(until))).toBe(false);
    const card = `<aside class="gg-helpr" data-gift-last-minute-card="" data-lh-until="${until}"><b>Last-minute Christmas gifts</b></aside>`;
    const page = `<h1>Gift guides</h1>${card}<aside class="gg-helpr">25 Days</aside><p>covers</p>`;
    expect(withoutEndedCards(page, built.getTime())).toBe(page);
    expect(withoutEndedCards(page, Date.parse(until))).toBe(`<h1>Gift guides</h1><aside class="gg-helpr">25 Days</aside><p>covers</p>`);
    const html = `<html><head></head><body><div id="root"><div id="boot-loader" role="status"></div></div></body></html>`;
    expect(withGuideShell(html, { html: page, preloads: [] }, ".gg{}", Date.parse(until))).not.toContain("Last-minute");
    expect(src("src/pages/info/giftGuides/LastMinuteCard.tsx")).toContain("data-lh-until={lastMinuteEnds(now)}");
  });

  it("survives React's first commit only for a signed-out plain visit to a guide, never past SHELL_MAX_MS", () => {
    vi.useFakeTimers();
    const page = () => { document.body.innerHTML = `<div id="root"><div id="boot-loader"><div id="${GUIDE_SHELL_ID}">x</div></div></div>`; };
    const el = () => document.getElementById(GUIDE_SHELL_ID);
    page();
    adoptGuideShell("/gift-guides/her", false);
    expect(el()?.parentElement).toBe(document.body);
    document.getElementById("root")!.innerHTML = "";
    expect(el()).not.toBeNull();
    vi.advanceTimersByTime(SHELL_MAX_MS);
    expect(el()).toBeNull();
    for (const [path, signedIn, search, hash] of [["/gift-guides/her", true, "", ""], ["/gift-guides/her", false, "?q=1", ""], ["/gift-guides/her", false, "", "#25-to-50"], ["/gift-guides", true, "", ""], ["/gift-guides/her/x", false, "", ""], ["/browse", false, "", ""]] as const) {
      page();
      adoptGuideShell(path, signedIn, document, search, hash);
      expect(el(), `${path} ${signedIn} ${search}${hash}`).toBeNull();
    }
    page();
    adoptGuideShell("/gift-guides/her", false);
    dropGuideShell();
    expect(el()).toBeNull();
  });

  it("the guide drops it once its own list (or its error) is drawn, and when the page is not that guide", () => {
    const page = src("src/pages/info/GiftGuides.tsx");
    expect(page).toContain("const listDrawn = guideSlug ? picksReady(guideSlug) : false;");
    expect(page).toMatch(/if \(!guideSlug \|\| listDrawn\) dropGuideShell\(\);\s*return \(\) => dropGuideShell\(\);\s*\}, \[guideSlug, listDrawn, hubWaits\]\);/);
    // The page re-renders when the picks land, so the drop runs right after the list is drawn.
    expect(page).toContain("useSyncExternalStore(subscribeGuidePicks, guidePicksVersion);");
    expect(src("src/pages/info/giftGuides/GiftGuideLoadError.tsx")).toContain("dropGuideShell();");
  });

  it("a guest on a guide or the Holiday Hub warms no other page", () => {
    for (const p of ["/gift-guides", "/gift-guides/her", "/gift-guides/monster-jam", "/holidays"]) expect(GUEST_NO_WARM_PAGE.test(p), p).toBe(true);
    for (const p of ["/", "/browse", "/declutter", "/holidays-x"]) expect(GUEST_NO_WARM_PAGE.test(p), p).toBe(false);
    expect(src("src/lib/routePrefetch.ts")).toContain("if (!signedIn && GUEST_NO_WARM_PAGE.test(currentPath)) return () => {};");
  });
});
