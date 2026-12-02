/**
 * Audit 12-1 #16: Holiday Deals (/gift-guides/cyber-monday) got no server-drawn first screen (audit 11-30 #9 covered
 * the catalog guides only): on Slow 4G the boot loader left at about 2.5 s and the screen was WHITE until about 5 s.
 * Now the build draws the deals day's top (header, banner, the page's own loading line; never the cards, which change
 * daily) into the same overlay, api/share.ts serves it (withGuideShellFor), the boot hand-off keeps it
 * (adoptGuideShell matches /gift-guides/<slug>) and GiftGuides drops it on its first render, which draws the same top.
 *
 * Measured (local `node scripts/prerender-static-pages.mjs` on 2026-12-01 against that day's 14:29 build CSS): before, the shells
 * held 15 pages and no cyber-monday; after, cyber-monday 14,178 B gz with its own rules (Holiday Deals banner h1 + "Loading deals…"); the guide shells unchanged (Her 18,846, Kids 19,030 B gz).
 *
 * @mutate src/prerender/guideShells.tsx | LIVE_GUIDES_1121.filter((s) => dealDay(s) !== null) | LIVE_GUIDES_1121.filter((s) => dealDay(s) === "x")
 * @mutate src/lib/guideShell.mjs |   if (!page \|\| !main \|\| !main.querySelector("[data-gift-deals-loading]")) return null; |   return null;
 * @mutate scripts/prerender-static-pages.mjs |         const trimmed = trimDealsMarkup(doc); |         const trimmed = null;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { trimDealsMarkup } from "@/lib/guideShell.mjs";
import { LIVE_GUIDES_1121 } from "@/content/giftGuideLive.mjs";
import { dealDay } from "@/content/giftGuideDeals.mjs";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const src = (f: string) => blankComments(readFileSync(f, "utf8"));

/** The deals day's first render (GiftGuides at /gift-guides/cyber-monday, its deals part still loading). */
const rendered = (loading = true) =>
  parse(
    `<!doctype html><html><body><style>.x{}</style><nav class="max-[767px]:hidden">nav</nav><div class="gg" data-gift-guides="">` +
      `<div class="gg-headrow"><button type="button" aria-label="Go back">b</button><a href="/gift-guides/my-list">list</a></div>` +
      `<header class="gg-words" data-gift-banner="red"><h1 id="gift-guide-title">Holiday Deals</h1></header>` +
      `<div class="gg-layout"><div class="gg-main">${loading ? `<p class="gg-soon" role="status" data-gift-deals-loading="">Loading deals…</p>` : `<ol><li data-gift-deal="X">X</li></ol>`}</div>` +
      `<aside class="gg-side">menu</aside></div></div><footer>f</footer></body></html>`,
  );

describe("Holiday Deals gets a server-drawn top (audit 12-1 #16)", () => {
  it("is not vacuous: cyber-monday is a live deals day the build renders and trims", () => {
    const days = LIVE_GUIDES_1121.filter((s) => dealDay(s) !== null);
    // Inventory floor: the build draws a shell per live deals day; with none, nothing below is about a real page.
    expect(days.length).toBeGreaterThan(0);
    expect(days).toContain("cyber-monday");
    expect(src("src/prerender/guideShells.tsx")).toContain("LIVE_GUIDES_1121.filter((s) => dealDay(s) !== null)");
    expect(src("scripts/prerender-static-pages.mjs")).toContain("for (const slug of mod.DEALS_SHELL_SLUGS) {");
    expect(src("scripts/prerender-static-pages.mjs")).toContain("const trimmed = trimDealsMarkup(doc);");
  });

  it("keeps the header, the banner and the loading line, nothing else; no ids, buttons disabled", () => {
    const out = trimDealsMarkup(rendered());
    expect(out).not.toBeNull();
    const kept = parse(`<!doctype html><html><body>${out!.html}</body></html>`);
    expect(kept.querySelector("h1")?.textContent).toBe("Holiday Deals");
    expect(kept.querySelector("[data-gift-deals-loading]")?.textContent).toBe("Loading deals…");
    expect(kept.querySelector("style, nav, footer, .gg-side, [id]")).toBeNull();
    expect(kept.querySelector("button")?.hasAttribute("disabled")).toBe(true);
    expect(out!.preloads).toEqual([]);
  });

  it("never carries deal cards (they change daily): a page that drew its deals gets no shell", () => {
    expect(trimDealsMarkup(rendered(false))).toBeNull();
  });
});
