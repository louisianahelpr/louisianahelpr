/**
 * GUIDES AUDIT 12-01, PACKET A1 (~/.lh-shots/guides-audit-1201/FINDINGS.md): the reads the 12-01 price + stock sweep
 * already had, applied (scripts/giftGuidePrices1201.mjs, scripts/giftGuidePriceRecheck.mjs, scripts/giftGuideSoldOut1201.mjs).
 * Checked on the committed chunks the live guides read AND on what the builders build:
 *  1. A1-2: a 12-01 read the sweep left "ok" (under its $3 and 10% line) is the card's price now, dated 12-01. The reads
 *     below are copied from the sweep's results files, not from the module, so the check is two-way.
 *  2. A1-1: a 12-01 read equal to the guide's price keeps the price and moves only the day, on Her/Him/Kids (Amazon, via
 *     PRICES_1201), the theme guides and the 25 Days sponsors page.
 *  3. A1-3: the three confirmed sold-outs are hidden (and still in their rows).
 *  4. A1-4: the Anoumcy leopard joggers link the leopard child, not the khaki one.
 *  5. The FAQ "How current are the prices?" is read from the picks' own days (src/lib/guideQa.mjs), never a fixed date,
 *     so a re-dated page says Dec 1.
 * @mutate scripts/giftGuidePrices1201.mjs |   "https://go.shopmy.us/p-110724465": 8.24, |   "https://go.shopmy.us/p-110724465": 10.99,
 * @mutate scripts/giftGuidePrices1201.mjs |   "https://walmrt.us/4tlOkKr": 3.47, |   "https://walmrt.us/4tlOkKrX": 3.47,
 * @mutate scripts/giftGuideSoldOut1201.mjs |   "https://walmrt.us/48HyqQU": "out", |   "https://walmrt.us/48HyqQUX": "out",
 * @mutate src/lib/guideQa.mjs |   return `Prices were checked ${checkedDays(days[0], days[days.length - 1], "en-US")}, rounded | return `Prices were checked ${checkedDays("2026-11-21", "2026-11-21", "en-US")}, rounded
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICES_1201, PRICES_AT_1201, SWAPS_1201 } from "../../scripts/giftGuidePrices1201.mjs";
import { soldOut1201 } from "../../scripts/giftGuideSoldOut1201.mjs";
import { her1121Picks } from "../../scripts/giftGuideHer1121.mjs";
import { him1121Picks, kids1121Picks } from "../../scripts/giftGuideHimKids1121.mjs";
import { themePicks1124, themeRows1124 } from "../../scripts/giftGuideThemes1124.mjs";
import { catalogGuideQa } from "@/lib/guideQa.mjs";

type P = { name: string; href: string; price?: number; priceAt?: string };
const chunk = (slug: string): P[] => JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")).picks;
const BUILT: Record<string, () => P[]> = {
  her: () => her1121Picks() as P[],
  him: () => him1121Picks() as P[],
  kids: () => kids1121Picks() as P[],
  "numberblocks": () => themePicks1124("numberblocks") as P[],
  "pokemon": () => themePicks1124("pokemon") as P[],
  "melissa-and-doug": () => themePicks1124("melissa-and-doug") as P[],
  "bluey": () => themePicks1124("bluey") as P[],
  "marvel": () => themePicks1124("marvel") as P[],
};
const lists = (slug: string): P[][] => [chunk(slug), ...(BUILT[slug] ? [BUILT[slug]()] : [])];

// [guide, link, price read 12-01 (the sweep's results file), name start]
const MOVED: [string, string, number, string][] = [
  ["her", "https://mavely.app.link/vRv8iAthk8b", 3.99, "SHINE Women's Holiday Crew Socks"], // results-other: Kohl's prd-3840392 sale $3.99
  ["him", "https://www.amazon.com/dp/B00P4WVQNE?tag=louisianahelpr-20", 18.48, "Clinique For Men Post-Shave Soother"], // results-amazon-r2
  ["numberblocks", "https://go.shopmy.us/p-110724465", 8.24, "Numberblocks Number Fun Phone"], // NB26, Kohl's prd-8429535 search card $8.24 Sale
  ["pokemon", "https://go.shopmy.us/p-110703468", 12.99, "Jumping Beans Boys Pikachu Kanto"], // PKX055, Kohl's prd-8186070 $12.99 Reg
  ["melissa-and-doug", "https://go.shopmy.us/p-110720214", 8.99, "Melissa & Doug Water WOW! Fairy Tale Pad"], // MK097, Kohl's prd-4568598 $8.99
];
// [guide, link, the price it already showed (the read equals it), name start]
const REDATED: [string, string, number, string][] = [
  ["her", "https://www.amazon.com/dp/B079FV8PLK?tag=louisianahelpr-20", 3.17, "Sally Hansen Insta-Dri"], // results-amazon
  // Bluey Jumbo Coloring Book left this list on 12-26: its $1 shows no more (giftGuidePriceUnconfirmed1222.mjs).
  ["bluey", "https://walmrt.us/4tlOkKr", 3.47, "Bluey Lip Gloss Set"], // results-walmart, productLookup, sold by Walmart
  ["25-days-sponsors", "https://www.faulkcalls.com/product-page/duck-goose-set", 79.95, "Faulk's GS-12"], // results-other-r2
];

describe("guides audit 12-01 A1: reads we already had, applied", () => {
  it("adds hundreds of 12-01 reads (inventory floor)", () => {
    expect(Object.keys(PRICES_1201).length).toBeGreaterThan(1000);
    expect(Object.values(PRICES_1201).every((p) => p > 0)).toBe(true);
  });

  it.each(MOVED)("A1-2 %s shows the 12-01 read %s", (slug, href, price, name) => {
    expect(PRICES_1201[href]).toBe(price);
    for (const list of lists(slug)) {
      const hits = list.filter((p) => p.href === href);
      expect(hits.length, name).toBe(1);
      expect(hits[0].name.startsWith(name), hits[0].name).toBe(true);
      expect([hits[0].price, hits[0].priceAt]).toEqual([price, PRICES_AT_1201]);
    }
  });

  it.each(REDATED)("A1-1 %s keeps its price and is dated 12-01: %s", (slug, href, price, name) => {
    for (const list of lists(slug)) {
      const hits = list.filter((p) => p.href === href);
      expect(hits.length, name).toBeGreaterThan(0);
      for (const p of hits) {
        expect(p.name.startsWith(name), p.name).toBe(true);
        expect([p.price, p.priceAt]).toEqual([price, PRICES_AT_1201]);
      }
    }
  });

  it("A1-3: the three confirmed sold-outs are hidden from every chunk, and still in their rows", () => {
    const tiktok = "https://www.anrdoezrs.net/click-101930553-17099898?url=https%3A%2F%2Fwww.tiktok.com%2Fview%2Fproduct%2F1731500414927410110";
    const out: [string, (h: string) => boolean][] = [
      ["kids", (h) => h.startsWith(tiktok) && h.endsWith("&cjsku=1731500414927410110")],
      ["marvel", (h) => h === "https://walmrt.us/48HyqQU"],
      ["pokemon", (h) => h === "https://walmrt.us/4jaqWLc"],
    ];
    for (const [slug, is] of out) {
      for (const list of lists(slug)) expect(list.filter((p) => is(p.href)).map((p) => p.name), slug).toEqual([]);
    }
    expect(soldOut1201("https://walmrt.us/48HyqQU")).toBe(true);
    expect(soldOut1201("https://walmrt.us/4jaqWLc")).toBe(true);
    expect(themeRows1124("marvel").some((r: { href: string }) => r.href === "https://walmrt.us/48HyqQU")).toBe(true);
    expect(themeRows1124("pokemon").some((r: { href: string }) => r.href === "https://walmrt.us/4jaqWLc")).toBe(true);
    // The same Pikachu ornament stays on Pokemon through her own Kohl's add (PKX088).
    expect(chunk("pokemon").some((p) => p.href === "https://go.shopmy.us/p-110706721")).toBe(true);
  });

  it("A1-4: the Anoumcy joggers link the in-stock leopard child at $38.99", () => {
    expect(SWAPS_1201["https://www.amazon.com/dp/B0FVFV7V1R?tag=louisianahelpr-20"]).toEqual({ href: "https://www.amazon.com/dp/B0HPNN1XMS?tag=louisianahelpr-20", price: 38.99 });
    for (const list of lists("her")) {
      expect(list.some((p) => p.href.includes("B0FVFV7V1R"))).toBe(false);
      const hits = list.filter((p) => p.href === "https://www.amazon.com/dp/B0HPNN1XMS?tag=louisianahelpr-20");
      expect(hits.map((p) => [p.name, p.price, p.priceAt])).toEqual([["Anoumcy Leopard Barrel Joggers", 38.99, PRICES_AT_1201]]);
    }
  });

  it("the prices FAQ reads the picks' own oldest day, so a page read on Dec 1 says Dec 1", () => {
    const faq = (picks: P[]) => catalogGuideQa("her", picks, "2026-12-01").find((q: { q: string }) => q.q === "How current are the prices?")?.a ?? "";
    const her = chunk("her");
    expect(faq(her.map((p) => ({ ...p, priceAt: p.price === undefined ? p.priceAt : PRICES_AT_1201 })))).toMatch(/^Prices were checked Dec 1,/);
    const oldest = her.filter((p) => typeof p.price === "number").map((p) => p.priceAt!).sort()[0];
    expect(faq(her)).toContain(new Date(`${oldest}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }));
  });
});
