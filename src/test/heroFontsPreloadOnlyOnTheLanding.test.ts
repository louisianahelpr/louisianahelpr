/**
 * Speed (owner rule: pages under 2 s; Home on Slow 4G read 3.4 s). The landing hero's two Bodoni preloads (42 KB) were
 * fetched on EVERY route, though no other first screen draws Bodoni (measured 2026-10-31 on a production build at 375:
 * /home, /declutter, /messages, /browse, /posts, /activity, /profile, /dashboard, /search, guest /login, /signup,
 * /browse load Montserrat only; "/" draws Bodoni normal + italic). Holding them back off "/" took /home Slow 4G from
 * 3.43-3.82 s (558 KB) to 3.38-3.50 s (517 KB), same build, interleaved runs (~/.lh-shots/b53/speed).
 *
 * The class: a hero-only font preload that starts on routes that do not draw it, or one the landing loses (Q371's
 * CLS rule: heroFontSwapDoesNotShift.test.ts keeps the preload links themselves).
 *   (a) each latin Bodoni preload is marked data-lh-hero-font and starts off (media="not all");
 *   (b) index.html's inline script turns them on for "/" and the two 25 Days hero pages, /sponsor and /25days, whose H1
 *       sets both faces (page settle 11-15: the swap re-wrapped it, CLS 0.060 at 375; sponsorHeroFontDoesNotShift.test.ts),
 *       and nowhere else (run here on "/", "/sponsor", "/25days/", "/25days/rules", "/home", "/declutter/");
 *   (c) the app warms both faces once the page has settled, so a later Bodoni heading finds them cached, and does it
 *       through document.fonts.load: switching the preload links on there made Chrome log "preloaded using link preload
 *       but not used" twice on every screen without a Bodoni heading (ui-sweep #4733, 12-23; one-page Chromium check:
 *       links 2 warnings, font loader 0, same two files fetched).
 *
 * @mutate index.html |       href="/fonts/bodoni-moda-italic-latin.woff2"\n      crossorigin\n      data-lh-hero-font\n      media="not all" |       href="/fonts/bodoni-moda-italic-latin.woff2"\n      crossorigin\n      data-lh-hero-font
 * @mutate index.html |         if (path !== "/") { |         if (false) {
 * @mutate index.html |           if (path !== "/sponsor" && path !== "/25days") return; |           if (path !== "/sponsor") return;
 * @mutate src/App.tsx |     void document.fonts?.load(face).catch(() => { |     void Promise.resolve(face).catch(() => {
 * @mutate src/App.tsx | 'italic 700 1em "Bodoni Moda"' | 'italic 700 1em "Montserrat"'
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const html = readFileSync(resolve("index.html"), "utf8");
const app = blankComments(readFileSync(resolve("src/App.tsx"), "utf8"));
const LATIN = ["/fonts/bodoni-moda-normal-latin.woff2", "/fonts/bodoni-moda-italic-latin.woff2"];

const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
/** index.html without its comments (one of them quotes a "<script>" tag), then the one inline script naming the hero fonts. */
function withoutHtmlComments(src: string): string {
  let out = src;
  for (;;) {
    const start = out.indexOf("<!--");
    if (start < 0) return out;
    const end = out.indexOf("-->", start + 4);
    out = end < 0 ? out.slice(0, start) : out.slice(0, start) + out.slice(end + 3);
  }
}
const script = [...withoutHtmlComments(html).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script[^>]*>/gi)].map((m) => m[1]).find((b) => b.includes("data-lh-hero-font"));

/** Runs index.html's inline script on a path; returns each hero font link's media afterwards. */
function mediaAfter(pathname: string): string[] {
  const fonts = LATIN.map(() => ({ media: "not all" }));
  const doc = { querySelectorAll: (sel: string) => (sel === "link[data-lh-hero-font]" ? fonts : []) };
  new Function("document", "location", script ?? "")(doc, { pathname });
  return fonts.map((f) => f.media);
}

describe("the landing hero's Bodoni preloads start only on the landing", () => {
  it("(a) each latin Bodoni preload is a hero font that starts off", () => {
    expect(LATIN.length).toBeGreaterThan(1);
    for (const href of LATIN) {
      const link = links.find((l) => l.includes(`href="${href}"`) && /rel="preload"/.test(l));
      expect(link, href).toBeDefined();
      expect(link).toContain("data-lh-hero-font");
      expect(link).toContain('media="not all"');
    }
  });

  it('(b) the inline script turns them on for "/" and the 25 Days hero pages only', () => {
    expect(script).toBeDefined();
    expect(mediaAfter("/")).toEqual(["all", "all"]);
    expect(mediaAfter("/sponsor")).toEqual(["all", "all"]);
    expect(mediaAfter("/25days/")).toEqual(["all", "all"]);
    expect(mediaAfter("/25days/rules")).toEqual(["not all", "not all"]);
    expect(mediaAfter("/home")).toEqual(["not all", "not all"]);
    expect(mediaAfter("/declutter/")).toEqual(["not all", "not all"]);
  });

  it("(c) the app warms both faces once the page has settled, without switching a preload link on", () => {
    const at = app.indexOf("whenPageSettled(() => {");
    expect(at).toBeGreaterThan(-1);
    const body = app.slice(at, app.indexOf("const PageTransition", at));
    expect(body).toContain('document.fonts?.load(face)');
    // Each face named here is one src/index.css declares over the preloaded file.
    const faces = [...body.matchAll(/'((?:italic )?)(\d{3}) 1em "Bodoni Moda"'/g)].map((m) => ({ style: m[1].trim() || "normal", weight: m[2] }));
    expect(faces.map((f) => f.style).sort()).toEqual(["italic", "normal"]);
    const declared = [...readFileSync(resolve("src/index.css"), "utf8").matchAll(/@font-face\s*\{[^}]*\}/g)].map((m) => m[0]);
    for (const f of faces) {
      const hit = declared.filter((d) => d.includes('"Bodoni Moda"') && d.includes(`font-style: ${f.style};`) && d.includes(`font-weight: ${f.weight};`));
      expect(hit.some((d) => d.includes(`/fonts/bodoni-moda-${f.style}-latin.woff2`)), JSON.stringify(f)).toBe(true);
    }
    expect(app, "a preload no page draws logs a console warning on every screen").not.toContain("lh-hero-font");
  });
});
