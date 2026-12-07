/**
 * Audit 12-1 #56: gifts added to the planner from "From our guides" showed another brand's name in place of their photo
 * (SHINE socks as "Adidas", TONYMOLY and STARFACE as "831 Stories") until a reload. Two causes:
 *   1. storeForLink took the FIRST researched store whose hosts held the link's host, and go.shopmy.us /
 *      mavely.app.link sit on dozens of store pages.
 *   2. PickThumb's too-small check (naturalWidth < 50) failed every photo in a 40 px box: with a srcset the browser
 *      reports naturalWidth at the box's density, so a good 128w copy reads 40.
 *
 * @mutate src/content/giftGuideCatalog.ts | return hits.length === 1 ? hits[0] : ""; | return hits[0] ?? "";
 *   (V-009, 12-06: a sized copy, which always has a srcset, now fails only when it did not load; the mutation below
 *   puts the plain 50 px bar back on it.)
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | img.srcset ? img.naturalWidth === 0 : tooSmall(img, box) | img.naturalWidth < MIN_PHOTO_WIDTH
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { storeForLink } from "@/content/giftGuideCatalog";
import { RESEARCHED_STORES } from "@/content/giftGuidePicks";
import { PickThumb } from "@/pages/info/giftGuides/GiftGuideView";

const CUT = "https://www.louisianahelpr.com/gift-guides/cutouts/monster-jam-dragon-1-64-die-cast-truck-kohls-766551.webp";

/** Hosts that more than one researched store page lists (an affiliate link host, not a store). */
const shared = (() => {
  const n = new Map<string, number>();
  for (const s of Object.values(RESEARCHED_STORES)) for (const h of s.hosts) n.set(h, (n.get(h) ?? 0) + 1);
  return [...n].filter(([, c]) => c > 1).map(([h]) => h);
})();

const loadAt = (img: HTMLImageElement, naturalWidth: number) => {
  Object.defineProperty(img, "complete", { configurable: true, get: () => true });
  Object.defineProperty(img, "naturalWidth", { configurable: true, get: () => naturalWidth });
  fireEvent.load(img);
};

describe("a saved gift's planner thumbnail (audit 12-1 #56)", () => {
  it("a shared affiliate host names no store (inventory floor)", () => {
    expect(shared.length).toBeGreaterThan(1);
    expect(shared).toContain("go.shopmy.us");
    for (const h of shared) expect(storeForLink(`https://${h}/p-123`), h).toBe("");
    expect(storeForLink("https://go.shopmy.us/p-108632432")).toBe("");
    expect(storeForLink("https://mavely.app.link/yftqKoJ9j8b")).toBe("");
  });

  it("a fixed store's host still names it", () => {
    expect(storeForLink("https://www.amazon.com/dp/B0CFFZ389Y")).toBe("amazon");
    expect(storeForLink("https://shopmy.us/collections/1")).toBe("shopmy");
  });

  it("a sized photo in a 40 px box keeps its photo (no store tile)", () => {
    const pick = { name: "SHINE Holiday Crew Socks", href: "https://go.shopmy.us/p-1", store: "", image: CUT } as Parameters<typeof PickThumb>[0]["pick"];
    const { container } = render(<PickThumb pick={pick} size={40} />);
    loadAt(container.querySelector("img.gg-thumb") as HTMLImageElement, 40);
    const img = container.querySelector("img.gg-thumb") as HTMLImageElement | null;
    expect(img).not.toBeNull();
    // Still the sized copy: the load did not count as a failure.
    expect(img?.getAttribute("srcset")).toBeTruthy();
    loadAt(img as HTMLImageElement, 40);
    expect(container.querySelector("[data-gift-letter]")).toBeNull();
  });

  it("a blank pixel in a 40 px box still falls back to the tile", () => {
    const pick = { name: "x", href: "", store: "", image: "https://i5.walmartimages.com/seo/x.jpeg" } as Parameters<typeof PickThumb>[0]["pick"];
    const { container } = render(<PickThumb pick={pick} size={40} />);
    loadAt(container.querySelector("img.gg-thumb") as HTMLImageElement, 1);
    expect(container.querySelector("[data-gift-letter]")).not.toBeNull();
  });
});
