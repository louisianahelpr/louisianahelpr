/**
 * B100 (11-04, Q2705/Q2708; lead: "the hero is LOCKED: byte-identical markup, font, colour and copy, with a guard
 * comparing the prerendered and React heroes; no flash or shift on hydration").
 *
 * index.html's #lh-landing-shell block is the landing's top bar and hero as the app renders them for a guest on "/"
 * (PublicLayout landing, no footer, HeroSection). This renders the same tree and requires the block to be exactly
 * that markup, so a change to the hero, the top bar or the landing wrapper turns this red until the block is
 * rewritten from the source:  LH_WRITE_LANDING_SHELL=1 npx vitest run src/test/landingShellMatchesHero.test.tsx
 * It also holds the locked copy (CLAUDE.md) in the block, the show rule of index.html's inline script, and that
 * HeroSection takes the copy away once it is painted.
 *
 * @mutate src/components/landing/HeroSection.tsx |   useEffect(() => removeLandingShellOncePainted(), []); |
 * @mutate src/components/landing/HeroSection.tsx | lg:mt-7 text-[16px] | lg:mt-6 text-[16px]
 * @mutate index.html | if (k && k.indexOf("sb-") === 0 && k.slice(-11) === "-auth-token" && /"refresh_token"\s*:\s*"[^"]/.test(localStorage.getItem(k) \|\| "")) return; | if (k && k.indexOf("sb-") === 0) {}
 * @mutate src/index.css | [data-lh-landing-shell] #lh-landing-shell {\n  display: block; | [data-lh-landing-shell] #lh-landing-shell {\n  display: none;
 * @mutate src/components/landing/landingShell.ts |   raf(() => raf(() => el.remove())); |   el.remove();
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { LucideProvider } from "lucide-react";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import PublicLayout from "@/components/marketing/PublicLayout";
import HeroSection from "@/components/landing/HeroSection";
import { removeLandingShellOncePainted } from "@/components/landing/landingShell";
import { scopeShellIds } from "../../scripts/shell-ids.mjs";

const ROOT = join(__dirname, "..", "..");
const INDEX = join(ROOT, "index.html");
// Data-attribute markers, not HTML comments: the body carries no comment (homePageNamesTheApp).
// FTU-0042: no aria-hidden / inert, so the drawn links and search work before the app loads.
const START = '<div id="lh-landing-shell" data-lh-shell="start">';
const END = '<span data-lh-shell="end" hidden></span>';

function rendered(): string {
  return renderToStaticMarkup(
    // The app draws every icon inside App.tsx's LucideProvider (Q2027: one weight), so the shell is rendered there too.
    <LucideProvider strokeWidth={ICON_STROKE_PX} nonScalingStroke>
      <MemoryRouter initialEntries={["/"]}>
        <PublicLayout noNavSpacer landing footer={false}>
          <HeroSection />
        </PublicLayout>
      </MemoryRouter>
    </LucideProvider>,
  );
}

function block(html: string): string {
  const a = html.indexOf(START);
  const b = html.indexOf(END);
  expect(a, "index.html has the landing shell markers").toBeGreaterThan(-1);
  expect(b).toBeGreaterThan(a);
  return html.slice(a + START.length, b);
}

const showScript = (html: string) =>
  [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script[^>]*>/gi)].map((m) => m[1]).find((b) => b.includes("data-lh-landing-shell")) ?? "";

describe("the guest landing's HTML-drawn first screen is the app's own hero (B100)", () => {
  it("index.html's block is byte-for-byte what React renders for a guest on /", () => {
    // V-052 (fix queue 12-3 Q3-04): Dec 1 to 25 the top bar adds a dated "25 Days" link from lg up, which a static file
    // cannot carry. The block is the bar of every other day, byte for byte; on those days React's bar differs from it by
    // that one link only (below lg it is hidden, so nothing moves there).
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 10, 30, 12));
      const want = scopeShellIds(rendered(), "landing");
      let html = readFileSync(INDEX, "utf8");
      if (process.env.LH_WRITE_LANDING_SHELL === "1") {
        html = html.slice(0, html.indexOf(START) + START.length) + want + html.slice(html.indexOf(END));
        writeFileSync(INDEX, html);
      }
      expect(block(html)).toBe(want);
      expect(want.length).toBeGreaterThan(1000);
      vi.setSystemTime(new Date(2026, 11, 8, 12));
      const december = scopeShellIds(rendered(), "landing");
      const link = /<a [^>]*data-testid="nav-25days"[^>]*>[^<]*<\/a>/.exec(december);
      expect(link?.[0], "the dated 25 Days link").toContain('href="/25days"');
      expect(link?.[0]).toMatch(/class="[^"]* hidden min-\[1180px\]:inline-flex /);
      expect(december.replace(link![0], "")).toBe(want);
    } finally {
      vi.useRealTimers();
    }
  });

  it("carries the LOCKED hero copy, font and colours (CLAUDE.md)", () => {
    const b = block(readFileSync(INDEX, "utf8"));
    expect(b).toMatch(/Louisiana(’|&rsquo;|&#x27;|')s local/);
    // Owner decision 11-18 (hero mockup B, "Color band"): "partner." is italic in the brand olive again, through the
    // .landing-h1-accent span (landingHeroBand1118.test.ts); the words are unchanged. It replaced 11-17's one-style H1.
    expect(b).toMatch(/Louisiana(’|&rsquo;|&#x27;|')s local <span class="landing-h1-accent">partner\.<\/span><\/h1>/);
    expect(b).not.toContain("<em");
    expect(b).toContain(">Hire help, find work, or buy and sell. One account, real neighbors.</p>");
    // 11-18: the H1 wears .landing-serif-text (index.css: Montserrat 650, upright, -0.02em, !important), the same
    // computed font the old `font-display` + `:root .font-display.landing-h1` pair gave, without naming the Bodoni stack,
    // so the inlined shell CSS no longer carries 20 unused Bodoni @font-face rules (inline-shell-css 8,500 B gz cap).
    expect(b).toContain('class="landing-h1 relative z-10 landing-serif-text font-bold');
    expect(b).not.toMatch(/class="landing-h1[^"]*font-display/);
    expect(b).toContain("landing-page");
  });

  it('is shown only on "/" for a guest outside the native app, and removed after 10 s at most', () => {
    const src = showScript(readFileSync(INDEX, "utf8"));
    expect(src).not.toBe("");
    const run = (pathname: string, keys: string[], opts: { capacitor?: boolean; protocol?: string; lang?: string } = {}) => {
      const attrs: string[] = [];
      const timers: number[] = [];
      const store = { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => (k === "helpr_lang" ? opts.lang ?? null : (/-auth-token$/.test(k) ? '{"refresh_token":"r"}' : null)) };
      new Function("document", "location", "localStorage", "window", "setTimeout", src)(
        { documentElement: { setAttribute: (n: string) => attrs.push(n) }, getElementById: () => null },
        { pathname, protocol: opts.protocol ?? "https:" },
        store,
        opts.capacitor ? { Capacitor: {} } : {},
        (_: unknown, ms: number) => timers.push(ms),
      );
      return { shown: attrs.includes("data-lh-landing-shell"), timers };
    };
    expect(run("/", [])).toEqual({ shown: true, timers: [10000] });
    expect(run("/", ["helpr_lang"], { lang: "en" }).shown).toBe(true);
    // FTU-0055: the shell is the English hero; a saved Spanish choice waits for React's Spanish hero.
    expect(run("/", ["helpr_lang"], { lang: "es" }).shown, "Spanish reader").toBe(false);
    expect(run("/", ["sb-proj-auth-token"]).shown, "a stored session goes to /home").toBe(false);
    for (const p of ["/home", "/browse", "/declutter", "/terms"]) expect(run(p, []).shown, p).toBe(false);
    expect(run("/", [], { capacitor: true }).shown, "native app").toBe(false);
    expect(run("/", [], { protocol: "capacitor:" }).shown, "native app").toBe(false);
    // Hidden by index.html's inline style; shown only by the app's own (non-blocking) stylesheet, so it never paints
    // unstyled (measured before this rule moved: two layout shifts inside the shell as that sheet arrived).
    const inline = readFileSync(INDEX, "utf8");
    expect(inline).toMatch(/#lh-landing-shell \{\s*display: none;\s*\}/);
    expect(inline).not.toMatch(/\[data-lh-landing-shell\] #lh-landing-shell \{/);
    const sheet = readFileSync(join(ROOT, "src/index.css"), "utf8");
    expect(sheet).toMatch(/\[data-lh-landing-shell\] #lh-landing-shell \{\s*display: block;\s*position: fixed;/);
  });

  it("HeroSection takes the copy away two frames after it mounts", async () => {
    const el = document.createElement("div");
    el.id = "lh-landing-shell";
    document.body.appendChild(el);
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => frames.push(cb));
    removeLandingShellOncePainted();
    expect(document.getElementById("lh-landing-shell"), "not before React's hero is painted").not.toBeNull();
    frames.shift()!();
    expect(document.getElementById("lh-landing-shell")).not.toBeNull();
    frames.shift()!();
    expect(document.getElementById("lh-landing-shell")).toBeNull();
    vi.unstubAllGlobals();
    const hero = readFileSync(join(ROOT, "src/components/landing/HeroSection.tsx"), "utf8");
    expect(hero).toContain("useEffect(() => removeLandingShellOncePainted(), []);");
  });
});
