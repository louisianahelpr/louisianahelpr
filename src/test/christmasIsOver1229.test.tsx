/**
 * Owner 2026-12-29: "Clean up my shop my and website app. Christmas is over". One date (GUIDE_SEASON_LAST_DAY,
 * src/lib/guideSeason.mjs) takes the whole site out of the holidays. This reads every gift page's served head and body,
 * every search page, the menus and the landing on that evening and allows a Christmas word only on the pages that are
 * Christmas by nature, which keep their address and leave every list. It also proves the words come back in season.
 *
 * @mutate src/content/guideSearch.mjs | (guideSeasonOver() ? toEveryday(text) : text) | text
 * @mutate src/content/guideSearchPages.mjs | && !(CHRISTMAS_ONLY.has(page.slug) && guideSeasonOver()) | && true
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | !seasonOver && printables.length > 0 | printables.length > 0
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | !(seasonOver && t.to === SANTA_PATH) | true
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx | holidays ? "gg-greet" : "gg-greet gg-greet-any" | "gg-greet"
 * @mutate src/pages/profile/giftCards/OccasionChips.tsx | o.id !== "holidays" \|\| !guideSeasonOver() | true
 * @mutate api/share.ts | if (id === "gift-guides" && over) return | if (id === "gift-guides" && !id) return
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";
import { buildSeoData } from "@/prerender/seoData";
import { SEARCH_PAGES, searchPageBySlug, searchPageSiblings, searchPagesOf } from "@/content/guideSearchPages.mjs";
import { LIVE_GUIDES_1121 } from "@/content/giftGuideLive.mjs";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { qaEs } from "@/content/giftGuidesEsQa";
import { catalogGuideQa, dealsDayQa } from "@/lib/guideQa.mjs";
import { GiftGuideLanding } from "@/pages/info/giftGuides/GiftGuideLanding";
import { GiftGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesSidebar";
import { GiftGuidesBand } from "@/components/landing/GiftGuidesBand";
import { OccasionChips } from "@/pages/profile/giftCards/OccasionChips";
import Footer from "@/components/Footer";

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));

const SEASON = /christmas|holiday|santa|stocking stuffer|black friday|cyber monday|navid/i;
const SEASON_DAY = "2026-12-28";
const TODAY = "2026-12-29";
const day = (ymd: string) => vi.setSystemTime(new Date(`${ymd}T18:00:00Z`));
/** The gift pages that are about Christmas itself: they keep their address and their words, and no list names them. */
const CHRISTMAS_PAGES = ["secret-santa-gifts-under-25"];

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); localStorage.clear(); day(TODAY); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const draw = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>).container;

describe("Christmas is over: what a visitor sees", () => {
  it("the landing band, the guides landing, the menu and the footer say no season word", () => {
    for (const ui of [<GiftGuidesBand key="b" />, <GiftGuideLanding key="l" />, <GiftGuidesMenu key="m" active={null} />, <Footer key="f" />]) {
      expect(draw(ui).textContent).not.toMatch(SEASON);
      cleanup();
    }
  });

  it("the candy-cane greeting is plain, and the menu keeps only what works all year", () => {
    expect(draw(<GiftGuideLanding />).querySelector("[data-gift-greeting]")?.className).toContain("gg-greet-any");
    cleanup();
    const menu = draw(<GiftGuidesMenu active={null} />);
    expect(menu.querySelector('a[href="/gift-guides/draw-names"], a[href^="/gift-guides/printables"], a[href^="/holidays"]')).toBeNull();
    for (const href of ["/gift-guides/her", "/gift-guides/him", "/gift-guides/kids", "/gift-guides/cyber-monday", "/gift-guides/planner", "/gift-guides/swipe"]) expect(menu.querySelector(`a[href="${href}"]`), href).not.toBeNull();
  });

  it("every search page reads for any day at the same address; the Secret Santa page leaves the lists", () => {
    expect(SEARCH_PAGES.length).toBeGreaterThan(30);
    for (const { slug } of SEARCH_PAGES) {
      const p = searchPageBySlug(slug)!;
      if (CHRISTMAS_PAGES.includes(slug)) expect(p.title).toContain("Secret Santa");
      else expect([p.lead, p.name, p.h1, p.title, p.description, p.intro].join("\n"), slug).not.toMatch(new RegExp(`${SEASON.source}| 2026`, "i"));
    }
    const listed = [...["her", "him", "kids"].flatMap(searchPagesOf), ...SEARCH_PAGES.flatMap((p) => searchPageSiblings(p, 99))].map((p) => p.slug);
    expect(listed).not.toContain(CHRISTMAS_PAGES[0]);
    expect(listed).toContain("louisiana-christmas-gifts");
  });

  it("the Spanish follows: no season word, and every new question has its Spanish", () => {
    expect([giftGuidesEs.title, giftGuidesEs.priceSection?.["stocking-stuffers"], giftGuidesEs.menuHint?.after, giftGuidesEs.dealsTitle].join("\n")).not.toMatch(/navid|media|imprimibles/i);
    const pick = (name: string, price: number) => ({ name, price, priceAt: TODAY, store: "Walmart" });
    const items = [
      ...catalogGuideQa("her", [pick("Mug", 5), pick("Candle", 15)], TODAY),
      ...catalogGuideQa("bluey", [pick("Mug", 5), pick("Candle", 15)], TODAY),
      ...dealsDayQa("cyber-monday", [], TODAY, { codes: 2, sales: 3 }),
      ...dealsDayQa("cyber-monday", [], TODAY, { codes: 0, sales: 0 }),
    ];
    expect(items.length).toBeGreaterThan(6);
    for (const i of items) {
      expect(`${i.q} ${i.a}`).not.toMatch(SEASON);
      const es = qaEs.item!(i);
      expect(es.q, i.q).toMatch(/^¿/);
      expect(es.a, i.a).not.toBe(i.a);
      expect(`${es.q} ${es.a}`).not.toMatch(/navid|fiestas/i);
    }
  });

  it("a gift card is not offered as Happy holidays until next season", () => {
    const chips = () => [...draw(<OccasionChips occasionId="birthday" setOccasionId={() => {}} />).querySelectorAll("button")].map((b) => b.textContent);
    expect(chips()).toContain("Birthday");
    expect(chips()).not.toContain("Happy holidays");
    day(SEASON_DAY);
    expect(chips()).toContain("Happy holidays");
  });

  it("the season's words come back with the date", () => {
    day(SEASON_DAY);
    expect(searchPageBySlug("stocking-stuffers-for-men")?.h1).toBe("Stocking stuffers for men");
    expect(G.priceSection["stocking-stuffers"]).toBe("Stocking stuffers under $10");
    expect(draw(<GiftGuidesMenu active={null} />).querySelector('a[href="/gift-guides/draw-names"]')).not.toBeNull();
  });
});

describe("Christmas is over: what Google and link previews read", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  beforeAll(async () => {
    ensureOgShellSnapshot(resolve(__dirname, "../.."));
    const data = await buildSeoData();
    vi.doMock(resolve(__dirname, "../../scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
    vi.stubGlobal("fetch", async () => new Response("[]", { status: 200 }));
    handler = (await import(/* @vite-ignore */ ["..", "..", "api", "share"].join("/"))).default;
  }, 120_000);
  const served = async (id: string) => (await handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=page&_id=${id}`))).text();

  it("no live gift page's head or our own words around its picks say a season", async () => {
    const pages = ["gift-guides", "gift-guides/swipe", "gift-guides/planner", ...LIVE_GUIDES_1121.map((s) => `gift-guides/${s}`), ...SEARCH_PAGES.filter((p) => !CHRISTMAS_PAGES.includes(p.slug)).map((p) => `gift-guides/${p.slug}`)];
    expect(pages.length).toBeGreaterThan(45);
    for (const id of pages) {
      const html = await served(id);
      const head = [...html.matchAll(/<title>([^<]*)|(?:property|name)="(?:og:title|og:description|og:image:alt|description|twitter:title|twitter:description)" content="([^"]*)"/g)].map((m) => m[1] ?? m[2]).join("\n");
      expect(head.length, id).toBeGreaterThan(40);
      expect(head, id).not.toMatch(SEASON);
      // The picks' own product names stay as the store writes them, so the list of picks is left out.
      const main = /<main id="seo-page"[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
      const ours = main.replace(/<ol>[\s\S]*?<\/ol>/g, "");
      const h1 = /<h1>([^<]*)/.exec(ours)?.[1] ?? "";
      expect(h1, id).not.toMatch(SEASON);
      expect([...ours.matchAll(/<a href="\/[^"]*">([^<]*)/g)].map((m) => m[1]).join("\n"), id).not.toMatch(SEASON);
    }
  }, 120_000);

  it("the shared pictures carry no holiday words, and the files are there", async () => {
    for (const [id, file] of [["gift-guides", "gift-guides/landing-any-day.jpg"], ["gift-guides/cyber-monday", "gift-guides/og-wide/deals.jpg"]]) {
      expect(await served(id), id).toContain(`property="og:image" content="https://www.louisianahelpr.com/${file}?v=`);
      expect(existsSync(resolve(__dirname, "../../public", file)), file).toBe(true);
    }
    day(SEASON_DAY);
    expect(await served("gift-guides")).toContain("landing-plaid-v5.jpg");
  });
});
