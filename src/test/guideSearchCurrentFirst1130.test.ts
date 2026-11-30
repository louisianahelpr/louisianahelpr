/**
 * Audit 2026-11-30 High #10: the guide search listed every guide's gifts with the current guide not first (Her "socks" gave
 * Bluey socks; Monster Jam "truck" gave no Monster Jam item), capped at 6 rows under a count that said otherwise, and
 * Enter did nothing. Now this guide's matches lead (labelled only beside other guides' matches, #148), 20 rows show
 * before "See all N" with the real total, and Enter lists every match.
 *
 * @mutate src/content/giftGuideCatalog.ts |     if (h[1] === current \|\| own.has(fold(h[0]))) here.push( |     if (false) here.push(
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |   const allItems = query.trim() && items ? searchItems(items, query, Infinity) : []; |   const allItems = query.trim() && items ? searchItems(items, query) : [];
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |   const shown = pages.length + Math.min(found.length, 12) + itemTotal; |   const shown = pages.length + Math.min(found.length, 12) + foundItems.length;
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx | else if (e.key === "Enter" && query.trim()) { e.preventDefault(); setAllShown(query); | else if (e.key === "Enter" && query.trim()) { e.preventDefault();
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |             {hereShown.map(itemRow)} |             {null}
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { SEARCH_ITEM_ROWS, searchItems, splitItemsByGuide, type SearchItem } from "@/content/giftGuideCatalog";

const index = JSON.parse(readFileSync("src/content/giftGuideSearchIndex.json", "utf8")) as SearchItem[];
const chunk = (slug: string) => (JSON.parse(readFileSync(`src/content/giftGuidePicks/${slug}.json`, "utf8")) as { picks: { name: string }[] }).picks.map((p) => p.name);
const share = blankComments(readFileSync("src/pages/info/giftGuides/GiftGuideShare.tsx", "utf8"));

describe("guide search ranks the current guide first (audit 11-30 #10)", () => {
  it("is not vacuous: the index holds thousands of gifts across the guides", () => {
    expect(index.length).toBeGreaterThan(1000);
    expect(SEARCH_ITEM_ROWS).toBe(20);
  });

  it("Monster Jam 'truck': Monster Jam's own trucks lead (none showed before)", () => {
    const all = searchItems(index, "truck", Infinity);
    expect(all.slice(0, 6).some(([, g]) => g === "monster-jam")).toBe(false); // the old first six: no Monster Jam row
    const { here, elsewhere } = splitItemsByGuide(all, "monster-jam", chunk("monster-jam"));
    expect(here.length).toBeGreaterThan(10);
    expect(here.every(([, g]) => g === "monster-jam")).toBe(true);
    expect(elsewhere.some(([, g]) => g === "hot-wheels")).toBe(true);
    expect(here.length + elsewhere.length).toBe(all.length);
  });

  it("Her 'socks': Her's own socks lead, labelled as Her's even when the index files them under another guide", () => {
    const { here, elsewhere } = splitItemsByGuide(searchItems(index, "socks", Infinity), "her", chunk("her"));
    expect(here.length).toBeGreaterThan(0);
    expect(here.every(([, g]) => g === "her")).toBe(true);
    const herNames = new Set(chunk("her").map((n) => n.toLowerCase()));
    expect(elsewhere.some(([n]) => herNames.has(n.toLowerCase()))).toBe(false);
  });

  it("off a guide page (the landing) nothing is split", () => {
    const all = searchItems(index, "socks", Infinity);
    expect(splitItemsByGuide(all, undefined, [])).toEqual({ here: [], elsewhere: all });
  });

  it("the list shows 20 rows, then See all with the real total; the count is every match; Enter shows all", () => {
    expect(share).toContain("const shown = pages.length + Math.min(found.length, 12) + itemTotal;");
    expect(share).toContain("{foundItems.length < itemTotal && (");
    expect(share).toContain("data-gift-search-all={itemTotal}>{G.searchSeeAll(itemTotal)}");
    expect(share).toContain('else if (e.key === "Enter" && query.trim()) { e.preventDefault(); setAllShown(query);');
    // The two group labels only when both groups show (#148's rule).
    expect(share.match(/\{hereShown\.length > 0 && elsewhereShown\.length > 0 && <li className="gg-search-sub"/g)).toHaveLength(2);
  });
});
