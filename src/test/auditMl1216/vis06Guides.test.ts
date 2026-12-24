/**
 * Audit 12-16 lane vis-06: gift guide fixes (V-489, V-506, V-508, V-510, V-511).
 *
 * @mutate src/pages/info/giftGuides/notMonsterJam.ts | /\b(?:men\|women\|adult\|adults)['’]?s?\b/i.test(name) | /\b(?:adult\|adults)\b/i.test(name)
 */
import { describe, expect, it } from "vitest";
import { catalogGuideQa, shortName } from "@/lib/guideQa.mjs";
import { themeGuideSearch } from "@/content/themeGuideSearch.mjs";
import { SEARCH_PAGES } from "@/content/guideSearchPages.mjs";
import { adultSize, grownUpLego } from "@/pages/info/giftGuides/notMonsterJam";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";

describe("vis-06 gift guides", () => {
  it("V-489: an answer names a gift by its short name", () => {
    expect(shortName("Big Chill Women's Quilted Puffer Coat with Faux Fur Hood")).toBe("Big Chill Women's Quilted Puffer Coat");
    expect(shortName("Bluey Jumbo Coloring Book, 64 Pages")).toBe("Bluey Jumbo Coloring Book");
    expect(shortName("Stanley (Rose)")).toBe("Stanley (Rose)");
    const today = "2026-12-10";
    const qa = catalogGuideQa("her", [
      { name: "Big Chill Women's Quilted Puffer Coat with Faux Fur Hood", price: 30, priceAt: "2026-12-01" },
      { name: "Kiehl's Creme de Corps Whipped Body Butter, 6.8 oz", price: 40, priceAt: "2026-12-01" },
    ], today);
    const text = qa.map((x) => x.a).join(" ");
    expect(text).toContain("Big Chill Women's Quilted Puffer Coat (~$30)");
    expect(text).toContain("Kiehl's Creme de Corps Whipped Body Butter (~$40)");
    expect(text).not.toContain("Faux Fur Hood");
  });

  it("V-510: party plates and napkins are not the stocking stuffers an answer leads with", () => {
    const at = "2026-12-01";
    const qa = catalogGuideQa("kpop-demon-hunters", [
      { name: "KPop Demon Hunters 9-inch Dinner Plates, 8 ct", price: 2, priceAt: at, store: "Walmart" },
      { name: "KPop Demon Hunters Lunch Napkins, 16 ct", price: 2, priceAt: at, store: "Walmart" },
      { name: "KPop Demon Hunters Keychain", price: 5, priceAt: at, store: "Walmart" },
      { name: "KPop Demon Hunters Stickers", price: 6, priceAt: at, store: "Walmart" },
      { name: "KPop Demon Hunters Lip Gloss", price: 7, priceAt: at, store: "Walmart" },
    ], "2026-12-10");
    const stock = qa.find((x) => /stocking stuffers/.test(x.q))!;
    expect(stock.a).toMatch(/A few: KPop Demon Hunters Keychain/);
    expect(stock.a).not.toMatch(/Plates|Napkins/);
  });

  it("V-506: the jewelry & bags page says accessories too", () => {
    const p = SEARCH_PAGES.find((x) => x.slug === "jewelry-and-bag-gifts-for-her")!;
    expect(p.lead).toBe("jewelry, bags & accessories");
    expect(p.h1).toMatch(/accessory/);
  });

  it("V-508: grown-up clothing on a kids theme guide says Adult size (English and Spanish)", () => {
    expect(adultSize("kpop-demon-hunters", "KPop Demon Hunters Men's Huntrix Poster Oversized Tee")).toBe(true);
    expect(adultSize("kpop-demon-hunters", "Men's & Big Men's Huntrix Graphic Jersey")).toBe(true);
    expect(adultSize("kpop-demon-hunters", "Kpop Demon Hunters Women's Derpy 3D Slipper")).toBe(true);
    expect(adultSize("kpop-demon-hunters", "KPop Demon Hunters Girls' Tee")).toBe(false);
    expect(adultSize("her", "Women's Puffer Coat")).toBe(false);
    expect(G.adultSize).toBe("Adult size");
    expect(giftGuidesEs.adultSize).toBe("Talla de adulto");
  });

  it("V-511: LEGO says kids and grown-up builders; grown-up sets with no age say so", () => {
    expect(themeGuideSearch("LEGO", [{ name: "LEGO City Fire Truck", price: 20, priceAt: "2026-12-01", store: "Walmart" }], 1, "2026-12-10")?.intro)
      .toMatch(/^LEGO Christmas gifts for kids and grown-up builders/);
    expect(grownUpLego("lego", "LEGO Architecture Tower Bridge", false)).toBe(true);
    expect(grownUpLego("lego", "LEGO Ideas Van Gogh The Starry Night", false)).toBe(true);
    expect(grownUpLego("lego", "LEGO Art Japanese Cherry Blossom Landscape", false)).toBe(true);
    expect(grownUpLego("lego", "LEGO Architecture Tower Bridge", true)).toBe(false);
    expect(grownUpLego("lego", "LEGO City Fire Truck", false)).toBe(false);
    expect(giftGuidesEs.grownUpBuilders).toBeTruthy();
  });
});
