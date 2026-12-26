/**
 * V-494 (audit 2026-12-22): the Bluey guide opened on ~$1 prices last read on 11-24 and a 4th of July shirt.
 *  1. A price under $2 on a themed kids guide shows only when it was read after 11-24; one that could not be confirmed
 *     (scripts/giftGuidePriceUnconfirmed1222.mjs) stays in the guide, last, with no price on the card.
 *  2. The patriotic tee is out of the Bluey Christmas guide.
 * @mutate scripts/giftGuidePriceUnconfirmed1222.mjs |   if (!PRICE_UNCONFIRMED_1222.has(row?.href)) return row; |   return row;
 * @mutate scripts/giftGuidePriceUnconfirmed1222.mjs |   "https://walmrt.us/49exio4", // |   // "https://walmrt.us/49exio4", //
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICE_UNCONFIRMED_1222, dropUnconfirmedPrice } from "../../scripts/giftGuidePriceUnconfirmed1222.mjs";
import { themePicks1124, themeRows1124 } from "../../scripts/giftGuideThemes1124.mjs";
import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";
import { pickPriceShown } from "@/lib/pickPriceShown.mjs";

type P = { name: string; href: string; price?: number; priceAt?: string };
const chunk = (slug: string): P[] => JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")).picks;
const GUIDES = [...KIDS_THEME_GUIDES_1124];

describe("V-494: under-$2 prices nobody confirmed are not shown", () => {
  it.each(GUIDES)("%s: no price under $2 rests on the 11-24 read, on the page data and from the builder", (slug) => {
    for (const list of [chunk(slug), themePicks1124(slug) as P[]]) {
      const old = list.filter((p) => p.price !== undefined && p.price < 2 && (p.priceAt ?? "") <= "2026-11-24").map((p) => p.name);
      expect(old).toEqual([]);
    }
  });

  it("each listed pick is still in its guide, after every priced one, and shows no price", () => {
    const all = GUIDES.flatMap(chunk);
    for (const href of PRICE_UNCONFIRMED_1222) {
      const found = all.filter((p) => p.href === href);
      expect(found.length, href).toBeGreaterThan(0);
      for (const p of found) expect(pickPriceShown(p.price, p.priceAt, "2026-11-25"), p.name).toBe(false);
    }
  });

  it.each(["bluey", "marvel"])("%s does not open on an unconfirmed price: those picks come last", (slug) => {
    const hrefs = chunk(slug).map((p) => p.href);
    const listed = hrefs.filter((h) => PRICE_UNCONFIRMED_1222.has(h));
    expect(listed.length).toBeGreaterThan(0);
    expect(hrefs.slice(-listed.length)).toEqual(listed);
  });

  // Audit 12-25: the guide still opened on a $1 coloring book whose price was 24 days old.
  it("Bluey's first row is not a $1 price", () => {
    expect(chunk("bluey")[0].price ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("any other pick keeps its price day", () => {
    const pick = { href: "https://walmrt.us/not-listed", price: 1, priceAt: "2026-12-01" };
    expect(dropUnconfirmedPrice(pick)).toBe(pick);
  });

  it("the Bluey Christmas guide has no patriotic shirt", () => {
    expect(chunk("bluey").filter((p) => /patriotic/i.test(p.name))).toEqual([]);
    expect(themeRows1124("bluey").filter((r) => /patriotic/i.test(r.name))).toEqual([]);
  });
});
