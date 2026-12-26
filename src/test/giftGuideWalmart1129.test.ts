/**
 * AMAZON -> WALMART SWITCH 11-29 (owner 2026-11-29 ~3:15 PM: "Walmart commission is doing far better than Amazon. If you
 * can find any of the Amazon listings on Walmart switch to Walmart."). scripts/giftGuideWalmart1129.mjs lists each exact
 * match the lookup lanes found in Walmart Creator (sold by Walmart or the brand, rate 2% or more, lead's apply list).
 * Checked on the committed chunks AND the builders, two-way:
 *  - every switched pick is on its guide once, on its walmrt.us link, store-walmart, its Walmart price, the 11-29 day,
 *    its Walmart Creator rate, and a transparent cut-out of Walmart's photo (never the Amazon photo);
 *  - its Amazon link is on no live guide chunk any more, and the derived files (dupes, Kids filter tags) follow it;
 *  - the guide stays cheapest first (lead 11-29: a switched pick moves to its Walmart price's spot).
 * @mutate scripts/giftGuideHimKids1121.mjs |   rankByPrice(onSale1201(rows.map(walmartRow1129).map(swapRow1201)).map(withReread1124) |   rankByPrice(onSale1201(rows.map(swapRow1201)).map(withReread1124)
 * @mutate scripts/giftGuideThemePicks.mjs |   const ranked = rankByPrice(onSale1201(allRows.map(walmartRow1129).map(swapRow1201)).map( |   const ranked = rankByPrice(onSale1201(rows.map(swapRow1201)).map(
 * @mutate scripts/giftGuideWalmart1129.mjs |   return w ? { ...row, ...w, sortPrice: w.price } : row; |   return w ? { ...row, ...w, store: "store-amazon", sortPrice: w.price } : row;
 */
import { existsSync, readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { describe, expect, it } from "vitest";
import { recheckedPriceAt } from "../../scripts/giftGuidePriceRecheck.mjs";
import { WALMART_PRICE_AT_1129, WALMART_SWITCH_1129 } from "../../scripts/giftGuideWalmart1129.mjs";
import { PRICES_AT_1201, price1201 } from "../../scripts/giftGuidePrices1201.mjs";
import { soldOut1201 } from "../../scripts/giftGuideSoldOut1201.mjs";
import { her1121Picks } from "../../scripts/giftGuideHer1121.mjs";
import { him1121Picks, kids1121Picks } from "../../scripts/giftGuideHimKids1121.mjs";
import { themePicks1124 } from "../../scripts/giftGuideThemes1124.mjs";
import { isLiveGuide } from "@/content/giftGuideLive.mjs";
import { tagKey } from "@/content/giftGuideKidsFilter";

type Pick = { name: string; href: string; image?: string; store?: string; price?: number; priceAt?: string; commission?: number | null };
const CUTOUT_BASE = "https://www.louisianahelpr.com/gift-guides/cutouts/";
const DIR = "src/content/giftGuidePicks";
const chunk = (slug: string) => (JSON.parse(readFileSync(`${DIR}/${slug}.json`, "utf8")) as { picks: Pick[] }).picks;
const built: Record<string, () => Pick[]> = {
  her: () => her1121Picks() as Pick[],
  him: () => him1121Picks() as Pick[],
  kids: () => kids1121Picks() as Pick[],
  numberblocks: () => themePicks1124("numberblocks") as Pick[],
};

describe("Amazon -> Walmart switch 11-29", () => {
  it("lists the lead's 45 rows (Her 12, Him 16, Kids 16, Numberblocks 1), each a walmrt.us link replacing a tagged Amazon link", () => {
    expect(WALMART_SWITCH_1129.length).toBe(45);
    const per = WALMART_SWITCH_1129.reduce<Record<string, number>>((m, r) => ((m[r.guide] = (m[r.guide] ?? 0) + 1), m), {});
    expect(per).toEqual({ her: 12, him: 16, kids: 16, numberblocks: 1 });
    for (const r of WALMART_SWITCH_1129) {
      expect(r.amazonHref, r.file).toMatch(/^https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}\?tag=louisianahelpr-20$/);
      expect(r.href, r.amazonHref).toMatch(/^https:\/\/walmrt\.us\/[A-Za-z0-9]+$/);
      expect(r.commission, r.amazonHref).toBeGreaterThanOrEqual(2);
      expect(r.price, r.amazonHref).toBeGreaterThan(0);
    }
    expect(new Set(WALMART_SWITCH_1129.map((r) => r.href)).size).toBe(45);
  });

  for (const slug of Object.keys(built)) {
    it(`${slug}: each switched pick is on the chunk and the builder once, on Walmart, with its price, day, rate and a cut-out photo`, () => {
      const rows = WALMART_SWITCH_1129.filter((r) => r.guide === slug);
      expect(rows.length).toBeGreaterThan(0);
      for (const list of [chunk(slug), built[slug]()]) {
        for (const r of rows) {
          const hits = list.filter((p) => p.href === r.href);
          // 12-01 sweep: a pick sold out is hidden until back, and a price that changed shows that read and day
          // (scripts/giftGuideSoldOut1201.mjs, scripts/giftGuidePrices1201.mjs).
          if (soldOut1201(r.href)) {
            expect(hits.length, `${slug}: ${r.href}`).toBe(0);
            continue;
          }
          expect(hits.length, `${slug}: ${r.href}`).toBe(1);
          const p = hits[0];
          const now = price1201(r.href);
          expect([p.store, p.price, p.priceAt, p.commission], p.name).toEqual(["store-walmart", now ?? r.price, now === undefined ? recheckedPriceAt(r.href, r.price, WALMART_PRICE_AT_1129) : PRICES_AT_1201, r.commission]); // or a later same-price re-check (12-01)
          expect(p.image, p.name).toBe(CUTOUT_BASE + r.file);
          const file = `public/gift-guides/cutouts/${r.file}`;
          expect(existsSync(file), file).toBe(true);
          const head = readFileSync(file).subarray(0, 32);
          expect(head.subarray(12, 16).toString("latin1") === "VP8X" && (head[20] & 0x10) !== 0, `${file} has no alpha`).toBe(true);
        }
      }
    });

    it(`${slug}: stays cheapest first with the Walmart prices`, () => {
      const prices = chunk(slug).map((p) => p.price).filter((x): x is number => typeof x === "number");
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    });
  }

  it("no live guide chunk still carries a switched Amazon link, and the dupes and Kids tags moved with the picks", () => {
    const live = readdirSync(DIR).filter((f) => f.endsWith(".json") && isLiveGuide(f.slice(0, -5)));
    expect(live.length).toBeGreaterThan(3);
    const all = live.flatMap((f) => chunk(f.slice(0, -5)));
    for (const r of WALMART_SWITCH_1129) expect(all.some((p) => p.href === r.amazonHref), r.amazonHref).toBe(false);
    const dupes = readFileSync("src/content/giftGuideDupes.json", "utf8");
    const tags = (JSON.parse(readFileSync("src/content/giftGuideKidsTags.json", "utf8")) as { tags: Record<string, unknown> }).tags;
    for (const r of WALMART_SWITCH_1129) {
      expect(dupes.includes(`"${r.amazonHref}"`), r.amazonHref).toBe(false);
      expect(tagKey(r.amazonHref) in tags, r.amazonHref).toBe(false);
      if (r.guide === "kids") expect(tagKey(r.href) in tags, r.href).toBe(true);
    }
  });
});
