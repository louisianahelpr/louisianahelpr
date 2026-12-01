/**
 * Guides audit 12-01, packet B (~/.lh-shots/guides-audit-1201/FINDINGS.md): the For Her, For Him, For Kids and 25 Days
 * rows. Each check reads both the row modules (scripts/giftGuide*.mjs, so a generator change shows before the pages are
 * regenerated) and the shipped chunks (src/content/giftGuidePicks/*.json, what the site draws).
 *   - B1/B2: no card line on these guides makes a sale claim ("at a Black Friday price", "on sale at Maisonette"): the
 *     sale ended, and the Swipe page shows the line under Details.
 *   - B4: a code rides with its item (owner 11-21), so a boot carries its store's NEWEST dated code in
 *     src/content/giftGuideCodes.json (XTRATUF CYBER20 and Muck Boot CYBER, Nov 29/30 - Dec 6), never an ended one
 *     (XT25 ended Nov 29 and TAKE25 Nov 28; with them on the card no chip showed at all).
 *   - B9: Kate Spade Outlet is its own store, so the Lucy Wristlet's card names the store its link and $29 belong to.
 *   - B10: her approved Louisiana candidate, the Match South x Café Du Monde Warm Beignets Candle, is on
 *     /gift-guides/louisiana-gifts-for-her (Café Du Monde and beignets are Louisiana words).
 *   - B15: Let's Create LLC (Day 9, $45 bracelet, confirmed 11-22) has its logo card on the 25 Days sponsors page.
 * @mutate scripts/giftGuideSteals1124.mjs | "PAW Patrol Toddler Pajama Set (12M-5T)", "PAW Patrol", "store-walmart", "pajamas", 15, "PAW Patrol pajamas for Christmas morning."] | "PAW Patrol Toddler Pajama Set (12M-5T)", "PAW Patrol", "store-walmart", "pajamas", 15, "PAW Patrol pajamas at a Black Friday price."]
 * @mutate scripts/giftGuideHimKids1121.mjs | "Snug-fit duck-print pajamas with teal cuffs." | "Snug-fit duck-print pajamas with teal cuffs, on sale at Maisonette."
 * @mutate scripts/giftGuideHimKids1121.mjs | sortPrice: 115, price: 115, commission: 15, type: "boots", code: "CYBER20", codeEnds: "2026-12-06" } | sortPrice: 115, price: 115, commission: 15, type: "boots", code: "XT25", codeEnds: "2026-11-29" }
 * @mutate scripts/giftGuideOwner1124.mjs | code: "CYBER", codeEnds: "2026-12-06", image | code: "TAKE25", codeEnds: "2026-11-28", image
 * @mutate scripts/giftGuideSteals1124.mjs | "Kate Spade Lucy Wristlet, Black", "Kate Spade", "store-kate-spade-outlet", | "Kate Spade Lucy Wristlet, Black", "Kate Spade", "store-kate-spade-new-york",
 * @mutate src/content/guideSearchView.ts | \|pelican\|caf[eé] du monde\|beignets?)\b/i; | \|pelican)\b/i;
 * @mutate scripts/gift-guide-sponsor-order-1121.json |  "notConfirmed": [ |  "notConfirmed": [ "Let's Create LLC",
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { her1121Picks } from "../../scripts/giftGuideHer1121.mjs";
import { him1121Picks, kids1121Picks } from "../../scripts/giftGuideHimKids1121.mjs";
import { RESEARCHED_STORES } from "@/content/giftGuidePicks";
import type { CatalogPick } from "@/content/giftGuideCatalog";
import { searchPagePicks } from "@/content/guideSearchView";
import { searchPageBySlug } from "@/content/guideSearchPages.mjs";
import { SPONSOR_GIFT_TYPES } from "@/content/giftGuideSponsorGiftTypes";

type Row = { name: string; href: string; line?: string; store?: string; code?: string; codeEnds?: string; image?: string; brand?: string; gift?: string };
type Code = { store: string; code: string; starts?: string; expires?: string };

const chunk = (slug: string) => (JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")) as { picks: Row[] }).picks;
const MODULES: Record<string, () => Row[]> = { her: her1121Picks as () => Row[], him: him1121Picks as () => Row[], kids: kids1121Picks as () => Row[] };
const GUIDES = ["her", "him", "kids"] as const;
const lists = (): [string, Row[]][] => [...GUIDES.flatMap((g) => [[`${g} chunk`, chunk(g)], [`${g} module`, MODULES[g]()]] as [string, Row[]][]), ["25-days-sponsors chunk", chunk("25-days-sponsors")]];
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const CODES = (JSON.parse(readFileSync("src/content/giftGuideCodes.json", "utf8")) as { codes: Code[] }).codes;

describe("guides audit 12-01 packet B: Her, Him, Kids and 25 Days rows", () => {
  it("B1/B2: no card line makes a sale claim (the Black Friday pajama blurbs, 'on sale at Maisonette')", () => {
    const SALE = /black friday|cyber monday|\bon sale\b|doorbuster/i;
    let checked = 0;
    for (const [where, rows] of lists()) {
      for (const p of rows) {
        checked += 1;
        expect(SALE.test(p.line ?? "") ? `${where}: ${p.name}: ${p.line}` : "").toBe("");
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // The pajama rows (25 in the kids chunk and 25 from the module, measured 2026-12-01) say what they are for instead.
    const pj = MODULES.kids().filter((p) => / pajamas for Christmas morning\.$/.test(p.line ?? ""));
    expect(pj.length).toBeGreaterThan(20);
    expect(chunk("kids").find((p) => /^Angel Dear American Ducks/.test(p.name))?.line).toBe("Snug-fit duck-print pajamas with teal cuffs.");
  });

  it("B4: a boot's code is its store's newest dated code, with that code's last day (no ended XT25 or TAKE25)", () => {
    const storeName = (p: Row) => RESEARCHED_STORES[p.store ?? ""]?.name ?? "";
    let coded = 0;
    for (const [where, rows] of lists()) {
      for (const p of rows) {
        // The two stores whose Black Friday codes ended under the boots (XTRATUF XT25, Muck Boot TAKE25).
        if (!["xtratuf", "muckboot"].includes(fold(storeName(p)))) continue;
        const dated = CODES.filter((c) => c.code && c.starts && fold(c.store) === fold(storeName(p)));
        expect(dated.length, storeName(p)).toBeGreaterThan(1);
        const newest = [...dated].sort((a, b) => String(b.starts).localeCompare(String(a.starts)))[0];
        coded += 1;
        expect([p.code, p.codeEnds], `${where}: ${p.name}`).toEqual([newest.code, newest.expires]);
      }
    }
    // Her 1 + Him 3 + Kids 1 boots, in the chunk and the module each.
    expect(coded).toBeGreaterThanOrEqual(10);
    for (const [where, rows] of lists()) for (const p of rows) expect(/^(XT25|TAKE25)$/.test(p.code ?? "") ? `${where}: ${p.name}` : "").toBe("");
  });

  it("B9: the Kate Spade Lucy Wristlet names Kate Spade Outlet, the store its link and price are from", () => {
    for (const [where, rows] of lists().filter(([w]) => w.startsWith("her"))) {
      const lucy = rows.filter((p) => /^Kate Spade Lucy Wristlet/.test(p.name));
      expect(lucy.length, where).toBe(1);
      expect(lucy[0].store, where).toBe("store-kate-spade-outlet");
    }
    expect(RESEARCHED_STORES["store-kate-spade-outlet"]?.name).toBe("Kate Spade Outlet");
    // The outlet no longer folds into the New York store (scripts/gift-guide-picks.mjs STORE_MERGES, giftGuideCatalog.ts MERGED_GUIDES).
    expect(readFileSync("scripts/gift-guide-picks.mjs", "utf8")).not.toMatch(/"store-kate-?spade-?outlet":\s*"store-kate-spade-new-york"/);
    expect(readFileSync("src/content/giftGuideCatalog.ts", "utf8")).not.toMatch(/"store-kate-?spade-?outlet":\s*\["store-kate-spade-new-york"\]/);
  });

  it("B10: the Café Du Monde beignet candle is on Louisiana gifts for her, and no Match South candle without a Louisiana word is", () => {
    const page = searchPageBySlug("louisiana-gifts-for-her");
    expect(page).toBeDefined();
    const shown = searchPagePicks(page!, (g: string) => chunk(g) as unknown as CatalogPick[], null);
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.map((p) => p.name)).toContain("Match South x Café Du Monde Warm Beignets Candle");
    for (const p of shown.filter((x) => x.brand === "Match South")) expect(p.name).toMatch(/caf[eé] du monde|beignet|louisiana|new orleans|nola/i);
  });

  it("B15: Let's Create LLC has its confirmed logo card on the 25 Days sponsors page", () => {
    const order = JSON.parse(readFileSync("scripts/gift-guide-sponsor-order-1121.json", "utf8")) as { notConfirmed: string[]; value: Record<string, number> };
    expect(order.notConfirmed).not.toContain("Let's Create LLC");
    expect(order.value["Let's Create LLC"]).toBe(45);
    const rows = chunk("25-days-sponsors");
    expect(rows.length).toBeGreaterThan(120);
    const card = rows.find((p) => p.brand === "Let's Create LLC");
    expect(card).toMatchObject({ gift: "Permanent jewelry stainless steel bracelet", href: "https://www.facebook.com/letscreatellc", image: "https://www.louisianahelpr.com/gift-guides/sponsors/lets-create-llc.webp" });
    expect(existsSync("public/gift-guides/sponsors/lets-create-llc.webp")).toBe(true);
    expect(SPONSOR_GIFT_TYPES["Let's Create LLC"]).toBe("Product");
    const logos = JSON.parse(readFileSync("src/content/giftGuideSponsorLogos.json", "utf8")) as { name: string; logo?: string }[];
    expect(logos.find((l) => l.name === "Let's Create LLC")?.logo).toBe("/gift-guides/sponsors/lets-create-llc.webp");
  });
});
