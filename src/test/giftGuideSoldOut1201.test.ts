/**
 * GUIDE PRICE + STOCK SWEEP 12-01 (~/.lh-shots/price-sweep-1201/FIXES.md, confirmed.json), checked on the data the
 * live guides read:
 *  1. Prices that changed (scripts/giftGuidePrices1201.mjs): every listed link shows the price read 12-01, dated
 *     2026-12-01, on every live chunk that carries it AND from the builders, so it sits in the price section that price
 *     reads. A sample of reads is copied from the sweep's evidence (not from the module), so the check is two-way.
 *  2. Sold-out picks hidden until back (owner 12-01 pop-up "Hide until back"; scripts/giftGuideSoldOut1201.mjs): no live
 *     chunk shows a listed link, and each one is still in its builder's rows (hidden, never deleted), so deleting its
 *     line brings it back.
 * @mutate scripts/giftGuideHer1121.mjs |   return rankByPrice(onSale1201(rows.map(walmartRow1129).map(swapRow1201)).map(withPrice1126).map(withPrice1201)).map(({ row: r, priceRank }) => { |   return rankByPrice(rows.map(walmartRow1129).map(withPrice1126)).map(({ row: r, priceRank }) => {
 * @mutate scripts/giftGuideThemePicks.mjs |   const ranked = rankByPrice(onSale1201(allRows.map(walmartRow1129).map(swapRow1201)).map(withPrice1201).map(dropUnconfirmedPrice).map((r) => ({ ...r, sortPrice: Number(r.price) }))); |   const ranked = rankByPrice(allRows.map(walmartRow1129).map((r) => ({ ...r, sortPrice: Number(r.price) })));
 * @mutate scripts/giftGuidePrices1201.mjs |   "https://go.shopmy.us/p-111497791": 22, |   "https://go.shopmy.us/p-111497791": 17.6,
 */
import { PRICE_UNCONFIRMED_1222 } from "../../scripts/giftGuidePriceUnconfirmed1222.mjs";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICES_1201, PRICES_AT_1201, SWAPS_1201, pickAt1201, withPrice1201 } from "../../scripts/giftGuidePrices1201.mjs";
import { SOLD_OUT_1201, SOLD_OUT_ON_COVER_1201, onSale1201, soldOut1201 } from "../../scripts/giftGuideSoldOut1201.mjs";
import { HER_ROWS, her1121Picks } from "../../scripts/giftGuideHer1121.mjs";
import { HIM_1121, HIM_KEEPS_1123, HIM_LINKS_1123, HIM_POPULAR_1122, HIM_WALMART_1123, KIDS_1121, KIDS_KEEPS_1123, KIDS_LINKS_1123, KIDS_POPULAR_1122, him1121Picks, kids1121Picks } from "../../scripts/giftGuideHimKids1121.mjs";
import { HIM_ADDS_1124, KIDS_ADDS_1124 } from "../../scripts/giftGuideOwner1124.mjs";
import { HIM_ADDS_1122, KIDS_ADDS_1122 } from "../../scripts/giftGuideOwnerAdds1122.mjs";
import { themePicks1124, themeRows1124 } from "../../scripts/giftGuideThemes1124.mjs";
import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";
import { priceSectionId } from "@/lib/pickPriceShown.mjs";
import { walmartRow1129 } from "../../scripts/giftGuideWalmart1129.mjs";

type P = { name: string; href: string; price?: number; priceAt?: string; priceRank?: number };
const chunk = (slug: string): P[] => JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")).picks;
const LIVE = ["her", "him", "kids", ...KIDS_THEME_GUIDES_1124, "25-days-sponsors"];
const BUILT: Record<string, () => P[]> = {
  her: () => her1121Picks() as P[],
  him: () => him1121Picks() as P[],
  kids: () => kids1121Picks() as P[],
  ...Object.fromEntries(KIDS_THEME_GUIDES_1124.map((s) => [s, () => themePicks1124(s) as P[]])),
};

// [guide, link, price read 12-01 (the sweep's evidence), name start]
const READ: [string, string, number, string][] = [
  ["her", "https://www.amazon.com/dp/B0C246HFWN?tag=louisianahelpr-20", 12.99, "Loritta Long Plaid Winter Scarf"],
  ["her", "https://go.shopmy.us/p-111497791", 22, "Kitsch Cherry Print Oversized Satin Bonnet"],
  ["her", "https://go.shopmy.us/p-109153960", 14, "STIL Lined Journal"],
  ["25-days-sponsors", "https://crew-dog.com/products/lsu-landscape-embroidered-crewneck", 76.5, "Crew Dog LSU Landscape"],
  ["25-days-sponsors", "https://mantasleep.com/", 85, "Manta PRO Sleep Mask"],
];

describe("12-01 sweep: changed prices", () => {
  it("lists every 12-01 price on a live guide (1416 links: 205 round 1 + 105 round 2 (the Anoumcy joggers moved to SWAPS_1201) + 5 Walmart size swaps + guides audit A1: 304 reads under the sweep's line and 811 same-price re-dates = 1430, less the owner's 12-01 ~3:10 PM answers: 9 reseller-only picks hidden (X1) and 3 dropped cards (H1 Dermaplaners, T1 JCPenney set, T5 Macy's tonies), less the 2 finished Strand shows (PUB-13); each a real price)", () => {
    const n = Object.keys(PRICES_1201).length;
    expect(n).toBeGreaterThan(200);
    expect(n).toBe(1416);
    for (const p of Object.values(PRICES_1201)) expect(p > 0 && p < 100000 && Math.abs(Math.round(p * 100) - p * 100) < 1e-6).toBe(true);
  });

  it.each(READ)("%s shows the 12-01 read %s", (slug, href, price, name) => {
    const rows = chunk(slug).filter((p) => p.href === href);
    expect(rows.length, name).toBeGreaterThan(0);
    for (const p of rows) {
      expect(p.name.startsWith(name), p.name).toBe(true);
      expect([p.price, p.priceAt]).toEqual([price, PRICES_AT_1201]);
    }
  });

  it("every live chunk shows each listed link at its 12-01 price and day, and each link is on one", () => {
    const seen = new Set<string>();
    for (const slug of LIVE) {
      for (const p of chunk(slug)) {
        const want = PRICES_1201[p.href];
        if (want === undefined) continue;
        seen.add(p.href);
        // V-494 (12-26): a price nobody could confirm since shows none (giftGuidePriceUnconfirmed1222.mjs).
        const shown = PRICE_UNCONFIRMED_1222.has(p.href) ? [undefined, undefined] : [want, PRICES_AT_1201];
        expect([slug, p.name, p.price, p.priceAt]).toEqual([slug, p.name, ...shown]);
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(PRICES_1201).sort());
  });

  it("each builder's own output is its chunk, cheapest first, each pick in the section its price reads", () => {
    for (const [slug, build] of Object.entries(BUILT)) {
      const built = JSON.parse(JSON.stringify(build())) as P[];
      expect(chunk(slug), slug).toEqual(built);
      const priced = built.filter((p) => typeof p.price === "number");
      const ranks = priced.map((p) => p.price as number);
      expect(ranks, slug).toEqual([...ranks].sort((a, b) => a - b));
      for (const p of priced) if (PRICES_1201[p.href] !== undefined) expect(priceSectionId(p.price)).toBe(priceSectionId(PRICES_1201[p.href]));
    }
  });

  it("withPrice1201 / pickAt1201 change only a listed link's price and day", () => {
    const row = { href: "https://go.shopmy.us/p-111497791", price: 17.6, priceAt: "2026-11-26", name: "x" };
    expect(withPrice1201(row)).toEqual({ ...row, price: 22, sortPrice: 22, priceAt: PRICES_AT_1201 });
    expect(pickAt1201(row)).toEqual({ ...row, price: 22, priceAt: PRICES_AT_1201 });
    const other = { href: "https://example.com/not-listed", price: 5, priceAt: "2026-11-26" };
    expect(withPrice1201(other)).toBe(other);
    expect(pickAt1201(other)).toBe(other);
  });
});

describe("12-01 sweep: same item, in-stock size (round 2)", () => {
  it("the Carhartt Marquette quarter zip is on its in-stock Small child at $54.99, in place of the sold-out Large", () => {
    expect(Object.keys(SWAPS_1201)).toEqual(["https://www.amazon.com/dp/B0GXH48XN1?tag=louisianahelpr-20", "https://www.amazon.com/dp/B0FVFV7V1R?tag=louisianahelpr-20"]);
    for (const list of [chunk("him"), him1121Picks() as P[]]) {
      expect(list.some((p) => p.href.includes("B0GXH48XN1"))).toBe(false);
      const hits = list.filter((p) => p.href === "https://www.amazon.com/dp/B0GXGYPK83?tag=louisianahelpr-20");
      expect(hits.length).toBe(1);
      expect([hits[0].name, hits[0].price, hits[0].priceAt]).toEqual(["Carhartt Marquette Quarter Zip", 54.99, PRICES_AT_1201]);
    }
  });
});

// The 12 Walmart size swaps (covers-swaps-1201): [guide, old link (sold-out size), new walmrt.us link (in-stock size,
// made in Walmart Creator, header-checked to its walmart.com/ip id), price read 12-01, name start]. Copied from
// ~/.lh-shots/covers-swaps-1201/links.txt and OWNER-SOLD-OUT.md, not from the module, so the check is two-way.
const WALMART_SWAPS: [string, string, string, number, string][] = [
  ["her", "4f01xT8", "4joeVlg", 25, "Crocs Classic Cozzzy Slippers"],
  ["kids", "4zETfHG", "4A4P08M", 5.4, "Grinch Toddler Pajama Set"],
  ["kids", "4jaUUPc", "4ABtEAZ", 6.3, "Strawberry Shortcake Toddler Fleece Robe"],
  ["kids", "4jb5vcF", "4CyYTxQ", 6.3, "Minnie Mouse Toddler Fleece Robe"],
  ["monster-jam", "4jcFSs7", "4f1OyjW", 3.98, "Monster Jam Toddler Boys Button-Down Work Shirt"],
  ["monster-jam", "4eTKGkR", "4tvUbwJ", 13.98, "Monster Jam Toddler Boys Graphic Crewneck Sweatshirt"],
  ["monster-jam", "4AQqOHY", "4CAz3ti", 6, "Monster Jam Toddler Pajama Set"],
  ["monster-jam", "4jb9tSG", "4zWR3vp", 9, "Monster Jam Kids Slip-On Sneakers"],
  ["monster-jam", "4iUloWc", "3XCgDs0", 8, "Monster Jam Boys Long Sleeve Pajama Set"],
  ["monster-jam", "48DrEvG", "4f3WjWv", 12.59, "Monster Jam Toddler Boys Tee and Shortalls Set"],
  ["monster-jam", "4jBKeKI", "4B07NTf", 22.98, "Monster Jam Boys Sweatshirt and Joggers Set"],
  ["kpop-demon-hunters", "4AQxuWv", "3Xjzyru", 5, "KPop Demon Hunters Girls Slippers"],
];

describe("12-01 sweep: Walmart same item, in-stock size (covers-swaps-1201)", () => {
  it("no source file, chunk or hidden list keeps a sold-out size's old link", () => {
    const w = "https://walmrt.us/";
    const files = ["scripts/giftGuideSteals1124.mjs", "scripts/giftGuideKidsThemeMoves1124.mjs", "scripts/gift-guide-themes/monster-jam.json", "scripts/gift-guide-themes/kpop-demon-hunters.json", "src/content/giftGuideKidsTags.json", ...LIVE.map((g) => `src/content/giftGuidePicks/${g}.json`)];
    for (const [, o] of WALMART_SWAPS) {
      expect(soldOut1201(w + o), o).toBe(false);
      for (const file of files) expect(readFileSync(file, "utf8").includes(`walmrt.us/${o}"`), `${file} still has ${o}`).toBe(false);
    }
  });

  it.each(WALMART_SWAPS)("%s: %s -> %s is back on its new link at the in-stock size's price, and the sold-out link is gone", (slug, o, n, price, name) => {
    const w = "https://walmrt.us/";
    expect(soldOut1201(w + o)).toBe(false);
    for (const list of [chunk(slug), BUILT[slug]()]) {
      expect(list.some((p) => p.href === w + o)).toBe(false);
      const hits = list.filter((p) => p.href === w + n);
      expect(hits.length).toBe(1);
      expect(hits[0].name.startsWith(name), hits[0].name).toBe(true);
      expect(hits[0].price, hits[0].name).toBe(price);
      // A price that moved with the size is the 12-01 read, dated that day.
      if (PRICES_1201[w + n] !== undefined) expect(hits[0].priceAt).toBe(PRICES_AT_1201);
    }
  });

  it("each swapped Kids pick keeps its Kids filter tags on the new link", () => {
    const tags = (JSON.parse(readFileSync("src/content/giftGuideKidsTags.json", "utf8")) as { tags: Record<string, unknown> }).tags;
    for (const [slug, , n] of WALMART_SWAPS) if (slug === "kids" || n === "3Xjzyru") expect(tags[`walmrt.us/${n}`], n).toBeTruthy();
  });
});

describe("12-01 sweep: sold-out picks hidden until back", () => {
  const hidden = Object.keys(SOLD_OUT_1201);

  it("lists the sold-out owner picks of the live guides (114 hidden: 95 sold out + the 7 that were on covers until the 12-01 redraw + 3 from the guides audit 12-01 A1-3 + the 9 reseller-only picks of owner answer X1, 12-01 ~3:10 PM; the 12 Walmart size swaps are back on new links)", () => {
    expect(hidden.length).toBeGreaterThan(70);
    expect(hidden.length).toBe(114);
    expect(Object.values(SOLD_OUT_1201).filter((v) => v === "swap").length).toBe(0);
    // Sold out but drawn on a cover: stays listed until the cover is redrawn (a cover shows only its guide's products).
    // Every cover was redrawn 12-01 (covers-swaps-1201), so none is left waiting.
    const onCover = Object.keys(SOLD_OUT_ON_COVER_1201);
    expect(onCover.length).toBe(0);
    for (const h of ["https://walmrt.us/4CcMa3A", "https://walmrt.us/4kzyQjC", "https://walmrt.us/4zCOhLt", "https://go.shopmy.us/p-110918497", "https://go.shopmy.us/p-110916346", "https://www.amazon.com/dp/B0FJ3S78NR?tag=louisianahelpr-20", "https://www.amazon.com/dp/B0G4SCX27Q?tag=louisianahelpr-20"]) expect(soldOut1201(h), h).toBe(true);
    expect(onCover.filter((h) => soldOut1201(h))).toEqual([]);
    for (const h of onCover) expect(LIVE.some((slug) => chunk(slug).some((p) => p.href === h)), h).toBe(true);
    // A link is either re-priced or hidden, never both.
    expect(hidden.filter((h) => PRICES_1201[h] !== undefined)).toEqual([]);
  });

  it("no live chunk and no builder shows a hidden link", () => {
    for (const slug of LIVE) expect(chunk(slug).filter((p) => soldOut1201(p.href)).map((p) => p.name), slug).toEqual([]);
    for (const [slug, build] of Object.entries(BUILT)) expect(build().filter((p) => soldOut1201(p.href)).map((p) => p.name), slug).toEqual([]);
  });

  it("each hidden link is still in its builder's rows (hidden, never deleted)", () => {
    // Each builder's own rows, as it ranks them (an 11-29 Walmart switch on its Walmart link).
    const rows = [
      ...HER_ROWS,
      ...HIM_1121, ...HIM_ADDS_1122, ...HIM_POPULAR_1122, ...HIM_KEEPS_1123, ...HIM_LINKS_1123, ...HIM_WALMART_1123, ...HIM_ADDS_1124,
      ...KIDS_1121, ...KIDS_ADDS_1122, ...KIDS_POPULAR_1122, ...KIDS_KEEPS_1123, ...KIDS_LINKS_1123, ...KIDS_ADDS_1124,
      ...KIDS_THEME_GUIDES_1124.flatMap((s) => themeRows1124(s)),
    ].map(walmartRow1129) as { href: string }[];
    const inRows = new Set(rows.map((r) => r.href));
    expect(hidden.filter((h) => !inRows.has(h))).toEqual([]);
  });

  it("a hidden Her row comes back the moment its line is gone (onSale1201 is the only thing hiding it)", () => {
    const rows = HER_ROWS.map(walmartRow1129) as { href: string }[];
    const herHidden = rows.filter((r) => soldOut1201(r.href));
    expect(herHidden.length).toBeGreaterThan(0);
    expect(onSale1201(rows).length).toBe(rows.length - herHidden.length);
    expect(her1121Picks().length).toBe(rows.length - herHidden.length);
  });
});
