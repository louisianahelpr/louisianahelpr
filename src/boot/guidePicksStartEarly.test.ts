import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

/**
 * Speed 11-29 (Q2705; Facebook traffic lands on the gift guides this week): a cold /gift-guides/<slug> asked for its
 * picks chunk only once GiftGuides.tsx RAN, after the page's whole static closure arrived. On prod (www, cwv-lab, Slow
 * 4G + 4x, 375, guest) /gift-guides/her asked for her.js at 4.96 s, drew its list at 6.1 s and its first photos at
 * ~8.0 s. pathPageRoute.ts (started by the entry) now starts the picks chunk and the dupes file beside the page, and
 * preloads the first rows' photos once the picks are in.
 *
 * @mutate src/boot/pathPageRoute.ts | if (loadPicks) { | if (loadPicks && path === "/never") {
 * @mutate src/boot/pathPageRoute.ts | .then((chunk) => preloadFirstPhotos(chunk)) | .then(() => undefined)
 * @mutate src/boot/pathPageRoute.ts | for (const image of urls.slice(0, FIRST_PHOTOS)) { | for (const image of urls.slice(0, 0)) {
 * @mutate src/boot/pathPageRoute.ts | import("@/content/giftGuideDupes.json").catch | Promise.resolve().catch
 * @mutate src/boot/pathPageRoute.ts | "../content/giftGuidePicks/monster-jam.json", | "../content/giftGuidePicks/monster-jamx.json",
 * @mutate src/boot/pathPageRoute.ts | link.setAttribute("imagesizes", THUMB_SIZES); | link.setAttribute("imagesizes", "100vw");
 * @mutate src/boot/pathPageRoute.ts | link.href = sized(256); | link.href = image;
 */

const loaded: string[] = [];
const PHOTOS = ["https://x.test/a.webp", "", "https://x.test/b.webp", "https://x.test/c.webp", "https://x.test/d.webp", "https://x.test/e.webp"];

beforeEach(() => {
  vi.doMock("@/pages/info/GiftGuides", () => {
    loaded.push("GiftGuides");
    return { default: () => null };
  });
  vi.doMock("@/content/giftGuideDupes.json", () => {
    loaded.push("dupes");
    return { default: { dupes: [] } };
  });
  for (const slug of ["her", "kids", "monster-jam"]) {
    vi.doMock(`@/content/giftGuidePicks/${slug}.json`, () => {
      loaded.push(slug);
      return { default: { picks: PHOTOS.map((image, i) => ({ name: `p${i}`, image })) } };
    });
  }
});

afterEach(() => {
  loaded.length = 0;
  for (const l of document.head.querySelectorAll('link[rel="preload"][as="image"]')) l.remove();
  vi.resetModules();
  window.history.replaceState(null, "", "/");
});

async function open(path: string) {
  window.history.replaceState(null, "", path);
  await import("./pathPageRoute");
}

const imagePreloads = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')].map((l) => l.getAttribute("href"));

describe("a cold gift guide starts its picks beside its page", () => {
  it.each(["her", "kids", "monster-jam"])("/gift-guides/%s starts the page, its picks chunk and the dupes file", async (slug) => {
    await open(`/gift-guides/${slug}`);
    await vi.waitFor(() => expect([...loaded].sort()).toEqual(["GiftGuides", "dupes", slug].sort()), { timeout: 5000 });
  });

  it("preloads the first four photos in list order, skipping picks with none", async () => {
    await open("/gift-guides/her");
    await vi.waitFor(() => expect(imagePreloads()).toEqual(["https://x.test/a.webp", "https://x.test/b.webp", "https://x.test/c.webp", "https://x.test/d.webp"]), { timeout: 5000 });
  });

  it("the landing, a relation page and a fun page start no picks", async () => {
    for (const p of ["/gift-guides", "/gift-guides/mom", "/gift-guides/swipe"]) {
      await open(p);
      vi.resetModules();
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(loaded.filter((n) => n !== "GiftGuides")).toEqual([]);
    expect(imagePreloads()).toEqual([]);
  });

  it("a cutout's preload asks for exactly the sized copies PickThumb draws (src, srcset, sizes)", async () => {
    const { guideThumbSrc, GUIDE_THUMB_SIZES } = await import("@/pages/info/giftGuides/guideThumbSrc");
    const cut = "https://www.louisianahelpr.com/gift-guides/cutouts/monster-jam-dragon-1-64-die-cast-truck-kohls-766551.webp";
    PHOTOS.splice(0, PHOTOS.length, cut, "https://i5.walmartimages.com/seo/x.jpeg");
    try {
      await open("/gift-guides/monster-jam");
      await vi.waitFor(() => expect(imagePreloads()).toHaveLength(2), { timeout: 5000 });
      const [a, b] = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')];
      const want = guideThumbSrc(cut);
      expect(want.srcSet).toContain("/_vercel/image?url=%2Fgift-guides%2Fcutouts%2Fmonster-jam-dragon");
      expect(a.getAttribute("href")).toBe(want.src);
      expect(a.getAttribute("imagesrcset")).toBe(want.srcSet);
      expect(a.getAttribute("imagesizes")).toBe(GUIDE_THUMB_SIZES);
      // A store CDN's photo is preloaded as itself.
      expect(b.getAttribute("href")).toBe("https://i5.walmartimages.com/seo/x.jpeg");
      expect(b.getAttribute("imagesrcset")).toBeNull();
    } finally {
      PHOTOS.splice(0, PHOTOS.length, "https://x.test/a.webp", "", "https://x.test/b.webp", "https://x.test/c.webp", "https://x.test/d.webp", "https://x.test/e.webp");
    }
  });

  it("its picks list is exactly the generated PICK_CHUNKS list", () => {
    const files = (src: string, prefix: string) => {
      const m = /import\.meta\.glob<[^>]*>\(\[([^\]]*)\]/.exec(blankComments(src));
      expect(m, prefix).not.toBeNull();
      return [...(m?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((x) => x[1].replace(prefix, ""));
    };
    const generated = files(readFileSync(resolve(__dirname, "../content/giftGuidePicks.ts"), "utf8"), "./giftGuidePicks/");
    const early = files(readFileSync(resolve(__dirname, "pathPageRoute.ts"), "utf8"), "../content/giftGuidePicks/");
    // Inventory floor: the live guides (16 on 11-29).
    expect(generated.length).toBeGreaterThan(10);
    expect(early).toEqual(generated);
  });
});
