/**
 * Owner 2026-11-29 11:35 PM: "Black Friday deals, Thanksgiving banner, and small business Saturday are over. Remove
 * that." The Black Friday page (and the Sam's Club Black Friday guide and the old one-page deals address) and the Small
 * Business Saturday page are off the site: not live (giftGuideLive.mjs ENDED_PAGES_1129), no menu row, Holiday Hub link,
 * search row, sitemap or llms.txt line. Their old links never 404 (hundreds of pins, Threads replies and Facebook posts
 * point at them): each is a permanent redirect in vercel.json (before any JS), and in the app newSlugFor and the router
 * send it to the same place (Black Friday pages to Cyber Monday, Small Business Saturday to the landing). The
 * Thanksgiving banner printable is switched off. Cyber Monday stays live.
 *
 * @mutate src/content/giftGuideLive.mjs | "cyber-monday"].filter((s) => !isEndedPage(s)); | "cyber-monday"];
 * @mutate src/content/giftGuideCatalog.ts | if (isEndedPage(slug)) return ENDED_PAGES_1129[slug] \|\| null; | if (isEndedPage(slug)) return null;
 * @mutate src/content/giftGuides.ts | { id: "cyber-monday", label: "Holiday Deals" }, | { id: "black-friday", label: "Black Friday" }, { id: "cyber-monday", label: "Holiday Deals" },
 * @mutate src/content/printables.ts | off; the files stay for next year.\n    ready: false, | off; the files stay for next year.\n    ready: true,
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENDED_PAGES_1129, LIVE_GUIDES_1121, isLiveGuide } from "@/content/giftGuideLive.mjs";
import { newSlugFor, guideBySlug } from "@/content/giftGuideCatalog";
import { oldDealsTarget } from "@/content/giftGuideDeals.mjs";
import { giftGuides as G } from "@/content/giftGuides";
import { PRINTABLES, shownPrintables } from "@/content/printables";
import { blankComments } from "./helpers/blankNonCode";

type Redirect = { source: string; destination: string; permanent?: boolean; has?: unknown };
const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as { redirects: Redirect[] };
const redirectFor = (source: string) => vercel.redirects.find((r) => r.source === source && !r.has);

/** Where each ended page must land (Small Business Saturday: the sponsors page's Louisiana Shops & Makers, audit 11-30 #101). */
// FTU-1512: each carries ?from=, so the page it opens says why (giftGuides.ts endedFrom).
const EXPECTED: Record<string, string> = {
  "black-friday": "/gift-guides/cyber-monday?from=black-friday",
  "sams-club-black-friday": "/gift-guides/cyber-monday?from=black-friday",
  "black-friday-cyber-monday": "/gift-guides/cyber-monday?from=black-friday",
  "small-business-saturday": "/gift-guides/25-days-sponsors?from=sbs#louisiana-shops",
};

describe("Black Friday, Small Business Saturday and the Thanksgiving banner are off (owner 11-29)", () => {
  it("the ended pages are exactly the expected ones, none live, and Cyber Monday stays live", () => {
    expect(Object.keys(ENDED_PAGES_1129).length).toBeGreaterThan(3);
    expect(Object.keys(ENDED_PAGES_1129).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const slug of Object.keys(EXPECTED)) {
      expect(isLiveGuide(slug), slug).toBe(false);
      expect(guideBySlug(slug), slug).toBeUndefined();
    }
    expect(LIVE_GUIDES_1121).toContain("cyber-monday");
    expect(LIVE_GUIDES_1121).toContain("her");
  });

  it("each old address answers a permanent redirect in vercel.json to its page", () => {
    for (const [slug, to] of Object.entries(EXPECTED)) {
      const r = redirectFor(`/gift-guides/${slug}`);
      expect(r, slug).toBeDefined();
      expect(r?.destination, slug).toBe(to);
      expect(r?.permanent, slug).toBe(true);
    }
    expect(redirectFor("/gift-guides/black-friday/:path*")?.destination).toBe(EXPECTED["black-friday"]);
    expect(redirectFor("/gift-guides/small-business-saturday/:path*")?.destination).toBe(EXPECTED["small-business-saturday"]);
    // The short addresses go straight to the final page (no chain through an ended page).
    expect(redirectFor("/black-friday")?.destination).toBe(EXPECTED["black-friday"]);
    expect(redirectFor("/small-business-saturday")?.destination).toBe(EXPECTED["small-business-saturday"]);
    expect(redirectFor("/shop-small")?.destination).toBe("/gift-guides");
    // No redirect anywhere lands on an ended page.
    const ended = new Set(Object.keys(EXPECTED).map((s) => `/gift-guides/${s}`));
    expect(vercel.redirects.filter((r) => ended.has(r.destination)).map((r) => r.source)).toEqual([]);
  });

  it("in the app an old link opens the same page (newSlugFor, the old one-page address)", () => {
    for (const [slug, to] of Object.entries(EXPECTED)) {
      const moved = newSlugFor(slug);
      expect(moved ? `/gift-guides/${moved}` : "/gift-guides", slug).toBe(to);
    }
    expect(oldDealsTarget("")).toBe("cyber-monday");
    expect(oldDealsTarget("#small-business-saturday")).toBe("cyber-monday");
  });

  it("no menu row, Holiday Hub link, sitemap, llms.txt or search row names an ended page", () => {
    expect(G.sideDeals.map((d) => d.id)).toEqual(["cyber-monday"]);
    const hub = blankComments(readFileSync("src/pages/info/holidays/HolidayHub.tsx", "utf8"));
    const guides = blankComments(readFileSync("src/pages/info/GiftGuides.tsx", "utf8"));
    for (const slug of Object.keys(EXPECTED)) {
      expect(hub.includes(`/gift-guides/${slug}`), `HolidayHub ${slug}`).toBe(false);
      expect(guides.includes(`/gift-guides/${slug}`), `GiftGuides ${slug}`).toBe(false);
      expect(readFileSync("public/sitemap.xml", "utf8").includes(`/gift-guides/${slug}<`), `sitemap ${slug}`).toBe(false);
      expect(readFileSync("public/llms.txt", "utf8").includes(`/gift-guides/${slug})`), `llms ${slug}`).toBe(false);
    }
    const index = JSON.parse(readFileSync("src/content/giftGuideSearchIndex.json", "utf8")) as unknown;
    const text = JSON.stringify(index);
    for (const slug of Object.keys(EXPECTED)) expect(text.includes(`"${slug}"`), `search ${slug}`).toBe(false);
  });

  it("the Thanksgiving banner is off and the Christmas banners stay", () => {
    const shown = shownPrintables(PRINTABLES).map((p) => p.id);
    expect(PRINTABLES.some((p) => p.id === "thanksgiving-banner")).toBe(true);
    expect(shown).not.toContain("thanksgiving-banner");
    expect(shown.filter((id) => id.startsWith("merry-christmas")).length).toBeGreaterThan(2);
  });
});
