/**
 * Audit 12-1 #27: the gift guides hub (/gift-guides, where pins and posts send people) had no server-drawn first
 * screen: on Slow 4G the boot loader until about 3 s, a blank white 'Loading...' screen at about 4.5 s, content at
 * about 6 s. Now the build draws its top (header, greeting, the three guide tiles, the first Top Ten rows (HUB_SHELL_ROWS) with their
 * photos preloaded) with its own rules, api/share.ts serves it for /gift-guides, the boot hand-off keeps it for a
 * signed-out plain visit, and GiftGuides keeps it until its own Top 10 is drawn.
 *
 * Measured (local `node scripts/prerender-static-pages.mjs` against the 12-1 14:29 build's CSS): before, no hub shell;
 * after, _hub 17,759 B gz. In the guides' shared sheet the hub's rules pushed Kids to 20,003 B gz (over the 20,000
 * cap, Kids dropped), so the hub carries its own sheet and every guide shell kept its size (Kids 19,092 B gz).
 *
 * @mutate src/boot/guideShellHandoff.ts | /^\/gift-guides(\/[^/]+)?$/ | /^\/gift-guides\/[^/]+$/
 * @mutate src/lib/guideShell.mjs |   for (const li of rows.slice(HUB_SHELL_ROWS)) li.remove(); |   void HUB_SHELL_ROWS;
 * @mutate src/lib/guideShell.mjs |   const css = shell && typeof shell.css === "string" && shell.css ? shell.css : sharedCss; |   const css = sharedCss;
 * @mutate api/share.ts |   const slug = route.id === "gift-guides" ? HUB_SHELL_KEY : giftGuideSlug(route.id); |   const slug = giftGuideSlug(route.id);
 * @mutate src/pages/info/GiftGuides.tsx |     if (hubWaits) return () => dropGuideShell(); |     void hubWaits;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { GUIDE_SHELL_ID, HUB_SHELL_KEY, HUB_SHELL_PRELOADS, HUB_SHELL_ROWS, trimHubMarkup, withGuideShell } from "@/lib/guideShell.mjs";
import { adoptGuideShell } from "@/boot/guideShellHandoff";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
const src = (f: string) => blankComments(readFileSync(f, "utf8"));

const rendered = (rows: number) => {
  const li = (i: number) => `<li data-gift-pick=""><a href="https://go.shopmy.us/p-${i}" target="_blank"><img loading="lazy" src="/t${i}.webp" srcset="/t${i}.webp 128w" sizes="52px"><span>Gift ${i}</span></a><button type="button" aria-label="Save">h</button></li>`;
  return parse(
    `<!doctype html><html><body><style>.x{}</style><nav class="max-[767px]:hidden">nav</nav><div class="gg" data-gift-guides="">` +
      `<div class="gg-headrow"><h1 data-gift-head-name="">Holiday gift guides</h1><button type="button" aria-label="Search">s</button></div>` +
      `<div class="gg-layout"><div class="gg-main"><div data-gift-landing=""><section data-gift-browse=""><h2 id="gift-browse">Browse the guides</h2><ul><li><a data-gift-tile="her" href="/gift-guides/her"><img loading="eager" src="/gift-guides/covers/her.webp"></a></li></ul></section>` +
      `<section data-gift-top10=""><h2 id="gift-top10">Top 10 gifts</h2><ul>${Array.from({ length: rows }, (_, i) => li(i)).join("")}</ul></section>` +
      `<section data-later="">later</section></div></div><aside class="gg-side">menu</aside></div></div><footer>f</footer></body></html>`,
  );
};

describe("the gift guides hub's first screen in the HTML (audit 12-1 #27)", () => {
  afterEach(() => vi.useRealTimers());

  it("is not vacuous: the build renders the hub and api/share.ts serves it at /gift-guides", () => {
    expect(src("scripts/prerender-static-pages.mjs")).toContain("const hub = trimHubMarkup(doc, mod.HUB_GREET_AFTER);");
    expect(src("scripts/prerender-static-pages.mjs")).toContain("if (hub) own[HUB_SHELL_KEY] = hub;");
    expect(src("scripts/prerender-static-pages.mjs")).toContain("Object.assign(pages, own);");
    expect(src("src/prerender/guideShells.tsx")).toContain('<MemoryRouter initialEntries={["/gift-guides"]}>');
    expect(src("api/share.ts")).toContain('const slug = route.id === "gift-guides" ? HUB_SHELL_KEY : giftGuideSlug(route.id);');
    expect(HUB_SHELL_ROWS).toBeGreaterThan(2);
  });

  it("keeps the header, the tiles and the first Top 10 rows; nothing after; first photos eager and preloaded", () => {
    const out = trimHubMarkup(rendered(10));
    expect(out).not.toBeNull();
    const kept = parse(`<!doctype html><html><body>${out!.html}</body></html>`);
    expect(kept.querySelector("h1")?.textContent).toBe("Holiday gift guides");
    expect(kept.querySelector("[data-gift-tile=her]")).not.toBeNull();
    expect(kept.querySelectorAll("[data-gift-pick]")).toHaveLength(HUB_SHELL_ROWS);
    expect(kept.querySelector("[data-later], style, nav, footer, .gg-side, [id]")).toBeNull();
    expect(out!.preloads.map((p) => p.href)).toEqual(Array.from({ length: HUB_SHELL_PRELOADS }, (_, i) => `/t${i}.webp`));
    expect(kept.querySelector("[data-gift-pick] a")?.getAttribute("href")).toBe("https://go.shopmy.us/p-0");
    // Inventory floor: the kept top holds the Search button and one Save button per kept row; with no button kept,
    // the loop below would pass having checked nothing.
    const buttons = [...kept.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(HUB_SHELL_ROWS);
    for (const b of buttons) expect(b.hasAttribute("disabled")).toBe(true);
    expect(trimHubMarkup(rendered(0))).toBeNull();
  });

  it("a shell with its own rules uses them; the guides keep the shared sheet", () => {
    const html = `<html><head></head><body><div id="root"><div id="boot-loader"></div></div></body></html>`;
    expect(withGuideShell(html, { html: "<p>hub</p>", preloads: [], css: ".hub{}" }, ".shared{}")).toContain("<style>.hub{}");
    expect(withGuideShell(html, { html: "<p>her</p>", preloads: [] }, ".shared{}")).toContain("<style>.shared{}");
    expect(HUB_SHELL_KEY).toMatch(/^_/);
  });

  it("the hand-off keeps it for a signed-out plain visit to the hub only", () => {
    vi.useFakeTimers();
    const page = () => { document.body.innerHTML = `<div id="root"><div id="boot-loader"><div id="${GUIDE_SHELL_ID}">x</div></div></div>`; };
    page();
    adoptGuideShell("/gift-guides", false);
    expect(document.getElementById(GUIDE_SHELL_ID)?.parentElement).toBe(document.body);
    page();
    adoptGuideShell("/gift-guides/", false);
    expect(document.getElementById(GUIDE_SHELL_ID)?.parentElement).toBe(document.body);
    for (const [signedIn, search] of [[true, ""], [false, "?find=1"]] as const) {
      page();
      adoptGuideShell("/gift-guides", signedIn, document, search);
      expect(document.getElementById(GUIDE_SHELL_ID)).toBeNull();
    }
  });

  it("the hub keeps it until its own Top 10 is drawn", () => {
    const page = src("src/pages/info/GiftGuides.tsx");
    expect(page).toContain("const hubWaits = !rawSlug && code === undefined && !TOP10_NEEDED_GUIDES.every((s) => picksReady(s));");
    expect(page).toMatch(/if \(hubWaits\) return \(\) => dropGuideShell\(\);\s*if \(!guideSlug \|\| listDrawn\) dropGuideShell\(\);/);
  });
});
